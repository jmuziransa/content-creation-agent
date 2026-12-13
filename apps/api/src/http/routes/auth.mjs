import { Router } from 'express';
import { one, query } from '../../db/pool.mjs';
import { id as genId} from '../../db/ids.mjs';
import { hashPassword, verifyPassword, verifyDummyPassword } from '../../security/password.mjs';
import { tokenHash, safeEqual } from '../../security/sessions.mjs';
import { h, rateLimit, parseCookies, authenticate } from '../middleware.mjs';
import { sameOriginAllowed } from '../origins.mjs';
import { audit } from '../../domain/audit/service.mjs';
import { setSessionCookie, clearSessionCookie } from '../cookie.mjs';
import { createSession, revokeOtherSessions } from '../../domain/auth/sessions.mjs';

export function authRouter() {
  const router = Router();

  // First-boot owner creation (plan §11.2)
  router.post('/setup', rateLimit({ key: r => `setup:${r.ip}`, limit: 10, windowMs: 15 * 60_000 }), h(async (req, res) => {
    const count = await one({ text: `SELECT COUNT(*)::int AS n FROM users` });
    if (count.n > 0) return res.status(409).json({ error: 'owner already exists; use /api/auth/login' });
    const { email, name, password } = req.body || {};
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'valid email required' });
    if (!password || String(password).length < 12) return res.status(400).json({ error: 'password must be at least 12 characters' });
    if (!name || String(name).trim().length < 2) return res.status(400).json({ error: 'name required' });

    const userId = genId('usr');
    await query({
      text: `INSERT INTO users (id, email, name, password_hash, role) VALUES ($1,$2,$3,$4,'owner')`,
      values: [userId, String(email).toLowerCase(), String(name).trim(), hashPassword(password)]
    });
    await audit({ userId, action: 'user.setup', targetType: 'user', targetId: userId, ip: req.ip });
    const session = await createSession(userId, req);
    setSessionCookie(res, session.token, null, req);
    res.json({ user: { id: userId, email, name, role: 'owner' }, csrfToken: session.csrfToken });
  }));

  // ── invite redemption (public — the invitee has no session yet) ───────
  // QA round 2: admin creates the account with a link; the invitee opens
  // /login?invite=TOKEN, sees this email, sets a password, lands logged in.
  router.get('/invite/:token', h(async (req, res) => {
    const row = await one({
      text: `SELECT id, email, name, role FROM users WHERE invite_token=$1 AND (invite_expires_at IS NULL OR invite_expires_at > now())`,
      values: [String(req.params.token || '').slice(0, 100)]
    });
    if (!row) return res.status(404).json({ error: 'invite not found, expired, or already used' });
    res.json({ valid: true, email: row.email, name: row.name, role: row.role });
  }));

  router.post('/invite/redeem',
    rateLimit({ key: r => `invite:${r.ip}`, limit: 10, windowMs: 15 * 60_000 }),
    h(async (req, res) => {
      const { token, password } = req.body || {};
      if (!password || String(password).length < 12) return res.status(400).json({ error: 'password must be at least 12 characters' });
      const row = await one({
        text: `SELECT id, email FROM users WHERE invite_token=$1 AND (invite_expires_at IS NULL OR invite_expires_at > now())`,
        values: [String(token || '').slice(0, 100)]
      });
      if (!row) return res.status(404).json({ error: 'invite not found, expired, or already used' });
      await query({
        text: `UPDATE users SET password_hash=$2, invite_token=NULL, updated_at=now() WHERE id=$1`,
        values: [row.id, hashPassword(String(password))]
      });
      await audit({ userId: row.id, action: 'user.invite.redeem', targetType: 'user', targetId: row.id, ip: req.ip });
      const session = await createSession(row.id, req);
      setSessionCookie(res, session.token, null, req);
      res.json({ ok: true, email: row.email });
    })
  );

  // Two limiter layers: the per-IP bucket (30/15min) stops password
  // spraying — the old key embedded the client-chosen email, so an
  // attacker had unlimited fresh keys and could also fill the bucket map
  // to throttle nothing at all. The per-IP+email bucket (5/15min) keeps
  // the tight per-account brute-force guard.
  // In development, all requests appear to come from 127.0.0.1 (the Next.js
  // proxy), so we raise the limits significantly to avoid false positives.
  const isDev = process.env.NODE_ENV !== 'production';
  const loginIpLimit = isDev ? 300 : 30;
  const loginIpEmailLimit = isDev ? 50 : 5;
  router.post('/login',
    rateLimit({ key: r => `login-ip:${r.ip}`, limit: loginIpLimit, windowMs: 15 * 60_000 }),
    rateLimit({ key: r => `login:${r.ip}:${String(r.body?.email || '').toLowerCase()}`, limit: loginIpEmailLimit, windowMs: 15 * 60_000 }),
    h(async (req, res) => {
      const { email, password } = req.body || {};
      const user = await one({ text: `SELECT * FROM users WHERE email=$1`, values: [String(email || '').toLowerCase()] });
      // always burn one scrypt so a missing account is indistinguishable
      // from a wrong password (timing equalizer above)
      const ok = user && password
        ? verifyPassword(password, user.password_hash)
        : Boolean(verifyDummyPassword(String(password || '')));
      if (!user || !ok) {
        return res.status(401).json({ error: 'invalid email or password' });
      }
    const session = await createSession(user.id, req);
    setSessionCookie(res, session.token, null, req);
    await audit({ userId: user.id, action: 'user.login', targetType: 'user', targetId: user.id, ip: req.ip });
    res.json({ user: { id: user.id, email: user.email, name: user.name, role: user.role }, csrfToken: session.csrfToken });
  }));

  router.post('/logout', h(async (req, res) => {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies.sid) {
      await query({ text: `DELETE FROM sessions WHERE id=$1`, values: [tokenHash(cookies.sid)] });
    }
    clearSessionCookie(res, req);
    res.json({ ok: true });
  }));

  // Password change (audit SEC-21). There was no way to change a password
  // at all from the app, so "rotate credentials after a leak" was a
  // database edit. Changing it now revokes every other session: if the
  // reason for the change was a stolen cookie, the old cookie is already
  // dead when the response lands. The calling tab stays signed in.
  router.post('/password',
    rateLimit({ key: r => `pwd:${r.ip}`, limit: 10, windowMs: 15 * 60_000 }),
    h(async (req, res) => {
      const auth = await authenticate(req);
      if (!auth || auth.error) return res.status(401).json({ error: 'authentication required' });
      // this router mounts before requireAuth(), so the CSRF + origin guard
      // that middleware installs for cookie mutations has to run here too
      if (!auth.csrfExempt) {
        if (!safeEqual(req.headers['x-csrf-token'], auth.csrfToken)) {
          return res.status(403).json({ error: 'CSRF token missing or invalid' });
        }
        if (!sameOriginAllowed(req, req.headers.origin)) {
          return res.status(403).json({ error: 'cross-origin request blocked' });
        }
      }
      const { currentPassword, newPassword } = req.body || {};
      if (!newPassword || String(newPassword).length < 12) {
        return res.status(400).json({ error: 'new password must be at least 12 characters' });
      }
      const user = await one({ text: `SELECT id, password_hash FROM users WHERE id=$1`, values: [auth.user.id] });
      if (!user) return res.status(401).json({ error: 'authentication required' });
      if (!verifyPassword(String(currentPassword || ''), user.password_hash)) {
        return res.status(403).json({ error: 'current password is incorrect' });
      }
      await query({ text: `UPDATE users SET password_hash=$2, updated_at=now() WHERE id=$1`, values: [user.id, hashPassword(String(newPassword))] });
      const revoked = await revokeOtherSessions(user.id, auth.session?.id || null);
      await audit({ userId: user.id, action: 'user.password.change', targetType: 'user', targetId: user.id, detail: { revokedSessions: revoked }, ip: req.ip });
      res.json({ ok: true, revokedOtherSessions: revoked });
    })
  );

  router.get('/me', h(async (req, res) => {
    const count = await one({ text: `SELECT COUNT(*)::int AS n FROM users` });
    if (count.n === 0) return res.json({ setupRequired: true });
    const auth = await authenticate(req);
    // an invalid Bearer token is reported as a truthy { error } object —
    // without the .error check this route answered 200 with no user,
    // dropping API-token clients into a broken half-authenticated state
    if (!auth || auth.error) return res.status(401).json({ error: auth?.error || 'authentication required' });
    res.json({
      user: auth.user,
      csrfToken: auth.csrfToken || null,
      via: auth.via
    });
  }));

  return router;
}
