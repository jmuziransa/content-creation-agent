import { one, query } from '../db/pool.mjs';
import { sha256 } from '../db/ids.mjs';
import { safeEqual, newSessionToken, newCsrfToken, tokenHash } from '../security/sessions.mjs';
import { withContext } from '../security/context.mjs';
import { verifyPassword } from '../security/password.mjs';
import { config } from '../config.mjs';

// HTTP middleware (plan §3.3): session auth, CSRF, channel resolver,
// roles, rate limits. Order: origin → session → csrf → channel → route.

export function parseCookies(header = '') {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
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
  if (!row) return null;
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
    csrfExempt: false
  };
}

function safeJson(s, d) { try { return JSON.parse(s); } catch { return d; } }

// Trusted CORS origins for the same-origin check (comma-separated env list).
// Default: the public surfaces of this app — any Cloudflare quick tunnel,
// the sandbox preview host, and plain localhost. The x-csrf-token must still
// be valid, so this only widens *which front-ends* may call us.
const trustedOrigins = (process.env.APP_TRUSTED_ORIGINS || '')
  .split(',').map(s => s.trim()).filter(Boolean);
const defaultTrusted = [
  '*.trycloudflare.com',
  '*.space-z.ai',
  'localhost',
  '127.0.0.1'
];
const allTrustedOrigins = [...new Set([...defaultTrusted, ...trustedOrigins])];

function hostMatches(host, pattern) {
  if (!host || !pattern) return false;
  if (pattern.startsWith('*.')) {
    const suffix = pattern.slice(1); // ".trycloudflare.com"
    return host.endsWith(suffix) && host.length > suffix.length;
  }
  return host === pattern;
}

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
        // The browser always talks to the *Next.js* origin (localhost:3000 or a
        // *.trycloudflare.com tunnel); the Express API only ever sees requests
        // that the Next server proxied to 127.0.0.1:4000. So the raw Host
        // header on arrival is "127.0.0.1:4000" while Origin is the public
        // origin — a naive `origin.host !== host` check blocks EVERY mutation
        // with "cross-origin request blocked". Compare against the forwarded
        // host chain too, and trust the well-known local/quick-tunnel origins
        // (configurable via APP_TRUSTED_ORIGINS, comma-separated, `*.`-wildcards
        // allowed). The CSRF token above already proves this is our own app.
        const origin = req.headers.origin;
        if (origin) {
          let allowed = false;
          try {
            const o = new URL(origin);
            const hosts = new Set([
              req.headers.host || '',
              req.headers['x-forwarded-host'] || '',
              ...(req.headers['x-forwarded-host'] || '').split(',').map(s => s.trim()),
              'localhost:3000', 'localhost:4000', 'localhost',
              '127.0.0.1:3000', '127.0.0.1:4000', '127.0.0.1'
            ]);
            if (hosts.has(o.host)) allowed = true;
            for (const pattern of allTrustedOrigins) {
              if (hostMatches(o.host, pattern)) { allowed = true; break; }
            }
          } catch { allowed = false; }
          if (!allowed) return res.status(403).json({ error: 'cross-origin request blocked' });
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

// Channel resolver (plan §14.2): :channelId param → X-Channel-Id → default
export function channelResolver() {
  return (req, res, next) => {
    req.channelId = req.params?.channelId || req.headers['x-channel-id'] || 'default';
    next();
  };
}

// Simple in-memory rate limiter (login brute-force guard, plan §11.2)
const buckets = new Map();
export function rateLimit({ key, limit, windowMs }) {
  return (req, res, next) => {
    const k = key(req);
    const now = Date.now();
    const b = buckets.get(k) || { count: 0, reset: now + windowMs };
    if (now > b.reset) { b.count = 0; b.reset = now + windowMs; }
    b.count++;
    buckets.set(k, b);
    if (b.count > limit) {
      return res.status(429).json({ error: 'too many requests, try again later' });
    }
    next();
  };
}

export function errorHandler() {
  return (err, req, res, next) => { // eslint-disable-line no-unused-vars
    const status = err.status || 500;
    if (status >= 500) console.error('[api:error]', err);
    res.status(status).json({
      error: err.code || err.message,
      detail: err.detail || undefined
    });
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
