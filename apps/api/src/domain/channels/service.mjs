import { one, many, query, withTransaction } from '../../db/pool.mjs';
import { id as genId} from '../../db/ids.mjs';
import { getMode, getHarness, getDefaultHarness, durationBounds, capabilityAllowed } from '../modes/manifests.mjs';
import { PROVIDER_CATALOG } from '../providers/catalog.mjs';
const CAPABILITIES = Object.keys(PROVIDER_CATALOG);
import { engineStatus } from '../../engines/availability.mjs';
import { checkModeRequirements, resolveProvider } from '../providers/registry.mjs';
import { audit } from '../audit/service.mjs';

// Channels service (plan §7 + §5.6): wizard-validated creation in one
// transaction, the mode triple lock, and the validated switch flow.

export function slugify(name) {
  const base = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return base || `ch-${Date.now().toString(36)}`;
}

// Publish windows are "HH:MM" strings, stored verbatim. They were never
// validated, and an unvalidated value is not harmless: the scheduler does
// `setUTCHours(h)`, so "99:00" rolled the publish slot four days forward,
// and the calendar projected its planned events at nonsense times.
const WINDOW_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;

export function isValidPublishWindow(window) {
  return WINDOW_RE.test(String(window).trim());
}

// The windows that survive validation. An empty result means "nothing
// usable was given" — the caller decides on the fallback.
export function validPublishWindows(windows) {
  if (!Array.isArray(windows)) return [];
  return windows.filter(isValidPublishWindow).map(w => String(w).trim());
}

export function publishWindowsOr(windows, fallback) {
  const clean = validPublishWindows(windows);
  return clean.length ? clean : fallback;
}

export async function listChannels({ includeArchived = false } = {}) {
  return many({
    text: `SELECT c.*,
              (SELECT json_agg(f) FROM (SELECT * FROM channel_formats WHERE channel_id = c.id) f) AS formats,
              (SELECT json_agg(t.platform) FROM channel_format_targets t WHERE t.channel_id = c.id AND t.enabled) AS platforms
           FROM channels c
           WHERE ($1 OR c.status != 'archived')
           ORDER BY c.created_at ASC`,
    values: [includeArchived]
  });
}

export async function getChannel(channelId) {
  const channel = await one({
    text: `SELECT * FROM channels WHERE id = $1`,
    values: [channelId]
  });
  if (!channel) return null;
  channel.formats = await many({
    text: `SELECT * FROM channel_formats WHERE channel_id=$1 ORDER BY format DESC`,
    values: [channelId]
  });
  channel.targets = await many({
    text: `SELECT * FROM channel_format_targets WHERE channel_id=$1 ORDER BY format, platform`,
    values: [channelId]
  });
  channel.settings = Object.fromEntries((await many({
    text: `SELECT key, value FROM channel_settings WHERE channel_id=$1`,
    values: [channelId]
  })).map(r => [r.key, r.value]));
  return channel;
}

const MODE_LOCKED_ERR = 422;

export async function validateChannelDraft(input) {
  const errors = [];
  const warnings = [];

  if (!input.name || String(input.name).trim().length < 2) errors.push('name is required (2+ chars)');
  if (input.slug && !/^[a-z0-9-]{2,40}$/.test(input.slug)) errors.push('slug must be 2-40 chars of a-z, 0-9, -');

  const mode = getMode(input.mode_id);
  if (!mode) { errors.push(`unknown mode "${input.mode_id}"`); }
  else {
    const harness = getHarness(input.mode_id, input.harness_id) || getDefaultHarness(input.mode_id);
    if (!harness) { errors.push(`mode ${input.mode_id} has no harnesses`); }
    else {
      const engine = engineStatus(input.engine_id || harness.engine);
      if (!engine.available) errors.push(`engine "${engine.label}" is not installed on this machine`);
    }
  }

  for (const fmt of input.formats || []) {
    const { format, max_duration_seconds, aspect_ratio } = fmt;
    if (!['short', 'long'].includes(format)) { errors.push(`invalid format "${format}"`); continue; }
    if (mode) {
      if (!mode.formats.includes(format)) errors.push(`mode ${mode.id} does not support format ${format}`);
      const bounds = durationBounds(mode.id, format);
      if (bounds && (max_duration_seconds < bounds.min || max_duration_seconds > bounds.max)) {
        errors.push(`${format} duration ${max_duration_seconds}s outside mode bounds ${bounds.min}-${bounds.max}s`);
      }
      if (!mode.aspectRatios.includes(aspect_ratio)) errors.push(`aspect ${aspect_ratio} not supported by mode ${mode.id}`);
    }
    for (const platform of fmt.targets || []) {
      const rule = PLATFORM_RULES[platform];
      if (!rule) { errors.push(`unknown platform "${platform}"`); continue; }
      // platform aspect mismatches are still hard errors (the render would be
      // unusable), but max-duration is only a WARNING now: the publish step
      // can cap/re-post, so it must not block channel creation (user call —
      // X's 140s limit kept rejecting 900s long-form channels).
      if (rule.aspect && !rule.aspect.includes(aspect_ratio)) errors.push(`${platform} needs ${rule.aspect.join('/')} but ${format} is ${aspect_ratio}`);
      if (rule.maxDuration && max_duration_seconds > rule.maxDuration) {
        warnings.push(`${platform} accepts up to ${rule.maxDuration}s — longer videos get trimmed or split at publish time`);
      }
    }
    // publish windows drive the publish slot; an unusable value silently
    // moved the slot days away (setUTCHours rolls over)
    if (fmt.publish_windows !== undefined) {
      if (!Array.isArray(fmt.publish_windows)) errors.push(`${format} publish_windows must be an array of "HH:MM" strings`);
      else for (const w of fmt.publish_windows) {
        if (!isValidPublishWindow(w)) errors.push(`${format} publish window "${w}" is not a valid "HH:MM" time`);
      }
    }
  }
  if (!(input.formats || []).length) errors.push('at least one format (short or long) is required');

  // provider bindings from the wizard: { capability: providerConfigId }
  for (const [cap, providerConfigId] of Object.entries(input.provider_bindings || {})) {
    if (!providerConfigId) continue;
    if (!CAPABILITIES.includes(cap)) { errors.push(`unknown capability "${cap}" in provider_bindings`); continue; }
    if (mode && mode.capabilities[cap] === 'forbidden') { errors.push(`mode ${mode.id} forbids capability ${cap}`); continue; }
    const pc = await one({
      text: `SELECT * FROM provider_configs WHERE id=$1 AND capability=$2 AND (scope='global' OR channel_id IS NULL)`,
      values: [providerConfigId, cap]
    });
    if (!pc) errors.push(`provider config "${providerConfigId}" not found for capability ${cap}`);
    else {
      const gate = capabilityAllowed(mode?.id || input.mode_id, cap, { stockOnly: ['pexels', 'pixabay', 'openverse', 'local_procedural', 'uploaded'].includes(pc.provider_id) });
      if (!gate.allowed) errors.push(gate.reason);
    }
  }

  return { errors, warnings };
}

export const PLATFORM_RULES = {
  youtube: { label: 'YouTube', aspect: null, maxDuration: null, live: true },
  tiktok: { label: 'TikTok', aspect: ['9:16'], maxDuration: 600, live: false, note: 'Content Posting API app audit required' },
  x: { label: 'X (Twitter)', aspect: ['16:9', '9:16'], maxDuration: 140, live: false, note: 'API v2 media upload; paid tier for volume' },
  instagram: { label: 'Instagram Reels', aspect: ['9:16'], maxDuration: 90, live: false, note: 'Requires a public media URL + Business account' }
};

export async function createChannel(input, { userId, ip } = {}) {
  const validation = await validateChannelDraft(input);
  if (validation.errors.length) {
    const err = new Error(validation.errors.join('; '));
    err.status = 400;
    err.detail = validation.errors;
    throw err;
  }

  // __new__ has no bindings; check against global-only resolution
  const globalsOk = await checkGlobalRequirements(input);
  if (!globalsOk.ok) {
    const err = new Error(`missing required providers: ${globalsOk.missing.join(', ')}`);
    err.status = 409;
    err.code = 'MODE_REQUIREMENTS_MISSING';
    err.detail = { missing: globalsOk.missing };
    throw err;
  }

  const channelId = genId('ch');
  const harness = getHarness(input.mode_id, input.harness_id) || getDefaultHarness(input.mode_id);
  const engineId = input.engine_id || harness.engine;

  await withTransaction(async tx => {
    await tx.query({
      text: `INSERT INTO channels (id, name, slug, niche_id, niche_custom, description, language, timezone,
              mode_id, harness_id, engine_id, mode_locked, status, cost_mode, brand, gates,
              monthly_budget_cap, per_video_cap, dry_run, created_by)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,TRUE,'active',$12,$13,$14,$15,$16,$17,$18)`,
      values: [
        channelId, input.name, input.slug || slugify(input.name),
        input.niche_id || null, input.niche_custom || null,
        input.description || '', input.language || 'en', input.timezone || 'UTC',
        input.mode_id, harness.id, engineId,
        input.cost_mode || 'standard',
        JSON.stringify(input.brand || {}), JSON.stringify(input.gates || {}),
        input.monthly_budget_cap ?? null, input.per_video_cap ?? null,
        Boolean(input.dry_run), userId || null
      ]
    });

    for (const fmt of input.formats || []) {
      await tx.query({
        text: `INSERT INTO channel_formats (id, channel_id, format, max_duration_seconds, aspect_ratio, caption_style, videos_per_week, publish_windows, shorts_hook, enabled)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,TRUE)`,
        values: [genId('cf'), channelId, fmt.format, fmt.max_duration_seconds || (fmt.format === 'short' ? 60 : 600),
          fmt.aspect_ratio || (fmt.format === 'short' ? '9:16' : '16:9'),
          'auto', fmt.videos_per_week || 3,
          JSON.stringify(publishWindowsOr(fmt.publish_windows, fmt.format === 'short' ? ['09:00', '18:00'] : ['10:00'])),
          Boolean(fmt.shorts_hook)]
      });
      for (const platform of fmt.targets || []) {
        await tx.query({
          text: `INSERT INTO channel_format_targets (channel_id, format, platform, enabled) VALUES ($1,$2,$3,TRUE)`,
          values: [channelId, fmt.format, platform]
        });
      }
    }

    // wizard provider bindings (capability → provider_config_id)
    for (const [cap, providerConfigId] of Object.entries(input.provider_bindings || {})) {
      if (!providerConfigId) continue;
      await tx.query({
        text: `INSERT INTO channel_provider_bindings (channel_id, capability, provider_config_id, priority, required)
               VALUES ($1,$2,$3,10,$4) ON CONFLICT (channel_id, capability, provider_config_id) DO NOTHING`,
        values: [channelId, cap, providerConfigId, true]
      });
    }

    for (const [key, value] of Object.entries(input.settings || {})) {
      await tx.query({
        text: `INSERT INTO channel_settings (channel_id, key, value) VALUES ($1,$2,$3)`,
        values: [channelId, key, String(value)]
      });
    }

    // archive revision 1
    await tx.query({
      text: `INSERT INTO channel_mode_revisions (id, channel_id, mode_id, harness_id, engine_id, config_snapshot, reason, created_by)
             VALUES ($1,$2,$3,$4,$5,$6,'channel created',$7)`,
      values: [genId('rev'), channelId, input.mode_id, harness.id, engineId,
        JSON.stringify({ formats: input.formats, cost_mode: input.cost_mode || 'standard' }), userId || null]
    });
  });

  await audit({ userId, channelId, action: 'channel.create', targetType: 'channel', targetId: channelId, detail: { name: input.name, mode: input.mode_id }, ip });
  return getChannel(channelId);
}

async function checkGlobalRequirements(input) {
  const mode = getMode(input.mode_id);
  const missing = [];
  for (const [cap, level] of Object.entries(mode.capabilities)) {
    if (level !== 'required') continue;
    const p = await resolveProvider({ channelId: null, capability: cap, costMode: input.cost_mode || 'standard', modeId: input.mode_id });
    if (!p) missing.push(cap);
  }
  return { ok: missing.length === 0, missing };
}

// ── Mode switch (plan §5.6): pause → validate → archive → update → resume ─
export async function switchChannelMode(channelId, { mode_id, harness_id, engine_id, confirm = false, reason = '' }, { userId, ip } = {}) {
  const channel = await one({ text: `SELECT * FROM channels WHERE id=$1`, values: [channelId] });
  if (!channel) { const e = new Error('channel not found'); e.status = 404; throw e; }
  if (!confirm) { const e = new Error('mode switch requires confirm: true'); e.status = 400; throw e; }

  const mode = getMode(mode_id);
  if (!mode) { const e = new Error(`unknown mode "${mode_id}"`); e.status = 400; throw e; }
  const harness = getHarness(mode_id, harness_id) || getDefaultHarness(mode_id);
  if (!harness) { const e = new Error(`harness "${harness_id}" does not belong to mode ${mode_id}`); e.status = 400; throw e; }
  const engine = engineStatus(engine_id || harness.engine);
  if (!engine.available) { const e = new Error(`engine "${engine.label}" is not installed`); e.status = 400; throw e; }

  // Requirements must resolve (against this channel's bindings + globals)
  const req = await checkModeRequirements({ channelId, modeId: mode_id, costMode: channel.cost_mode });
  if (!req.ok) {
    const e = new Error(`missing required providers: ${req.missing.join(', ')}`);
    e.status = 409; e.code = 'MODE_REQUIREMENTS_MISSING'; e.detail = { missing: req.missing };
    throw e;
  }

  // Existing formats must be supported by the new mode
  const formats = await many({ text: `SELECT * FROM channel_formats WHERE channel_id=$1`, values: [channelId] });
  for (const f of formats) {
    if (!mode.formats.includes(f.format)) {
      const e = new Error(`channel has format "${f.format}" which mode ${mode_id} does not support; disable that format first`);
      e.status = 409; e.code = 'MODE_FORMAT_UNSUPPORTED';
      throw e;
    }
  }

  // Forbidden capability check for existing bindings
  const bindings = await many({
    text: `SELECT b.*, pc.capability AS pc_capability, pc.provider_id FROM channel_provider_bindings b
           JOIN provider_configs pc ON pc.id = b.provider_config_id WHERE b.channel_id=$1`,
    values: [channelId]
  });
  for (const b of bindings) {
    const gate = capabilityAllowed(mode_id, b.pc_capability, { stockOnly: ['pexels', 'pixabay', 'local_procedural', 'uploaded'].includes(b.provider_id) });
    if (!gate.allowed) {
      const e = new Error(`provider binding for "${b.pc_capability}" is forbidden in mode ${mode_id}: ${gate.reason}`);
      e.status = MODE_LOCKED_ERR; e.code = 'MODE_PROVIDER_FORBIDDEN';
      throw e;
    }
  }

  await withTransaction(async tx => {
    if (channel.status === 'active') {
      await tx.query({ text: `UPDATE channels SET status='paused' WHERE id=$1`, values: [channelId] });
    }
    // archive current triple
    await tx.query({
      text: `INSERT INTO channel_mode_revisions (id, channel_id, mode_id, harness_id, engine_id, config_snapshot, reason, created_by)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      values: [genId('rev'), channelId, channel.mode_id, channel.harness_id, channel.engine_id,
        JSON.stringify({ previous: true }), reason || 'mode switch', userId || null]
    });
    await tx.query({
      text: `UPDATE channels SET mode_id=$1, harness_id=$2, engine_id=$3, mode_revision = mode_revision + 1,
             updated_at = now() ${channel.status === 'active' ? ", status='active'" : ''} WHERE id=$4`,
      values: [mode_id, harness.id, engine_id || harness.engine, channelId]
    });
    // cancel queued jobs that have not started
    await tx.query({
      text: `UPDATE jobs SET status='cancelled' WHERE channel_id=$1 AND status='queued'`,
      values: [channelId]
    });
  });

  await audit({ userId, channelId, action: 'mode.switch', targetType: 'channel', targetId: channelId, detail: { from: `${channel.mode_id}/${channel.harness_id}`, to: `${mode_id}/${harness.id}`, reason }, ip });
  return getChannel(channelId);
}

export async function updateChannel(channelId, patch, { userId, ip } = {}) {
  const allowed = ['name', 'description', 'language', 'timezone', 'status', 'cost_mode', 'brand', 'gates', 'monthly_budget_cap', 'per_video_cap', 'dry_run', 'settings',
    // migration 015: the AI-operator strategy card persists on the channel
    'strategy', 'audience', 'success_metric',
    // the channel settings page edits the niche as free text
    'niche_custom'];

  // ── validation: settings honesty (11 Dec 2026 round) ──────────────────
  // These fields were always writable through the API, but nothing checked
  // them and no screen exposed them — a typo'd timezone ("Europe/Berln")
  // would have been stored, silently ignored by the scheduler's old
  // `_timezone` parameter, and undiscoverable from the UI.
  if (patch.settings !== undefined && patch.settings !== null) {
    if (typeof patch.settings !== 'object' || Array.isArray(patch.settings)) {
      const e = new Error('settings must be an object'); e.status = 400; throw e;
    }
    const known = ['stickman_variant'];
    for (const [k, v] of Object.entries(patch.settings)) {
      if (!known.includes(k)) { const e = new Error(`unknown channel setting "${k}"`); e.status = 400; throw e; }
      if (k === 'stickman_variant' && !['2d', '3d'].includes(v)) {
        const e = new Error('stickman_variant must be "2d" or "3d"'); e.status = 400; throw e;
      }
    }
  }
  if (patch.timezone !== undefined) {
    const tz = String(patch.timezone);
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: tz });
    } catch {
      const e = new Error(`timezone "${tz}" is not a valid IANA zone (e.g. Europe/Berlin, America/New_York)`);
      e.status = 400;
      throw e;
    }
  }
  if (patch.language !== undefined && !/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/i.test(String(patch.language))) {
    const e = new Error('language must be a BCP-47 style code like "en" or "pt-BR"');
    e.status = 400;
    throw e;
  }
  if (patch.status !== undefined && !['active', 'paused', 'draft', 'archived'].includes(patch.status)) {
    const e = new Error('status must be active, paused, draft or archived');
    e.status = 400;
    throw e;
  }
  if (patch.cost_mode !== undefined && !['standard', '$0'].includes(patch.cost_mode)) {
    const e = new Error('cost_mode must be "standard" or "$0"');
    e.status = 400;
    throw e;
  }
  for (const cap of ['monthly_budget_cap', 'per_video_cap']) {
    if (patch[cap] === undefined || patch[cap] === null || patch[cap] === '') continue;
    const n = Number(patch[cap]);
    if (!Number.isFinite(n) || n < 0) {
      const e = new Error(`${cap} must be zero or a positive number (USD)`);
      e.status = 400;
      throw e;
    }
  }
  if (patch.gates !== undefined) {
    const known = ['approvalRequired', 'factReview', 'mediaRights', 'aiDisclosure'];
    for (const [k, v] of Object.entries(patch.gates || {})) {
      if (!known.includes(k)) { const e = new Error(`unknown gate "${k}"`); e.status = 400; throw e; }
      if (k !== 'aiDisclosure' && typeof v !== 'boolean') { const e = new Error(`gate "${k}" must be true or false`); e.status = 400; throw e; }
    }
  }
  // Strategy (migration 015): free-form operator plan, but still an object —
  // a string here would reach every `channel.strategy.x` read as undefined.
  if (patch.strategy !== undefined && patch.strategy !== null) {
    if (typeof patch.strategy !== 'object' || Array.isArray(patch.strategy)) {
      const e = new Error('strategy must be an object'); e.status = 400; throw e;
    }
    const keys = Object.keys(patch.strategy);
    if (keys.length > 24) { const e = new Error('strategy has too many keys'); e.status = 400; throw e; }
    if (patch.strategy.pillars !== undefined && !Array.isArray(patch.strategy.pillars)) {
      const e = new Error('strategy.pillars must be an array'); e.status = 400; throw e;
    }
  }
  if (patch.audience !== undefined && String(patch.audience).length > 2000) {
    const e = new Error('audience is too long'); e.status = 400; throw e;
  }
  if (patch.brand !== undefined && patch.brand !== null) {
    if (typeof patch.brand !== 'object' || Array.isArray(patch.brand)) {
      const e = new Error('brand must be an object'); e.status = 400; throw e;
    }
    for (const k of Object.keys(patch.brand)) {
      if (!['voice', 'cta', 'bannedTopics', 'vibe', 'tone', 'pillars'].includes(k)) {
        const e = new Error(`unknown brand key "${k}" (allowed: voice, cta, bannedTopics, vibe, tone, pillars)`); e.status = 400; throw e;
      }
      // the wizard and settings page both write tone/pillars; pillars must
      // stay a list of short strings, not a nested object
      if (k === 'pillars' && !Array.isArray(patch.brand.pillars)) {
        const e = new Error('brand.pillars must be an array'); e.status = 400; throw e;
      }
      if (k === 'pillars' && patch.brand.pillars.some(p => typeof p !== 'string' || p.length > 60)) {
        const e = new Error('brand.pillars must be short strings'); e.status = 400; throw e;
      }
      if (k === 'tone' && typeof patch.brand.tone !== 'string') {
        const e = new Error('brand.tone must be text'); e.status = 400; throw e;
      }
    }
  }

  const sets = [];
  const values = [];
  let n = 0;
  // `settings` is NOT a channels column — it lives in the channel_settings
  // KV table and is upserted below, so it must not enter the column UPDATE.
  for (const key of allowed) {
    if (key === 'settings' || patch[key] === undefined) continue;
    n++;
    sets.push(`${key} = $${n}`);
    values.push(typeof patch[key] === 'object' ? JSON.stringify(patch[key]) : patch[key]);
  }
  if (!sets.length && !Array.isArray(patch.formats) && !(patch.settings && typeof patch.settings === 'object')) {
    return getChannel(channelId);
  }
  if (sets.length) {
    n++;
    values.push(channelId);
    await query({ text: `UPDATE channels SET ${sets.join(', ')}, updated_at=now() WHERE id=$${n}`, values });
  }

  // channel_settings KV upsert (stickman_variant and friends): the wizard
  // writes these on create; PATCH now keeps them editable from the Mode &
  // Engine panel instead of freezing the wizard's choice forever.
  if (patch.settings && typeof patch.settings === 'object') {
    for (const [key, value] of Object.entries(patch.settings)) {
      await query({
        text: `INSERT INTO channel_settings (channel_id, key, value) VALUES ($1,$2,$3)
               ON CONFLICT (channel_id, key) DO UPDATE SET value=$3, updated_at=now()`,
        values: [channelId, key, String(value)]
      });
    }
  }

  // formats patch (channel settings): upsert format rows + targets
  if (Array.isArray(patch.formats)) {
    const channel = await one({ text: `SELECT * FROM channels WHERE id=$1`, values: [channelId] });
    const mode = getMode(channel?.mode_id);
    for (const fmt of patch.formats) {
      if (!['short', 'long'].includes(fmt.format)) continue;
      if (fmt.enabled === false) {
        await query({ text: `UPDATE channel_formats SET enabled=FALSE WHERE channel_id=$1 AND format=$2`, values: [channelId, fmt.format] });
        continue;
      }
      // mode support check on add
      if (mode && !mode.formats.includes(fmt.format)) continue;
      const bounds = mode ? durationBounds(mode.id, fmt.format) : null;
      const dur = Math.min(Math.max(fmt.max_duration_seconds || (fmt.format === 'short' ? 60 : 900), bounds?.min || 1), bounds?.max || 3600);
      const aspect = fmt.aspect_ratio || (fmt.format === 'short' ? '9:16' : '16:9');
      await query({
        text: `INSERT INTO channel_formats (id, channel_id, format, max_duration_seconds, aspect_ratio, caption_style, videos_per_week, publish_windows, shorts_hook, enabled)
               VALUES ($1,$2,$3,$4,$5,'auto',$6,$7,$8,TRUE)
               ON CONFLICT (channel_id, format) DO UPDATE SET
                 max_duration_seconds = EXCLUDED.max_duration_seconds,
                 aspect_ratio = EXCLUDED.aspect_ratio,
                 videos_per_week = EXCLUDED.videos_per_week,
                 publish_windows = EXCLUDED.publish_windows,
                 shorts_hook = EXCLUDED.shorts_hook,
                 enabled = TRUE`,
        values: [genId('cf'), channelId, fmt.format, dur, aspect,
          fmt.videos_per_week ?? 3,
          JSON.stringify(publishWindowsOr(fmt.publish_windows, fmt.format === 'short' ? ['09:00', '18:00'] : ['10:00'])),
          Boolean(fmt.shorts_hook)]
      });
      if (Array.isArray(fmt.targets)) {
        await query({ text: `DELETE FROM channel_format_targets WHERE channel_id=$1 AND format=$2`, values: [channelId, fmt.format] });
        for (const platform of fmt.targets) {
          await query({ text: `INSERT INTO channel_format_targets (channel_id, format, platform, enabled) VALUES ($1,$2,$3,TRUE)`, values: [channelId, fmt.format, platform] });
        }
      }
    }
  }

  await audit({ userId, channelId, action: 'channel.update', targetType: 'channel', targetId: channelId, detail: patch, ip });
  return getChannel(channelId);
}

export async function channelCapabilities(channelId) {
  const channel = await one({ text: `SELECT * FROM channels WHERE id=$1`, values: [channelId] });
  if (!channel) return null;
  const mode = getMode(channel.mode_id);
  const resolved = {};
  for (const cap of ['text', 'tts', 'image', 'video', 'music']) {
    const provider = await resolveProvider({ channelId, capability: cap, costMode: channel.cost_mode, modeId: channel.mode_id });
    resolved[cap] = {
      level: mode?.capabilities[cap] || 'optional',
      provider: provider ? { id: provider.providerId, label: provider.label, health: provider.health } : null
    };
  }
  return { mode: { id: mode?.id, label: mode?.label, capabilities: mode?.capabilities }, providers: resolved, locked: channel.mode_locked };
}
