import { Router } from 'express';
import { one, query } from '../../db/pool.mjs';
import { id as genId, sha256 } from '../../db/ids.mjs';
import { hashPassword, verifyPassword } from '../../security/password.mjs';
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

  router.post('/login', rateLimit({ key: r => `login:${r.ip}:${r.body?.email || ''}`, limit: 5, windowMs: 15 * 60_000 }), h(async (req, res) => {
    const { email, password } = req.body || {};
    const user = await one({ text: `SELECT * FROM users WHERE email=$1`, values: [String(email || '').toLowerCase()] });
    if (!user || !password || !verifyPassword(password, user.password_hash)) {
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
    if (!auth) return res.status(401).json({ error: 'authentication required' });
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
