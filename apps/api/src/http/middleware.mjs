import { one, query } from '../db/pool.mjs';
import { sha256 } from '../db/ids.mjs';
import { safeEqual, tokenHash } from '../security/sessions.mjs';
import { withContext } from '../security/context.mjs';
import { sameOriginAllowed } from './origins.mjs';
import { setSessionCookie } from './cookie.mjs';
import {
  rotateSession, sessionDueForRotation, sessionIsCurrent, touchSession
} from '../domain/auth/sessions.mjs';

// HTTP middleware (plan §3.3): session auth, CSRF, channel resolver,
// roles, rate limits. Order: origin → session → csrf → channel → route.

export function parseCookies(header = '') {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    // a cookie value with a bare `%` used to throw URIError out of
    // parseCookies and turn every authenticated request into a 500
    if (k) { try { out[k] = decodeURIComponent(v); } catch { out[k] = v; } }
  }
  return out;
}

export async function loadSession(req) {
  const cookies = parseCookies(req.headers?.cookie);
  const sid = cookies.sid;
  if (!sid) return null;
  const row = await one({
    text: `SELECT s.*, u.id AS user_id, u.email, u.name, u.role
           FROM sessions s JOIN users u ON u.id = s.user_id
           WHERE s.id = $1 AND s.expires_at > now()`,
    values: [tokenHash(sid)]
  });
  // a session replaced by rotation is only valid for the grace window
  // (SEC-21) — otherwise the old id would stay usable for its full TTL
  if (!row || !sessionIsCurrent(row)) return null;
  return { session: row, user: { id: row.user_id, email: row.email, name: row.name, role: row.role } };
}

export async function authenticate(req) {
  // 1) Bearer API token
  const authz = String(req.headers?.authorization || '');
  if (authz.startsWith('Bearer ')) {
    const token = authz.slice(7).trim();
    if (!token.startsWith('cca_')) return { error: 'invalid token format' };
    const row = await one({
      text: `SELECT t.*, u.email, u.name, u.role FROM api_tokens t JOIN users u ON u.id=t.user_id
             WHERE t.token_hash = $1 AND (t.expires_at IS NULL OR t.expires_at > now())`,
      values: [sha256(token)]
    });
    if (!row) return { error: 'invalid or expired api token' };
    await query({ text: `UPDATE api_tokens SET last_used_at=now() WHERE id=$1`, values: [row.id] }).catch(() => {});
    const scopes = safeJson(row.scopes, ['read']);
    return {
      user: { id: row.user_id, email: row.email, name: row.name, role: row.role },
      via: 'api_token',
      scopes,
      channelIds: safeJson(row.channel_ids, []),
      csrfExempt: true // token auth is not cookie-based
    };
  }
  // 2) Session cookie
  const found = await loadSession(req);
  if (!found) return null;
  return {
    user: found.user,
    via: 'session',
    csrfToken: found.session.csrf_token,
    csrfExempt: false,
    session: found.session
  };
}

function safeJson(s, d) { try { return JSON.parse(s); } catch { return d; } }

// Trusted CORS origins for the same-origin check live in http/origins.mjs
// (audit BE-09): one policy shared by CORS and CSRF instead of two
// hardcoded copies that could drift apart.

export function requireAuth() {
  return (req, res, next) => {
    (async () => {
      const auth = await authenticate(req);
      if (!auth) {
        return res.status(401).json({ error: 'authentication required' });
      }
      if (auth.error) {
        return res.status(401).json({ error: auth.error });
      }
      req.auth = auth;
      req.user = auth.user;
      // CSRF for cookie-based mutations
      if (!auth.csrfExempt && req.method !== 'GET' && req.method !== 'HEAD') {
        const supplied = req.headers['x-csrf-token'];
        if (!supplied || !safeEqual(supplied, auth.csrfToken)) {
          return res.status(403).json({ error: 'CSRF token missing or invalid' });
        }
        // Same-origin enforcement.
        //
        // The browser always talks to the *Next.js* origin (localhost:3000 or
        // a tunnel); the Express API only ever sees requests that the Next
        // server proxied to 127.0.0.1:4000. So the raw Host header on arrival
        // is "127.0.0.1:4000" while Origin is the public origin — a naive
        // `origin.host !== host` check blocks EVERY mutation with
        // "cross-origin request blocked". sameOriginAllowed() compares against
        // the forwarded host chain too, and then the shared allowlist
        // (http/origins.mjs) — which is configuration, not a hardcoded
        // wildcard over a third-party tunnel service. The CSRF token above
        // already proves this is our own app.
        const origin = req.headers.origin;
        if (!sameOriginAllowed(req, origin)) {
          return res.status(403).json({ error: 'cross-origin request blocked' });
        }
      }
      // scope enforcement for token auth
      if (auth.via === 'api_token') {
        const needsWrite = req.method !== 'GET' && req.method !== 'HEAD';
        if (needsWrite && !auth.scopes.includes('write') && !auth.scopes.includes('publish')) {
          return res.status(403).json({ error: 'token lacks write scope' });
        }
        const publishy = req.path.includes('/approve') || req.path.includes('/publish') || req.path.includes('/mode');
        if (publishy && !auth.scopes.includes('publish')) {
          return res.status(403).json({ error: 'token lacks publish scope' });
        }
        // channel binding (audit BE-02): a token minted for channel A used
        // to work on channel B — channel_ids was stored and never read.
        // 404, not 403: a 403 would confirm the channel exists.
        if (Array.isArray(auth.channelIds) && auth.channelIds.length) {
          const requested = req.params?.channelId || req.headers['x-channel-id'] || req.body?.channelId || req.query?.channelId;
          if (requested && !auth.channelIds.includes(requested)) {
            return res.status(404).json({ error: 'channel not found' });
          }
          // BE-02 follow-up: the binding was only enforced when the request
          // named a channel — a bound token could still read instance-wide
          // surfaces (global analytics, users, audit, settings, webhooks,
          // provider configs, admin ops, the cookie jar) which leak every
          // tenant's data. A channel-bound token must stay in its lane, so
          // those require a channel context it does not have. GET /api/channels
          // itself stays reachable — the route filters the list down to the
          // bound channels.
          if (!requested) {
            const p = req.path || '';
            const instanceWide =
              p.startsWith('/analytics') || p.startsWith('/users') || p.startsWith('/audit') ||
              p.startsWith('/settings') || p.startsWith('/webhooks') || p.startsWith('/admin') ||
              p.startsWith('/providers') || p.startsWith('/clips/cookies') || p.startsWith('/clips/status') ||
              // the notification feed is instance-wide (it returns every
              // channel's rows), the admin token list joins every user's
              // email, and the session endpoints manage the *user*, not the
              // channel — all three leak past a channel binding
              p.startsWith('/notifications') || p.startsWith('/tokens/all') || p.startsWith('/sessions') ||
              (p.startsWith('/channels') && req.method !== 'GET');
            if (instanceWide) return res.status(403).json({ error: 'this token is bound to specific channels' });
          }
        }
      }
      // Session upkeep (audit SEC-21). Rotation mints a new id on a timer
      // and copies the absolute expiry across, so the credential a stolen
      // cookie holds stops working once the real user makes one request
      // after the interval. Both writes are cheap and off the hot path:
      // touch is a no-op until a minute of activity has passed.
      if (auth.via === 'session' && auth.session) {
        const rotated = sessionDueForRotation(auth.session)
          ? await rotateSession(auth.session).catch(() => null)
          : null;
        if (rotated?.token) {
          setSessionCookie(res, rotated.token, auth.session.expires_at, req);
          // downstream handlers that report "this session" (the sessions
          // list, "sign out everywhere") must see the id the browser now
          // holds, not the one that was just retired
          req.auth.session = { ...auth.session, id: rotated.id, rotated_to: null };
        } else {
          await touchSession(auth.session);
        }
      }
      next();
    })().catch(err => next(err));
  };
}

export function requireRole(role) {
  const rank = { viewer: 0, editor: 1, admin: 2, owner: 3 };
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'authentication required' });
    if ((rank[req.user.role] ?? -1) < (rank[role] ?? 99)) {
      return res.status(403).json({ error: `requires role ${role}` });
    }
    next();
  };
}

// Channel resolver (plan §14.2): :channelId param → X-Channel-Id.
// Audit BE-01: no 'default' fallback — a resolver that invents a channel id
// made the absence of authorization look like authorization. Routes that
// need a channel must require it explicitly.
export function channelResolver() {
  return (req, res, next) => {
    req.channelId = req.params?.channelId || req.headers['x-channel-id'] || null;
    next();
  };
}

// Simple in-memory rate limiter (login brute-force guard, plan §11.2).
// Audit BE-10: entries are swept and the map is capped — a scanner hitting
// once per address used to leak a bucket per IPv6 address forever. Single-
// process by design; move to Postgres if the API is ever load-balanced.
const buckets = new Map();
const MAX_BUCKETS = 10_000;
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (now > b.reset) buckets.delete(k);
}, 60_000).unref();

export function rateLimit({ key, limit, windowMs }) {
  return (req, res, next) => {
    const k = key(req);
    const now = Date.now();
    let b = buckets.get(k);
    if (!b || now > b.reset) {
      b = { count: 0, reset: now + windowMs };
      // a full map used to skip storing the new bucket entirely — every
      // fresh key got a never-counted bucket and the limiter silently
      // turned itself off. Evict the oldest entry instead (Map iterates
      // in insertion order, and expired entries are swept every 60s).
      if (buckets.size >= MAX_BUCKETS) {
        const oldest = buckets.keys().next().value;
        if (oldest !== undefined) buckets.delete(oldest);
      }
      buckets.set(k, b);
    }
    b.count++;
    if (b.count > limit) {
      return res.status(429).json({ error: 'too many requests, try again later' });
    }
    next();
  };
}

// Postgres SQLSTATE → HTTP (audit BE-18): a unique violation used to surface
// as `{ error: "23505" }` with status 500 — the client could not tell a
// duplicate from a broken server.
const PG_CODES = {
  '23505': [409, 'that already exists'],
  '23503': [409, 'a referenced row is missing'],
  '23514': [400, 'a value failed a validation rule'],
  '22P02': [400, 'a value was malformed'],
  '57014': [503, 'the query timed out, try again']
};

export function errorHandler() {
  return (err, req, res, next) => { // eslint-disable-line no-unused-vars
    let status = err.status;
    let message = err.message;
    if (!status && PG_CODES[err.code]) { [status, message] = PG_CODES[err.code]; }
    status = status || 500;
    if (status >= 500) {
      // never echo internals (paths, command lines); give the operator a
      // handle that correlates the response with the log line
      const ref = res.getHeader?.('x-request-id') || Math.random().toString(36).slice(2, 10);
      console.error('[api:error]', ref, req.method, req.path, err);
      return res.status(500).json({ error: 'internal error', ref });
    }
    // Postgres err.detail names columns and echoes the conflicting values
    // ("Key (email)=(x@y) already exists") — internal schema + record
    // enumeration. Log it server-side, never return it.
    if (err.detail) console.error('[api:detail]', req.method, req.path, err.code || '', err.detail);
    res.status(status).json({ error: message });
  };
}

// wrap route handlers to catch async errors + run in request context
export function h(handler) {
  return (req, res, next) => {
    const ctx = {
      requestId: res.getHeader?.('x-request-id') || Math.random().toString(36).slice(2, 10),
      userId: req.user?.id || null,
      role: req.user?.role || null,
      channelId: req.channelId || null,
      ip: req.ip || req.socket?.remoteAddress || null
    };
    withContext(ctx, () => {
      Promise.resolve(handler(req, res, next)).catch(next);
    });
  };
}
