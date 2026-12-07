import { many, one } from '../../db/pool.mjs';
import { decrypt } from '../../security/crypto.mjs';
import { capabilityAllowed, getMode } from '../modes/manifests.mjs';
import { isFreeProvider } from './catalog.mjs';

// Provider resolution (plan §6.2): channel bindings first, then global
// defaults; filtered by mode manifest (forbidden → empty), enabled,
// health, cost mode ($0 removes paid), priority. No process.env reads
// inside the pipeline — secrets come decrypted from the DB.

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
      const gate = capabilityAllowed(modeId, capability, { stockOnly: pc.provider_id === 'pexels' || pc.provider_id === 'pixabay' || pc.provider_id === 'local_procedural' || pc.provider_id === 'uploaded' });
      if (!gate.allowed) continue;
    }
    // 2. health gate
    if (requireHealthy && pc.health_status === 'failing') continue;
    // 3. cost gate ($0 refuses paid)
    if (costMode === '$0' && !isFreeProvider(capability, pc.provider_id)) continue;
    viable.push(pc);
  }

  if (!viable.length) return null;
  const chosen = viable[0];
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
