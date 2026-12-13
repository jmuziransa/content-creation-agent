import { one, many, query, withTransaction } from '../../db/pool.mjs';
import { id as genId } from '../../db/ids.mjs';
import { audit } from '../audit/service.mjs';
import { MODE_MANIFESTS, getMode } from '../modes/manifests.mjs';

// Prompt registry + golden samples (plan §20.6): reproducibility when
// models change. Templates are versioned per (mode, stage); the active
// version is what the pipeline renders. Golden samples pin known-good
// renderings so a prompt edit can be regression-checked before activation.

export const PROMPT_STAGES = ['plan', 'script', 'packaging', 'qa', 'stock_search'];

// Bundled defaults — used to seed the registry and as the fallback when a
// (mode, stage) has no active template yet. Keep in sync with the pipeline.
const DEFAULT_SYSTEM = 'You are a short-form video scriptwriter. Return strict JSON.';
const DEFAULT_USER = JSON.stringify({
  topic: '{{topic}}',
  format: '{{format}}',
  durationSeconds: '{{durationSeconds}}',
  channel: '{{channelName}}',
  niche: '{{niche}}',
  instruction: 'Write a video script. JSON shape: {"title": string, "hook": string, "scenes": [{"idx": number, "kind": "hook|scene|cta", "narration": string (max 2 sentences), "on_screen": string (2-5 words), "duration_seconds": number}], "claims": [{"claim": string, "type": "fact|context|interpretation"}], "cta": string}. Keep narration actable and concrete. No emojis.'
});

export function defaultTemplate(modeId, stage) {
  if (stage === 'script') {
    return { name: `${modeId} script default`, system: DEFAULT_SYSTEM, user: DEFAULT_USER };
  }
  if (stage === 'plan') {
    return { name: `${modeId} plan default`, system: 'You are a video planning assistant. Return strict JSON.', user: '{{topic}} → outline {{scenes}} scenes for a {{format}} video in mode {{mode}}' };
  }
  if (stage === 'packaging') {
    return { name: `${modeId} packaging default`, system: 'You are a YouTube packaging specialist. Return strict JSON.', user: 'Title + description + tags for "{{title}}". JSON: {"title": string, "description": string, "tags": [string], "hashtags": [string]}' };
  }
  if (stage === 'qa') {
    return { name: `${modeId} QA default`, system: 'You are a video QA reviewer. Return strict JSON.', user: 'Check this script for claims needing sources: {{script}}' };
  }
  if (stage === 'stock_search') {
    return { name: `${modeId} stock search default`, system: 'You are a stock-footage researcher.', user: 'Search terms for: {{script}}' };
  }
  return { name: `${modeId} ${stage} default`, system: '', user: '' };
}

// ── Registry ────────────────────────────────────────────────────────────
export function renderPrompt(template, vars = {}) {
  // {{var}} substitution; unresolved vars stay visible for debugging
  return String(template || '').replace(/\{\{(\w+)\}\}/g, (m, key) => (vars[key] !== undefined ? String(vars[key]) : m));
}

export async function getActivePrompt(modeId, stage) {
  const row = await one({
    text: `SELECT * FROM prompt_templates WHERE mode_id=$1 AND stage=$2 AND is_active=TRUE`,
    values: [modeId, stage]
  });
  if (row) {
    // Audit BE-04: the stored system prompt is used when present and falls
    // back to the real default for the (mode, stage) — never the template's
    // human name, which silently replaced the system prompt before.
    const d = defaultTemplate(modeId, stage);
    return { source: 'registry', id: row.id, version: row.version, system: row.system || d.system, user: row.template, row };
  }
  const d = defaultTemplate(modeId, stage);
  return { source: 'default', id: null, version: 0, system: d.system, user: d.user, row: null };
}

export async function listPrompts({ modeId } = {}) {
  const rows = modeId
    ? await many({ text: `SELECT * FROM prompt_templates WHERE mode_id=$1 ORDER BY stage, version DESC`, values: [modeId] })
    : await many({ text: `SELECT * FROM prompt_templates ORDER BY mode_id, stage, version DESC` });
  return rows;
}

export async function savePrompt({ modeId, stage, name, template, system = '', notes = '', activate = true, userId = null, ip }) {
  if (!getMode(modeId)) { const e = new Error('unknown mode'); e.status = 400; throw e; }
  if (!PROMPT_STAGES.includes(stage)) { const e = new Error(`stage must be one of: ${PROMPT_STAGES.join(', ')}`); e.status = 400; throw e; }
  if (!template || String(template).trim().length < 8) { const e = new Error('template must be at least 8 characters'); e.status = 400; throw e; }
  const last = await one({
    text: `SELECT COALESCE(MAX(version), 0)::int AS v FROM prompt_templates WHERE mode_id=$1 AND stage=$2`,
    values: [modeId, stage]
  });
  const id = genId('pmt');
  const version = (last?.v || 0) + 1;
  await query({
    text: `INSERT INTO prompt_templates (id, mode_id, stage, name, template, system, version, is_active, notes, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,FALSE,$8,$9)`,
    values: [id, modeId, stage, name || `${modeId} ${stage} v${version}`, template, String(system || '').slice(0, 2000), version, notes, userId]
  });
  if (activate) await activatePrompt(id, { userId, ip, skipAudit: true });
  await audit({ userId, channelId: null, action: 'prompt.save', targetType: 'prompt', targetId: id, detail: { modeId, stage, version, activate }, ip });
  return { id, version, active: activate };
}

export async function activatePrompt(id, { userId = null, ip, skipAudit = false } = {}) {
  const row = await one({ text: `SELECT * FROM prompt_templates WHERE id=$1`, values: [id] });
  if (!row) { const e = new Error('prompt template not found'); e.status = 404; throw e; }
  // one transaction: deactivate + activate. Two unguarded statements meant a
  // failure (or a concurrent activation hitting the one-active partial
  // unique index) left the stage with ZERO active templates, and
  // getActivePrompt then silently ran the pipeline on the bundled default.
  await withTransaction(async tx => {
    await tx.query({ text: `UPDATE prompt_templates SET is_active=FALSE WHERE mode_id=$1 AND stage=$2`, values: [row.mode_id, row.stage] });
    await tx.query({ text: `UPDATE prompt_templates SET is_active=TRUE, updated_at=now() WHERE id=$1`, values: [id] });
  });
  if (!skipAudit) await audit({ userId, action: 'prompt.activate', targetType: 'prompt', targetId: id, detail: { modeId: row.mode_id, stage: row.stage, version: row.version }, ip });
  return { ok: true };
}

// ── Golden samples ──────────────────────────────────────────────────────
export async function listGoldenSamples({ modeId } = {}) {
  return modeId
    ? many({ text: `SELECT * FROM golden_samples WHERE mode_id=$1 ORDER BY stage, created_at`, values: [modeId] })
    : many({ text: `SELECT * FROM golden_samples ORDER BY mode_id, stage, created_at` });
}

export async function createGoldenSample({ modeId, stage, name, input, expected, notes = '' }, { userId, ip } = {}) {
  if (!getMode(modeId)) { const e = new Error('unknown mode'); e.status = 400; throw e; }
  if (!PROMPT_STAGES.includes(stage)) { const e = new Error(`stage must be one of: ${PROMPT_STAGES.join(', ')}`); e.status = 400; throw e; }
  const id = genId('gs');
  await query({
    text: `INSERT INTO golden_samples (id, mode_id, stage, name, input, expected, notes) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    values: [id, modeId, stage, name || `${modeId} ${stage} sample`, JSON.stringify(input || {}), String(expected || ''), notes]
  });
  await audit({ userId, action: 'prompt.golden.create', targetType: 'golden_sample', targetId: id, detail: { modeId, stage }, ip });
  return id;
}

export async function deleteGoldenSample(id, { userId, ip } = {}) {
  await query({ text: `DELETE FROM golden_samples WHERE id=$1`, values: [id] });
  await audit({ userId, action: 'prompt.golden.delete', targetType: 'golden_sample', targetId: id, detail: {}, ip });
  return { ok: true };
}

// Deterministic golden run: render every sample for the (mode, stage) of a
// prompt through the template and diff against the recorded expectation.
// Pure string check — no model call, so it is reproducible and free.
export async function runGoldenSamples({ modeId, stage }) {
  const prompt = await getActivePrompt(modeId, stage);
  const samples = await many({
    text: `SELECT * FROM golden_samples WHERE mode_id=$1 AND ($2::text IS NULL OR stage=$2)`,
    values: [modeId, stage || null]
  });
  const results = [];
  for (const s of samples) {
    const input = typeof s.input === 'string' ? JSON.parse(s.input) : (s.input || {});
    const rendered = renderPrompt(prompt.user, input);
    const pass = normalize(rendered) === normalize(s.expected);
    results.push({ id: s.id, name: s.name, stage: s.stage, pass, rendered, expected: s.expected });
  }
  return {
    prompt: { source: prompt.source, version: prompt.version },
    total: results.length,
    passed: results.filter(r => r.pass).length,
    failed: results.filter(r => !r.pass).length,
    results
  };
}

function normalize(s) {
  return String(s).replace(/\s+/g, ' ').trim().toLowerCase();
}

// Seed defaults (idempotent): one v1 active template per mode×stage that
// has no template yet. With modeId, only that mode is considered.
export async function seedDefaults({ modeId = null } = {}) {
  let seeded = 0;
  for (const mode of MODE_MANIFESTS) {
    if (modeId && mode.id !== modeId) continue;
    for (const stage of PROMPT_STAGES) {
      const existing = await one({
        text: `SELECT id FROM prompt_templates WHERE mode_id=$1 AND stage=$2 LIMIT 1`,
        values: [mode.id, stage]
      });
      if (existing) continue;
      const d = defaultTemplate(mode.id, stage);
      const id = genId('pmt');
      await query({
        text: `INSERT INTO prompt_templates (id, mode_id, stage, name, template, version, is_active, notes)
               VALUES ($1,$2,$3,$4,$5,1,TRUE,'bundled default')`,
        values: [id, mode.id, stage, d.name, d.user]
      });
      seeded++;
    }
  }
  return seeded;
}
