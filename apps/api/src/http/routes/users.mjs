import { Router } from 'express';
import { one, many, query } from '../../db/pool.mjs';
import { id as genId, sha256 } from '../../db/ids.mjs';
import { hashPassword } from '../../security/password.mjs';
import { requireRole, h } from '../middleware.mjs';
import { audit } from '../../domain/audit/service.mjs';
import { listAudit } from '../../domain/audit/service.mjs';

export function usersRouter() {
  const router = Router();

  router.get('/', requireRole('admin'), h(async (req, res) => {
    res.json({
      users: await many({
        text: `SELECT id, email, name, role, created_at FROM users ORDER BY created_at`
      })
    });
  }));

  router.post('/', requireRole('admin'), h(async (req, res) => {
    const { email, name, password, role = 'editor', mode = 'password' } = req.body || {};
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'valid email required' });
    if (!['owner', 'admin', 'editor', 'viewer'].includes(role)) return res.status(400).json({ error: 'invalid role' });
    if (role === 'owner') return res.status(403).json({ error: 'owner role cannot be created via API' });
    const uid = genId('usr');

    // Invite-link mode (QA round 2): the account exists but cannot log in
    // until the link is redeemed and a password set. The placeholder hash is
    // random so the account is unusable without redemption.
    if (mode === 'invite') {
      const { randomBytes } = await import('node:crypto');
      const inviteToken = randomBytes(24).toString('base64url');
      await query({
        text: `INSERT INTO users (id, email, name, password_hash, role, invite_token) VALUES ($1,$2,$3,$4,$5,$6)`,
        values: [uid, String(email).toLowerCase(), String(name || '').trim(),
          hashPassword(randomBytes(24).toString('base64url')), role, inviteToken]
      });
      await audit({ userId: req.user.id, action: 'user.create', targetType: 'user', targetId: uid, detail: { email, role, mode: 'invite' }, ip: req.ip });
      return res.status(201).json({ id: uid, inviteToken, note: 'share the invite link — it sets a password on first use' });
    }

    if (!password || String(password).length < 12) return res.status(400).json({ error: 'password must be at least 12 characters' });
    await query({
      text: `INSERT INTO users (id, email, name, password_hash, role) VALUES ($1,$2,$3,$4,$5)`,
      values: [uid, String(email).toLowerCase(), String(name || '').trim(), hashPassword(password), role]
    });
    await audit({ userId: req.user.id, action: 'user.create', targetType: 'user', targetId: uid, detail: { email, role }, ip: req.ip });
    res.status(201).json({ id: uid });
  }));

  router.patch('/:id', requireRole('admin'), h(async (req, res) => {
    const { role, name } = req.body || {};
    if (role && !['admin', 'editor', 'viewer'].includes(role)) return res.status(400).json({ error: 'invalid role' });
    await query({
      text: `UPDATE users SET role=COALESCE($2, role), name=COALESCE($3, name), updated_at=now() WHERE id=$1`,
      values: [req.params.id, role || null, name || null]
    });
    await audit({ userId: req.user.id, action: 'user.update', targetType: 'user', targetId: req.params.id, detail: { role, name }, ip: req.ip });
    res.json({ ok: true });
  }));

  return router;
}

export function tokensRouter() {
  const router = Router();

  router.get('/', h(async (req, res) => {
    const rows = await many({
      text: `SELECT id, name, token_hint, scopes, channel_ids, last_used_at, expires_at, created_at
             FROM api_tokens WHERE user_id=$1 ORDER BY created_at`,
      values: [req.user.id]
    });
    res.json({ tokens: rows });
  }));

  router.post('/', h(async (req, res) => {
    const { name = 'token', scopes = ['read'], channelIds = [] } = req.body || {};
    const valid = scopes.filter(s => ['read', 'write', 'publish'].includes(s));
    if (!valid.length) return res.status(400).json({ error: 'scopes must include read/write/publish' });
    const token = `cca_${await cryptoRandom()}`;
    const tid = genId('tkn');
    await query({
      text: `INSERT INTO api_tokens (id, user_id, name, token_hash, token_hint, scopes, channel_ids)
             VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      values: [tid, req.user.id, name, sha256(token), token.slice(-4), JSON.stringify(valid), JSON.stringify(channelIds)]
    });
    await audit({ userId: req.user.id, action: 'token.create', targetType: 'api_token', targetId: tid, detail: { name, scopes: valid }, ip: req.ip });
    res.status(201).json({ id: tid, token, note: 'store this token now — it is never shown again' });
  }));

  router.delete('/:id', h(async (req, res) => {
    await query({ text: `DELETE FROM api_tokens WHERE id=$1 AND user_id=$2`, values: [req.params.id, req.user.id] });
    res.json({ ok: true });
  }));

  return router;
}

async function cryptoRandom() {
  const { randomBytes } = await import('node:crypto');
  return randomBytes(24).toString('base64url');
}

export function auditRouter() {
  const router = Router();
  router.get('/', requireRole('admin'), h(async (req, res) => {
    res.json({
      entries: await listAudit({ limit: Math.min(200, Number(req.query.limit) || 100), channelId: req.query.channelId || null })
    });
  }));
  return router;
}

export function settingsRouter() {
  const router = Router();
  router.get('/', h(async (req, res) => {
    res.json({
      settings: Object.fromEntries((await many({ text: `SELECT key, value, description FROM app_settings` })).map(r => [r.key, { value: r.value, description: r.description }]))
    });
  }));
  router.put('/', requireRole('admin'), h(async (req, res) => {
    for (const [key, value] of Object.entries(req.body || {})) {
      await query({
        text: `INSERT INTO app_settings (key, value) VALUES ($1,$2)
               ON CONFLICT (key) DO UPDATE SET value=$2, updated_at=now()`,
        values: [String(key).slice(0, 60), String(value).slice(0, 2000)]
      });
    }
    res.json({ ok: true });
  }));
  return router;
}
