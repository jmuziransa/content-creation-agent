import { Router } from 'express';
import { one, many, query } from '../../db/pool.mjs';
import { id as genId, sha256 } from '../../db/ids.mjs';
import { hashPassword } from '../../security/password.mjs';
import { requireRole, h } from '../middleware.mjs';
import { audit } from '../../domain/audit/service.mjs';
import { listAudit } from '../../domain/audit/service.mjs';
import {
  listSessions, revokeAllSessions, revokeOtherSessions, revokeSession
} from '../../domain/auth/sessions.mjs';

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
        text: `INSERT INTO users (id, email, name, password_hash, role, invite_token, invite_expires_at)
               VALUES ($1,$2,$3,$4,$5,$6, now() + interval '7 days')`,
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
    const target = await one({ text: `SELECT id, role FROM users WHERE id=$1`, values: [req.params.id] });
    if (!target) return res.status(404).json({ error: 'user not found' });
    // the owner outranks admins (owner=3 > admin=2): without this check a
    // co-admin could demote the instance owner and — since 'owner' is not
    // assignable via the API — lock them out of their own instance forever
    if (target.role === 'owner' && role && req.user.role !== 'owner') {
      return res.status(403).json({ error: 'the owner role cannot be changed by an admin' });
    }
    // the owner demoting themselves is the same dead end from the other
    // side: no API path creates another owner, so the instance would have
    // zero owners and every owner-only operation unreachable
    if (target.role === 'owner' && target.id === req.user.id && role) {
      return res.status(403).json({ error: 'the owner cannot demote themselves — transfer ownership in the database first' });
    }
    await query({
      text: `UPDATE users SET role=COALESCE($2, role), name=COALESCE($3, name), updated_at=now() WHERE id=$1`,
      values: [req.params.id, role || null, name || null]
    });
    // a demoted user's other sessions keep rendering their old role until
    // reload — force a re-login on any privilege change (audit SEC-21)
    if (role) {
      await query({ text: `DELETE FROM sessions WHERE user_id=$1`, values: [req.params.id] });
    }
    await audit({ userId: req.user.id, action: 'user.update', targetType: 'user', targetId: req.params.id, detail: { role, name }, ip: req.ip });
    res.json({ ok: true });
  }));

  // Admin "sign this user out everywhere" (audit SEC-21). Deleting the user
  // is not a substitute: a demoted or compromised account needs its live
  // sessions killed while the account itself survives.
  router.delete('/:id/sessions', requireRole('admin'), h(async (req, res) => {
    const target = await one({ text: `SELECT id, role FROM users WHERE id=$1`, values: [req.params.id] });
    if (!target) return res.status(404).json({ error: 'user not found' });
    if (target.role === 'owner' && req.user.role !== 'owner') {
      return res.status(403).json({ error: 'only the owner can end the owner\'s sessions' });
    }
    const revoked = await revokeAllSessions(target.id);
    await audit({ userId: req.user.id, action: 'user.sessions.revoke', targetType: 'user', targetId: target.id, detail: { revoked }, ip: req.ip });
    res.json({ ok: true, revoked });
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

  // Token minting (audit BE-02): any authenticated user — a viewer included
  // — could mint a permanent publish-capable token for any channel. Now:
  // editor+ to mint at all, publish scope requires admin/owner, channel ids
  // are validated, and every token expires (default 90 days, cap 365).
  router.post('/', requireRole('editor'), h(async (req, res) => {
    const { name = 'token', scopes = ['read'], channelIds = [], expiresInDays = 90 } = req.body || {};
    // `scopes` used to be trusted to be an array: `scopes.includes(...)` on a
    // string or an object threw a TypeError and the client got a 500 for a
    // malformed body. A bad request is a 400.
    if (!Array.isArray(scopes)) return res.status(400).json({ error: 'scopes must be an array' });
    if (scopes.includes('publish') && !['admin', 'owner'].includes(req.user.role)) {
      return res.status(403).json({ error: 'publish scope requires an admin or owner account' });
    }
    const valid = [...new Set(scopes)].filter(s => ['read', 'write', 'publish'].includes(s));
    if (!valid.length) return res.status(400).json({ error: 'scopes must include read/write/publish' });
    if (!Array.isArray(channelIds)) return res.status(400).json({ error: 'channelIds must be an array' });
    // a channel-bound token must not mint its way out of its binding (the
    // empty channel_ids means "all channels"): the child's scopes stay a
    // subset of the parent's, and its channels a non-empty subset of the
    // parent's
    if (req.auth?.via === 'api_token' && Array.isArray(req.auth.channelIds) && req.auth.channelIds.length) {
      if (!channelIds.length) {
        return res.status(403).json({ error: 'this token is bound to specific channels — name the channels the new token may use' });
      }
      const outside = channelIds.filter(id => !req.auth.channelIds.includes(id));
      if (outside.length) {
        return res.status(403).json({ error: 'this token cannot mint access to channels outside its binding' });
      }
      const beyond = valid.filter(s => !req.auth.scopes.includes(s));
      if (beyond.length) {
        return res.status(403).json({ error: `this token cannot mint the scope(s) it does not hold: ${beyond.join(', ')}` });
      }
    }
    for (const channelId of channelIds) {
      const ch = await one({ text: `SELECT id FROM channels WHERE id=$1`, values: [channelId] });
      if (!ch) return res.status(400).json({ error: `unknown channel: ${channelId}` });
    }
    const days = Math.min(365, Math.max(1, Number(expiresInDays) || 90));
    const token = `cca_${await cryptoRandom()}`;
    const tid = genId('tkn');
    await query({
      text: `INSERT INTO api_tokens (id, user_id, name, token_hash, token_hint, scopes, channel_ids, expires_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7, now() + make_interval(days => $8))`,
      values: [tid, req.user.id, name, sha256(token), token.slice(-4), JSON.stringify(valid), JSON.stringify(channelIds), days]
    });
    await audit({ userId: req.user.id, action: 'token.create', targetType: 'api_token', targetId: tid, detail: { name, scopes: valid, expiresInDays: days }, ip: req.ip });
    res.status(201).json({ id: tid, token, expiresInDays: days, note: 'store this token now — it is never shown again' });
  }));

  // admin view of every token on the instance (audit BE-02): a leaked token
  // could previously only be revoked by the user who minted it
  router.get('/all', requireRole('admin'), h(async (req, res) => {
    const rows = await many({
      text: `SELECT t.id, t.name, t.token_hint, t.scopes, t.channel_ids, t.last_used_at, t.expires_at, t.created_at, u.email
             FROM api_tokens t JOIN users u ON u.id=t.user_id ORDER BY t.created_at DESC`
    });
    res.json({ tokens: rows });
  }));

  // admin revocation of any token (audit BE-02)
  router.delete('/all/:id', requireRole('admin'), h(async (req, res) => {
    await query({ text: `DELETE FROM api_tokens WHERE id=$1`, values: [req.params.id] });
    await audit({ userId: req.user.id, action: 'token.revoke', targetType: 'api_token', targetId: req.params.id, ip: req.ip });
    res.json({ ok: true });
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

export function sessionsRouter() {
  // The caller's own sessions (audit SEC-21). `id` is sha256(token): it
  // names a row without being usable as a credential, and every delete is
  // scoped by user_id so guessing another user's id revokes nothing.
  const router = Router();

  router.get('/', h(async (req, res) => {
    const rows = await listSessions(req.user.id);
    const currentId = req.auth?.session?.id || null;
    res.json({
      sessions: rows.map(r => ({
        ...r,
        id: r.id,
        current: currentId ? r.id === currentId : Boolean(r.current),
        // never echo the full user agent string back for no reason
        user_agent: String(r.user_agent || '').slice(0, 120)
      }))
    });
  }));

  router.delete('/', h(async (req, res) => {
    // "sign out everywhere else" — the current cookie keeps working
    const revoked = await revokeOtherSessions(req.user.id, req.auth?.session?.id || null);
    await audit({ userId: req.user.id, action: 'session.revoke_others', targetType: 'user', targetId: req.user.id, detail: { revoked }, ip: req.ip });
    res.json({ ok: true, revoked });
  }));

  router.delete('/:id', h(async (req, res) => {
    const ok = await revokeSession(req.user.id, req.params.id);
    if (!ok) return res.status(404).json({ error: 'session not found' });
    await audit({ userId: req.user.id, action: 'session.revoke', targetType: 'session', targetId: String(req.params.id).slice(0, 64), ip: req.ip });
    res.json({ ok: true });
  }));

  return router;
}

export function auditRouter() {
  const router = Router();
  router.get('/', requireRole('admin'), h(async (req, res) => {
    res.json({
      entries: await listAudit({ limit: Math.min(200, Math.max(1, Math.floor(Number(req.query.limit) || 100))), channelId: req.query.channelId || null })
    });
  }));
  return router;
}

export function settingsRouter() {
  // app_settings is the instance-wide configuration store — the natural
  // home for future secrets, so reads are admin-only too (audit BE-16), and
  // writes take an allowlist of known keys with scalar values only (the old
  // store stringified objects into "[object Object]" and the retention
  // worker then computed Number("NaN") three subsystems away).
  //
  // The allowlist names the settings the application actually reads. It
  // used to name 'retention.days', 'retention.keep_productions',
  // 'scheduler.paused', 'publishing.default_visibility' and
  // 'clips.default_count' — none of which anything consumes — while
  // refusing the keys the retention worker does read
  // ('retention.notifications_days' and friends). So writing a setting
  // either did nothing or was rejected as "unknown": both silent.
  const ALLOWED_KEYS = new Set([
    'retention.notifications_days',
    'retention.audit_days',
    'retention.webhook_deliveries_days',
    'retention.jobs_days',
    'retention.intermediate_artifacts_days'
  ]);
  const router = Router();
  router.get('/', requireRole('admin'), h(async (req, res) => {
    res.json({
      settings: Object.fromEntries((await many({ text: `SELECT key, value, description FROM app_settings` })).map(r => [r.key, { value: r.value, description: r.description }]))
    });
  }));
  router.put('/', requireRole('admin'), h(async (req, res) => {
    const entries = Object.entries(req.body || {});
    for (const [key] of entries) {
      if (!ALLOWED_KEYS.has(key)) return res.status(400).json({ error: `unknown setting: ${key}` });
    }
    for (const [key, value] of entries) {
      if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
        return res.status(400).json({ error: `${key} must be a scalar value` });
      }
      // a retention window that is not a positive number is ignored by the
      // worker (Number('abc') → NaN → the built-in default), so the write
      // would look like it worked and change nothing
      if (key.endsWith('_days')) {
        const days = Number(value);
        if (!Number.isFinite(days) || days <= 0) {
          return res.status(400).json({ error: `${key} must be a positive number of days` });
        }
      }
      await query({
        text: `INSERT INTO app_settings (key, value, description) VALUES ($1,$2,'set via API')
               ON CONFLICT (key) DO UPDATE SET value=$2, updated_at=now()`,
        values: [key, String(value).slice(0, 2000)]
      });
    }
    await audit({ userId: req.user.id, action: 'settings.update', targetType: 'app_settings', detail: { keys: entries.map(([k]) => k) }, ip: req.ip });
    res.json({ ok: true, updated: entries.map(([k]) => k) });
  }));
  return router;
}
