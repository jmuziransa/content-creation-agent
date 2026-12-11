import { Router } from 'express';
import { one, query } from '../../db/pool.mjs';
import { id as genId} from '../../db/ids.mjs';
import { hashPassword, verifyPassword, verifyDummyPassword } from '../../security/password.mjs';
import { newSessionToken, newCsrfToken, tokenHash } from '../../security/sessions.mjs';
import { config } from '../../config.mjs';
import { h, rateLimit, parseCookies, authenticate } from '../middleware.mjs';
import { audit } from '../../domain/audit/service.mjs';
import { setSessionCookie } from '../cookie.mjs';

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
    setSessionCookie(res, session.token);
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
      setSessionCookie(res, session.token);
      res.json({ ok: true, email: row.email });
    })
  );

  // Two limiter layers: the per-IP bucket (30/15min) stops password
  // spraying — the old key embedded the client-chosen email, so an
  // attacker had unlimited fresh keys and could also fill the bucket map
  // to throttle nothing at all. The per-IP+email bucket (5/15min) keeps
  // the tight per-account brute-force guard.
  router.post('/login',
    rateLimit({ key: r => `login-ip:${r.ip}`, limit: 30, windowMs: 15 * 60_000 }),
    rateLimit({ key: r => `login:${r.ip}:${String(r.body?.email || '').toLowerCase()}`, limit: 5, windowMs: 15 * 60_000 }),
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
    setSessionCookie(res, session.token);
    await audit({ userId: user.id, action: 'user.login', targetType: 'user', targetId: user.id, ip: req.ip });
    res.json({ user: { id: user.id, email: user.email, name: user.name, role: user.role }, csrfToken: session.csrfToken });
  }));

  router.post('/logout', h(async (req, res) => {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies.sid) {
      await query({ text: `DELETE FROM sessions WHERE id=$1`, values: [tokenHash(cookies.sid)] });
    }
    res.clearCookie('sid');
    res.json({ ok: true });
  }));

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

async function createSession(userId, req) {
  const token = newSessionToken();
  const csrfToken = newCsrfToken();
  await query({
    text: `INSERT INTO sessions (id, user_id, csrf_token, expires_at, ip, user_agent)
           VALUES ($1,$2,$3, now() + ($4::bigint * interval '1 hour'), $5, $6)`,
    values: [tokenHash(token), userId, csrfToken, config.sessionTtlHours, req.ip, String(req.headers['user-agent'] || '').slice(0, 200)]
  });
  return { token, csrfToken };
}
