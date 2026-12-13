import { many, one } from '../../db/pool.mjs';
import { decrypt } from '../../security/crypto.mjs';
import { assertPublicHttpUrl } from '../../security/net.mjs';
import { config } from '../../config.mjs';
import { capabilityAllowed, getMode } from '../modes/manifests.mjs';
import { isFreeProvider } from './catalog.mjs';

// Provider resolution (plan §6.2): channel bindings first, then global
// defaults; filtered by mode manifest (forbidden → empty), enabled,
// health, cost mode ($0 removes paid), priority. No process.env reads
// inside the pipeline — secrets come decrypted from the DB.

// Audit BE-03: "allowlist https: and reject private ranges on save AND
// before use". The save-side check lives in the route; this is the
// before-use half — a base_url that has become private (a DNS change, a
// row edited outside the API) must not receive the decrypted secret.
// A local endpoint is a legitimate base_url for the local providers, so
// it takes the explicit opt-in (ALLOW_PRIVATE_PROVIDER_URLS=1); the
// built-in local defaults are not stored in the database and are not
// affected either way.
//
// `resolve: false` is the save-time check (a literal address is judged,
// a hostname is not looked up yet); `resolve: true` is the use-time
// check, where the hostname is resolved and every address must be public.
export async function assertSafeProviderUrl(raw, { resolve = false } = {}) {
  if (!raw) return null;
  let u;
  try { u = new URL(String(raw)); } catch { const e = new Error('baseUrl must be a valid URL'); e.status = 400; throw e; }
  if (config.allowPrivateProviderUrls) {
    if (!['http:', 'https:'].includes(u.protocol)) { const e = new Error('baseUrl must be a http(s) URL'); e.status = 400; throw e; }
    return String(raw);
  }
  if (u.protocol !== 'https:') { const e = new Error('baseUrl must use https'); e.status = 400; throw e; }
  await assertPublicHttpUrl(String(raw), { allowPrivate: false, resolve, message: 'baseUrl must be a public host, not a private address' });
  return String(raw);
}

export async function listConfigs({ channelId, capability } = {}) {
  const rows = await many({
    text: `SELECT pc.*, ph.status AS health_status, ph.latency_ms, ph.last_error, ph.last_checked_at
           FROM provider_configs pc
           LEFT JOIN provider_health ph ON ph.provider_config_id = pc.id
           WHERE ($1::text IS NULL OR pc.capability = $1)
             AND (pc.scope = 'global' OR pc.channel_id = $2)
           ORDER BY CASE WHEN pc.channel_id = $2 THEN 0 ELSE 1 END, pc.priority ASC, pc.created_at ASC`,
    values: [capability || null, channelId || null]
  });
  return rows;
}

export async function resolveProvider({ channelId, capability, costMode = 'standard', modeId = null, requireHealthy = true }) {
  const candidates = await many({
    text: `SELECT pc.*, ph.status AS health_status
           FROM provider_configs pc
           LEFT JOIN provider_health ph ON ph.provider_config_id = pc.id
           WHERE pc.capability = $1
             AND pc.enabled = TRUE
             AND (pc.scope = 'global' OR pc.channel_id = $2)
           ORDER BY CASE WHEN pc.channel_id = $2 THEN 0 ELSE 1 END, pc.priority ASC, pc.created_at ASC`,
    values: [capability, channelId || '']
  });

  // Bindings first: if the channel bound specific providers for the capability,
  // only those (plus nothing else) resolve.
  const bindings = channelId ? await many({
    text: `SELECT b.provider_config_id FROM channel_provider_bindings b WHERE b.channel_id = $1 AND b.capability = $2`,
    values: [channelId, capability]
  }) : [];
  const boundIds = new Set(bindings.map(b => b.provider_config_id));
  const boundCandidates = candidates.filter(c => boundIds.has(c.id));
  const pool = boundIds.size ? boundCandidates : candidates;

  const viable = [];
  for (const pc of pool) {
    // 1. mode manifest gate (forbidden → excluded entirely)
    if (modeId) {
      const gate = capabilityAllowed(modeId, capability, { stockOnly: ['pexels', 'pixabay', 'openverse', 'local_procedural', 'uploaded'].includes(pc.provider_id) });
      if (!gate.allowed) continue;
    }
    // 2. health gate
    if (requireHealthy && pc.health_status === 'failing') continue;
    // 3. cost gate ($0 refuses paid)
    if (costMode === '$0' && !isFreeProvider(capability, pc.provider_id)) continue;
    viable.push(pc);
  }

  if (!viable.length) return null;
  // 4. the URL gate, re-checked at use time: a stored base_url can point
  // at the server's own network (a DNS change, a row edited outside the
  // API) and the adapter would then post the decrypted secret to it.
  // An unsafe candidate is skipped, not fatal — the next candidate wins.
  let chosen = null;
  let lastUrlError = null;
  for (const pc of viable) {
    if (!pc.base_url) { chosen = pc; break; }
    try {
      await assertSafeProviderUrl(pc.base_url, { resolve: true });
      chosen = pc;
      break;
    } catch (err) {
      lastUrlError = err;
    }
  }
  if (!chosen) {
    // Every candidate was refused by the URL gate. This is reported as
    // "no provider" (the same signal as an empty candidate set) so the
    // callers that list missing capabilities keep working, but the
    // reason is logged instead of vanishing.
    console.warn('[providers] no usable provider for', capability, '—', lastUrlError?.message || 'none available');
    return null;
  }
  return {
    configId: chosen.id,
    capability: chosen.capability,
    providerId: chosen.provider_id,
    label: chosen.label,
    model: chosen.model,
    baseUrl: chosen.base_url,
    extra: chosen.extra || {},
    secret: decrypt(chosen.secret_encrypted),
    health: chosen.health_status || 'unconfigured'
  };
}

// Validate a set of provider configs against a mode's requirements.
export async function checkModeRequirements({ channelId, modeId, costMode = 'standard' }) {
  const mode = getMode(modeId);
  if (!mode) return { ok: false, missing: [], forbidden: [], message: 'unknown mode' };
  const required = Object.entries(mode.capabilities).filter(([, lvl]) => lvl === 'required').map(([cap]) => cap);
  const missing = [];
  for (const cap of required) {
    const resolved = await resolveProvider({ channelId, capability: cap, costMode, modeId });
    if (!resolved) missing.push(cap);
  }
  return { ok: missing.length === 0, missing };
}

export async function recordOutcome({ configId, ok, latencyMs, error }) {
  const row = await one({
    text: `SELECT consecutive_failures FROM provider_health WHERE provider_config_id = $1`,
    values: [configId]
  });
  if (!row && ok) {
    await one({
      text: `INSERT INTO provider_health (provider_config_id, status, latency_ms, last_checked_at, last_error)
             VALUES ($1, 'ok', $2, now(), NULL)
             ON CONFLICT (provider_config_id) DO UPDATE SET status='ok', latency_ms=$2, last_checked_at=now()`,
      values: [configId, latencyMs || null]
    });
    return;
  }
  if (ok) {
    await one({
      text: `UPDATE provider_health SET status='ok', consecutive_failures=0, latency_ms=$2, last_checked_at=now(), last_error=NULL
             WHERE provider_config_id=$1`,
      values: [configId, latencyMs || null]
    });
  } else {
    const fails = (row?.consecutive_failures || 0) + 1;
    const status = fails >= 3 ? 'failing' : fails >= 1 ? 'degraded' : 'unconfigured';
    await one({
      text: `INSERT INTO provider_health (provider_config_id, status, consecutive_failures, last_error, last_checked_at)
             VALUES ($1, $2, $3, $4, now())
             ON CONFLICT (provider_config_id) DO UPDATE SET status=$2, consecutive_failures=$3, last_error=$4, last_checked_at=now()`,
      values: [configId, status, fails, String(error || '').slice(0, 300)]
    });
  }
}
