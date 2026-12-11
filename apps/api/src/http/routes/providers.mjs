import { Router } from 'express';
import { one, many, query} from '../../db/pool.mjs';
import { id as genId} from '../../db/ids.mjs';
import { encrypt, decrypt, secretHint } from '../../security/crypto.mjs';
import { createTextAdapter } from '../../domain/providers/adapters/text.mjs';
import { createTtsAdapter } from '../../domain/providers/adapters/tts.mjs';
import { PROVIDER_CATALOG } from '../../domain/providers/catalog.mjs';
import { audit } from '../../domain/audit/service.mjs';
import { h, requireRole } from '../middleware.mjs';

// Providers API (plan §14.1): global configs CRUD, test connection.
// Secrets are encrypted at rest (AES-256-GCM) and NEVER returned by the API.
// Writes are admin-only (audit BE-03): a viewer could previously repoint a
// provider's base_url at a host they control and receive the decrypted API
// key with the next generation call — credential exfiltration in three
// requests.

const CAPABILITIES = Object.keys(PROVIDER_CATALOG);

// base_url must be https and public: it is fetched server-side with the
// decrypted secret attached (audit BE-03, same SSRF class as CS-03).
function assertSafeBaseUrl(raw) {
  if (!raw) return null;
  let u;
  try { u = new URL(String(raw)); } catch { const e = new Error('baseUrl must be a valid URL'); e.status = 400; throw e; }
  if (u.protocol !== 'https:') { const e = new Error('baseUrl must use https'); e.status = 400; throw e; }
  const host = u.hostname;
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[::1\])/.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host)) {
    const e = new Error('baseUrl must be a public host, not a private address'); e.status = 400; throw e;
  }
  return String(raw);
}

// Curated Edge-TTS voice catalog (subset that sounds good for narration);
// any other edge-tts voice id still works via extra.voice.
const VOICES = [
  { id: 'en-US-ChristopherNeural', label: 'Christopher', gender: 'male', tone: 'deep, documentary', language: 'en-US' },
  { id: 'en-US-GuyNeural', label: 'Guy', gender: 'male', tone: 'plain, matter-of-fact', language: 'en-US' },
  { id: 'en-US-AndrewNeural', label: 'Andrew', gender: 'male', tone: 'warm, storyteller', language: 'en-US' },
  { id: 'en-US-RogerNeural', label: 'Roger', gender: 'male', tone: 'calm, explainy', language: 'en-US' },
  { id: 'en-US-AriaNeural', label: 'Aria', gender: 'female', tone: 'bright, energetic', language: 'en-US' },
  { id: 'en-US-JennyNeural', label: 'Jenny', gender: 'female', tone: 'conversational', language: 'en-US' },
  { id: 'en-US-MichelleNeural', label: 'Michelle', gender: 'female', tone: 'warm, documentary', language: 'en-US' },
  { id: 'en-GB-RyanNeural', label: 'Ryan', gender: 'male', tone: 'british, dry', language: 'en-GB' },
  { id: 'en-GB-SoniaNeural', label: 'Sonia', gender: 'female', tone: 'british, crisp', language: 'en-GB' },
  { id: 'en-AU-NatashaNeural', label: 'Natasha', gender: 'female', tone: 'australian, friendly', language: 'en-AU' },
  { id: 'en-KE-AsaphNeural', label: 'Asaph', gender: 'male', tone: 'kenyan english', language: 'en-KE' },
  { id: 'en-IN-NeerjaNeural', label: 'Neerja', gender: 'female', tone: 'indian english', language: 'en-IN' }
];

export function providersRouter() {
  const router = Router();

  router.get('/', h(async (req, res) => {
    const rows = await many({
      text: `SELECT pc.id, pc.scope, pc.channel_id, pc.capability, pc.provider_id, pc.label, pc.model,
                    pc.base_url, pc.secret_hint, pc.extra, pc.enabled, pc.priority, pc.created_at,
                    ph.status AS health, ph.latency_ms, ph.last_error, ph.last_checked_at
             FROM provider_configs pc
             LEFT JOIN provider_health ph ON ph.provider_config_id = pc.id
             WHERE pc.scope = 'global' OR pc.channel_id = $1
             ORDER BY pc.capability, pc.priority, pc.created_at`,
      values: [req.channelId || '']
    });
    res.json({
      providers: rows.map(r => ({ ...r, secret: undefined })),
      catalog: PROVIDER_CATALOG,
      capabilities: CAPABILITIES
    });
  }));

  // ── Voice catalog (TTS): curated Edge-TTS voices + preview synthesis ──
  router.get('/voices', h(async (req, res) => {
    res.json({ voices: VOICES });
  }));

  router.get('/voices/preview', h(async (req, res) => {
    const voice = String(req.query.voice || '');
    const meta = VOICES.find(v => v.id === voice);
    if (!meta) return res.status(404).json({ error: 'unknown voice' });
    const { execFile } = await import('node:child_process');
    const fs = await import('node:fs');
    const path = await import('node:path');
    const os = await import('node:os');
    // resolve edge-tts the same way the render stack does: project venv first
    const edgeBin = ['/home/z/.venv/bin/edge-tts', '/usr/local/bin/edge-tts', '/usr/bin/edge-tts']
      .find(p => fs.existsSync(p)) || 'edge-tts';
    const dir = path.join(os.tmpdir(), 'cca-voice-previews');
    fs.mkdirSync(dir, { recursive: true });
    const out = path.join(dir, `${voice}.mp3`);
    // cached preview (same text every time) — instant replays. The render
    // writes a unique temp file and renames it into place: the served path
    // is never a partially-written file, and a pre-planted symlink at the
    // predictable cache path cannot be written through.
    if (!fs.existsSync(out) || fs.statSync(out).size < 1024) {
      const tmp = path.join(dir, `.${voice}.${process.pid}.${Date.now()}.tmp`);
      await new Promise((resolve, reject) => {
        execFile(edgeBin, ['--text', 'This is how I sound. Every word lands on its beat.', '--write-media', tmp, '--voice', voice],
          { timeout: 30_000 }, (err, _so, se) => err ? reject(new Error(String(se || err).slice(0, 300))) : resolve(void 0));
      }).catch(e => {
        fs.rmSync(tmp, { force: true });
        const err = new Error(`voice preview unavailable: ${e.message}`);
        err.status = 503;
        throw err;
      });
      fs.renameSync(tmp, out);
    }
    res.setHeader('content-type', 'audio/mpeg');
    res.setHeader('cache-control', 'public, max-age=86400');
    // pipe() does not forward stream errors — an unhandled 'error' event on
    // a failed read (file swapped out mid-response, disk error) used to
    // crash the process
    const stream = fs.createReadStream(out);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  }));

  router.post('/', requireRole('admin'), h(async (req, res) => {
    const { capability, providerId, label, model, baseUrl, secret, extra, priority } = req.body || {};
    if (!CAPABILITIES.includes(capability)) return res.status(400).json({ error: `capability must be one of ${CAPABILITIES.join(', ')}` });
    const catalog = PROVIDER_CATALOG[capability].find(p => p.id === providerId);
    if (!catalog) return res.status(400).json({ error: `unknown provider "${providerId}" for ${capability}` });
    const safeBaseUrl = assertSafeBaseUrl(baseUrl);

    const pid = genId('pc');
    await query({
      text: `INSERT INTO provider_configs (id, scope, capability, provider_id, label, model, base_url, secret_encrypted, secret_hint, extra, enabled, priority)
             VALUES ($1,'global',$2,$3,$4,$5,$6,$7,$8,$9,TRUE,$10)`,
      values: [
        pid, capability, providerId,
        label || catalog.label, model || null, safeBaseUrl,
        secret ? encrypt(String(secret)) : null,
        secret ? secretHint(String(secret)) : null,
        JSON.stringify(extra || {}), priority || 100
      ]
    });
    await query({
      text: `INSERT INTO provider_health (provider_config_id, status) VALUES ($1, 'unconfigured')
             ON CONFLICT (provider_config_id) DO NOTHING`,
      values: [pid]
    });
    await audit({ userId: req.user?.id, channelId: req.channelId, action: 'provider.create', targetType: 'provider', targetId: pid, detail: { capability, providerId }, ip: req.ip });
    res.status(201).json({ id: pid, capability, providerId });
  }));

  router.put('/:id', requireRole('admin'), h(async (req, res) => {
    const row = await one({ text: `SELECT * FROM provider_configs WHERE id=$1`, values: [req.params.id] });
    if (!row) return res.status(404).json({ error: 'provider config not found' });
    const patch = req.body || {};
    const safeBaseUrl = patch.baseUrl !== undefined ? assertSafeBaseUrl(patch.baseUrl) : null;
    await query({
      text: `UPDATE provider_configs SET
               label = COALESCE($2, label),
               model = COALESCE($3, model),
               base_url = COALESCE($4, base_url),
               secret_encrypted = CASE WHEN $5::text IS NOT NULL THEN $6 ELSE secret_encrypted END,
               secret_hint = CASE WHEN $5::text IS NOT NULL THEN $7 ELSE secret_hint END,
               extra = COALESCE($8::jsonb, extra),
               enabled = COALESCE($9, enabled),
               priority = COALESCE($10, priority),
               updated_at = now()
             WHERE id = $1`,
      values: [
        row.id, patch.label ?? null, patch.model ?? null, safeBaseUrl,
        patch.secret !== undefined ? 'set' : null,
        patch.secret !== undefined ? encrypt(String(patch.secret)) : null,
        patch.secret !== undefined ? secretHint(String(patch.secret)) : null,
        patch.extra ? JSON.stringify(patch.extra) : null,
        patch.enabled ?? null, patch.priority ?? null
      ]
    });
    await audit({ userId: req.user?.id, channelId: req.channelId, action: 'provider.update', targetType: 'provider', targetId: row.id, detail: { fields: Object.keys(patch) }, ip: req.ip });
    res.json({ ok: true });
  }));

  router.delete('/:id', requireRole('admin'), h(async (req, res) => {
    await query({ text: `DELETE FROM provider_configs WHERE id=$1`, values: [req.params.id] });
    await audit({ userId: req.user?.id, channelId: req.channelId, action: 'provider.delete', targetType: 'provider', targetId: req.params.id, ip: req.ip });
    res.json({ ok: true });
  }));

  // Test connection: exercises the real adapter with the stored secret
  router.post('/:id/test', requireRole('admin'), h(async (req, res) => {
    const row = await one({ text: `SELECT * FROM provider_configs WHERE id=$1`, values: [req.params.id] });
    if (!row) return res.status(404).json({ error: 'provider config not found' });
    const secret = decrypt(row.secret_encrypted);
    const started = Date.now();
    let ok = false, error = null, detail = '';
    try {
      if (row.capability === 'text') {
        const adapter = createTextAdapter({ providerId: row.provider_id, secret, model: row.model, baseUrl: row.base_url, extra: row.extra || {} });
        const out = await adapter.complete({ messages: [{ role: 'user', content: 'Reply with exactly: ok' }], maxTokens: 10 });
        ok = Boolean(out?.text);
        detail = String(out?.text || '').slice(0, 80);
      } else if (row.capability === 'tts') {
        const adapter = createTtsAdapter({ providerId: row.provider_id, secret, model: row.model, baseUrl: row.base_url, extra: row.extra || {} });
        const os = await import('node:os');
        const fs = await import('node:fs');
        const path = await import('node:path');
        const out = path.join(os.tmpdir(), `cca_tts_test_${Date.now()}.mp3`);
        const r = await adapter.synthesize({ text: 'Connection test.', outPath: out });
        ok = r.durationSeconds > 0;
        detail = `${r.durationSeconds.toFixed(1)}s of audio`;
        fs.rmSync(out, { force: true });
      } else {
        ok = Boolean(secret);
        detail = 'configuration present (adapter-specific probe runs at first use)';
      }
    } catch (err) {
      error = String(err.message).slice(0, 300);
    }
    const latency = Date.now() - started;
    const { recordOutcome } = await import('../../domain/providers/registry.mjs');
    await recordOutcome({ configId: row.id, ok, latencyMs: latency, error });
    res.json({ ok, latencyMs: latency, error, detail });
  }));

  return router;
}

// NB: the mode↔provider gate is enforced where bindings are written
// (domain/channels/service.mjs and domain/providers/registry.mjs call
// capabilityAllowed() directly — audit BE-03/BE-19). The unused
// assertProviderAllowedForMode wrapper was deleted rather than left as
// a second, drifting copy of the check.
