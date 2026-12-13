import fs from 'node:fs';
import path from 'node:path';
import { one, query, withTransaction } from '../db/pool.mjs';
import { id as genId } from '../db/ids.mjs';
import { config } from '../config.mjs';
import { createTextAdapter } from '../domain/providers/adapters/text.mjs';
import { createTtsAdapter } from '../domain/providers/adapters/tts.mjs';
import { createImageAdapter } from '../domain/providers/adapters/image.mjs';
import { createMusicAdapter } from '../domain/providers/adapters/music.mjs';
import { getMode } from '../domain/modes/manifests.mjs';
import { resolutionFor, ensureDir, hasAudioStream, probeDuration} from '../media/ffmpeg.mjs';
import { writeKineticAss, writeSrt, captionsWithinSafeArea } from '../media/captions.mjs';
import { toRel } from '../media/storage.mjs';

// Shared stage implementations (plan §5.5). A stage is async (ctx) => ctx.
// ctx carries the whole run: channel, format, providers, scenes, paths,
// production row, cost entries. Checkpoints (persisted) mark stage completion.

export function makeCtx({ job, channel, formatRow, providers, logger }) {
  const runDir = path.join(config.dataDir, 'runs', job.id);
  ensureDir(runDir);
  return {
    job, channel, formatRow, providers, logger,
    dirs: { run: runDir, media: config.dataDir },
    topic: job.topic || channel.name,
    brief: job.brief || null,
    script: null,
    packaging: null,
    scenes: [],
    narrationEvents: [],
    segments: [],
    narrationPath: null,
    bgmPath: null,
    assPath: null,
    srtPath: null,
    videoPath: null,
    thumbnailPath: null,
    production: null,
    // A crash after stageScenePlan but before its checkpoint left this null
    // on resume, and the resumed run inserted a second production for the
    // same job. The job row is the durable record — read it from there.
    productionId: job.production_id || null,
    noNarration: false,
    cost: [],
    warnings: []
  };
}

// ── budget guard (the wizard's "hard caps are enforced per call") ────────
// monthly_budget_cap and per_video_cap are checked BEFORE every paid
// provider call, not after: a cap that only shows up in the journal is a
// receipt, not a limit.
export async function assertWithinBudget(ctx, { capability, estimatedCost = 0 }) {
  const caps = {
    perVideo: Number(ctx.channel.per_video_cap ?? 0) || null,
    monthly: Number(ctx.channel.monthly_budget_cap ?? 0) || null
  };
  if (!caps.perVideo && !caps.monthly) return;
  const committed = ctx.cost.reduce((a, c) => a + Number(c.amount || 0), 0);

  if (caps.perVideo && committed + estimatedCost > caps.perVideo) {
    const e = new Error(`per-video budget cap exceeded: committed $${committed.toFixed(2)} + estimated $${Number(estimatedCost).toFixed(2)} > cap $${caps.perVideo.toFixed(2)} (${capability})`);
    e.status = 402;
    throw e;
  }
  if (caps.monthly) {
    const spent = await one({
      text: `SELECT COALESCE(SUM(amount),0) AS total FROM cost_journal WHERE channel_id=$1 AND created_at >= date_trunc('month', now())`,
      values: [ctx.channel.id]
    });
    const month = Number(spent?.total || 0);
    if (month + committed + estimatedCost > caps.monthly) {
      const e = new Error(`monthly budget cap exceeded: $${(month + committed).toFixed(2)} spent this month + estimated $${Number(estimatedCost).toFixed(2)} > cap $${caps.monthly.toFixed(2)} (${capability})`);
      e.status = 402;
      throw e;
    }
  }
}

// ── plan ────────────────────────────────────────────────────────────────
export async function stagePlan(ctx) {
  const fmt = ctx.formatRow;
  const mode = ctx.channel.mode_id;
  ctx.plan = {
    topic: ctx.topic,
    format: fmt.format,
    aspectRatio: fmt.aspect_ratio,
    maxDurationSeconds: fmt.max_duration_seconds,
    captionStyle: fmt.caption_style,
    mode
  };
  return ctx;
}

// ── script (via text provider) ─────────────────────────────────────────
export async function stageScript(ctx) {
  const p = ctx.providers.text;
  if (!p) throw new Error('No text provider resolved: configure a text provider for this channel (or the free Local Script Templates provider).');
  const adapter = createTextAdapter({
    providerId: p.providerId, secret: p.secret, model: p.model, baseUrl: p.baseUrl, extra: p.extra
  });
  // Prompt registry (plan §20.6): the active (mode, stage) template drives
  // generation; falls back to the bundled default when nothing is
  // registered. A registry READ FAILURE is not "use the default" — that
  // silently swapped an explicitly configured prompt for the generic one,
  // so read errors propagate (the retry loop rides out transient faults).
  const { getActivePrompt, renderPrompt } = await import('../domain/prompts/service.mjs');
  const prompt = await getActivePrompt(ctx.channel.mode_id, 'script') || {
    system: 'You are a short-form video scriptwriter. Return strict JSON.',
    user: defaultScriptPrompt()
  };
  // brand and language reach the writer here: the channel's language and
  // banned-topics list used to be recorded in the database and read by
  // nothing, so a German channel got an English script and a banned topic
  // could sail straight through.
  const bannedTopics = String(ctx.channel.brand?.bannedTopics || '')
    .split(',').map(s => s.trim()).filter(Boolean);
  const vars = {
    topic: ctx.topic,
    brief: ctx.brief || '',
    format: ctx.formatRow.format,
    durationSeconds: ctx.formatRow.max_duration_seconds,
    channelName: ctx.channel.name,
    niche: ctx.channel.niche_custom || ctx.channel.niche_id || null,
    mode: ctx.channel.mode_id,
    language: ctx.channel.language || 'en',
    cta: ctx.channel.brand?.cta || null,
    bannedTopics: bannedTopics.join(', ')
  };
  const system = prompt.system || 'You are a short-form video scriptwriter. Return strict JSON.';
  let user = renderPrompt(prompt.user, vars);
  if (ctx.brief) {
    // merge the brief JSON-safely: appending a sentence would break the
    // strict-JSON template the template provider parses.
    try {
      const asObj = JSON.parse(user);
      asObj.brief = ctx.brief;
      user = JSON.stringify(asObj);
    } catch {
      user = `${user}\n\nA description/brief was provided — treat it as the source material: cover what it asks for and improve on it where you can. Brief: ${ctx.brief}`;
    }
  }
  // a banned topic named in the request itself is refused before any money
  // is spent, not just detected after the render
  assertNoBannedTopic(ctx.topic, bannedTopics);
  const estimated = estimateTextCost(p.providerId, { in: 2000, out: 1200 });
  await assertWithinBudget(ctx, { capability: 'text', estimatedCost: estimated });
  const res = await adapter.complete({ messages: [{ role: 'system', content: system }, { role: 'user', content: user }] });
  ctx.script = parseScript(res.text);
  ctx.promptVersion = prompt.source === 'registry' ? prompt.version : 0;
  // the rendered script is validated against the same list: a prompt is
  // advice, the QA gate is the enforcement (see stageQA)
  ctx.script.banned_topics = bannedTopics;
  if (p.configId) recordCost(ctx, { capability: 'text', configId: p.configId, providerId: p.providerId, units: (res.usage?.out || 0) + (res.usage?.in || 0), amount: estimateTextCost(p.providerId, res.usage), note: 'script generation' });
  return ctx;
}

function assertNoBannedTopic(text, bannedTopics) {
  const hay = String(text || '').toLowerCase();
  for (const t of bannedTopics) {
    const needle = String(t).toLowerCase().trim();
    if (needle && hay.includes(needle)) {
      const e = new Error(`topic is on this channel's banned-topics list: "${t}"`);
      e.status = 422;
      throw e;
    }
  }
}

function defaultScriptPrompt() {
  return JSON.stringify({
    topic: '{{topic}}',
    brief: '{{brief}}',
    format: '{{format}}',
    durationSeconds: '{{durationSeconds}}',
    channel: '{{channelName}}',
    niche: '{{niche}}',
    instruction: 'Write a video script. If a brief/description is provided, cover it faithfully and improve on it; if only the topic is given, invent a strong angle and description. JSON shape: {"title": string, "hook": string, "scenes": [{"idx": number, "kind": "hook|scene|cta", "narration": string (max 2 sentences), "on_screen": string (2-5 words), "duration_seconds": number}], "claims": [{"claim": string, "type": "fact|context|interpretation"}], "cta": string}. Keep narration actable and concrete. No emojis.'
  });
}

export function parseScript(raw) {
  let data = null;
  try { data = JSON.parse(raw); } catch {
    const m = String(raw).match(/\{[\s\S]*\}/);
    if (m) { try { data = JSON.parse(m[0]); } catch { data = null; } }
  }
  if (!data || !Array.isArray(data.scenes) || data.scenes.length === 0) {
    throw new Error('script provider returned unusable output (expected JSON with scenes)');
  }
  // only `scenes` used to be validated: `"claims": {}` reached stageQA's
  // .map after the render and crashed it, and `"claims": [null]` threw on
  // `c.claim`. Normalize here, where the fix is free.
  if (!Array.isArray(data.claims)) data.claims = [];
  data.claims = data.claims
    .filter(c => c && typeof c === 'object' && !Array.isArray(c) && String(c.claim || '').trim())
    .map(c => ({ claim: String(c.claim).slice(0, 300), type: ['fact', 'context', 'interpretation'].includes(c.type) ? c.type : 'interpretation', source: c.source ? String(c.source).slice(0, 300) : null }));
  data.scenes = data.scenes.map((s, i) => ({
    idx: typeof s.idx === 'number' ? s.idx : i,
    kind: s.kind || 'scene',
    narration: String(s.narration || '').slice(0, 400),
    on_screen: String(s.on_screen || '').slice(0, 40),
    duration_seconds: Number(s.duration_seconds) || 4
  }));
  return data;
}

function estimateTextCost(providerId, usage) {
  // rough planning estimates for journal transparency; free providers are 0
  const per1k = { openai: 0.002, gemini: 0, openrouter: 0.003, deepseek: 0.001, moonshot: 0.002, glm: 0.001 };
  const tok = ((usage?.in || 0) + (usage?.out || 0)) / 1000;
  return Number(((per1k[providerId] || 0) * tok).toFixed(4));
}

// ── packaging (title/description/tags) ─────────────────────────────────
export async function stagePackaging(ctx) {
  const s = ctx.script;
  // the channel's default CTA is the configured voice of the brand; the
  // script's own CTA only fills in when the channel did not set one
  const cta = ctx.channel.brand?.cta || s.cta || '';
  ctx.packaging = {
    title: s.title || ctx.topic,
    description: `${s.hook || ''} ${cta}`.trim(),
    tags: deriveTags(ctx.topic),
    hashtags: deriveTags(ctx.topic).slice(0, 3).map(t => `#${t.replace(/\s+/g, '')}`),
    thumbnailConcept: s.scenes[0]?.on_screen || ctx.topic
  };
  return ctx;
}

function deriveTags(topic) {
  const words = String(topic).toLowerCase().replace(/[^a-z0-9\s]/g, '').split(/\s+/).filter(w => w.length > 3);
  return [...new Set([topic, ...words])].slice(0, 10);
}

// ── voice (TTS per scene) ──────────────────────────────────────────────
export async function stageVoice(ctx) {
  const p = ctx.providers.tts;
  // The mode manifest decides whether narration is a requirement. screen_demo
  // declares tts 'optional', but this stage used to demand a provider
  // regardless — a valid screen-demo channel without TTS passed channel
  // creation (the gate reads 'required') and then failed every generation.
  if (!p) {
    const required = getMode(ctx.channel.mode_id)?.capabilities?.tts === 'required';
    if (required) throw new Error('No TTS provider resolved: configure narration (the free Edge-TTS provider works out of the box).');
    ctx.logger?.warn?.('[voice] no TTS provider and the mode marks narration optional — continuing without narration');
    ctx.noNarration = true;
    ctx.totalDuration = ctx.script.scenes.reduce((a, s) => a + (Number(s.duration_seconds) || 4), 0);
    return ctx;
  }
  const adapter = createTtsAdapter({ providerId: p.providerId, secret: p.secret, model: p.model, baseUrl: p.baseUrl, extra: p.extra });
  const audioDir = path.join(ctx.dirs.run, 'audio');
  ensureDir(audioDir);
  const events = [];
  let cursor = 0.0;
  for (let i = 0; i < ctx.script.scenes.length; i++) {
    const scene = ctx.script.scenes[i];
    const out = path.join(audioDir, `scene_${String(i).padStart(3, '0')}.mp3`);
    const sub = path.join(audioDir, `scene_${String(i).padStart(3, '0')}.srt`);
    await assertWithinBudget(ctx, { capability: 'tts', estimatedCost: estimateTtsCost(p.providerId, Number(scene.duration_seconds) || 4) });
    const res = await adapter.synthesize({ text: scene.narration, outPath: out, subtitlesPath: sub });
    scene.audio_path = out;
    scene.duration_seconds = Math.max(0.8, res.durationSeconds || scene.duration_seconds);
    scene.start = cursor;
    scene.end = cursor + scene.duration_seconds;
    cursor = scene.end;
    // every successful call is journalled as it happens: a stage that
    // journalled only at the end under-counted exactly the requests the
    // provider already charged for when a later scene failed
    if (p.configId) recordCost(ctx, { capability: 'tts', configId: p.configId, providerId: p.providerId, units: scene.duration_seconds, amount: estimateTtsCost(p.providerId, scene.duration_seconds), note: 'narration' });
    if (res.words?.length) {
      // edge-tts cues are sentence-level → words are interpolated inside
      // each cue's real span (kit-style silence anchoring; see
      // harnesses/stickman/clock.mjs wordsFromCues)
      const { wordsFromCues } = await import('../../../../harnesses/stickman/clock.mjs');
      const wordEvents = wordsFromCues(res.words);
      for (const w of wordEvents) {
        events.push({ start: scene.start + w.start, end: scene.start + w.end, word: w.word });
      }
      scene.words = wordEvents;
    }
  }
  ctx.narrationEvents = events;
  ctx.totalDuration = cursor;

  // Full narration concat
  ctx.narrationPath = path.join(ctx.dirs.run, 'narration.mp3');
  await concatAudio(ctx.script.scenes.map(s => s.audio_path), ctx.narrationPath);

  // optional music bed
  const music = ctx.providers.music;
  if (music) {
    try {
      const madapter = createMusicAdapter({ providerId: music.providerId, extra: music.extra });
      const bed = await madapter.select({ mood: 'curious', durationSeconds: ctx.totalDuration, outDir: path.join(ctx.dirs.run, 'music') });
      ctx.bgmPath = bed.audioPath;
      ctx.licenseMusic = bed.license;
    } catch (e) { ctx.warnings.push(`music skipped: ${e.message}`); }
  }
  return ctx;
}

function estimateTtsCost(providerId, seconds) {
  const perSec = { elevenlabs: 0.0003, openai_tts: 0.0001, gemini_tts: 0.0001 };
  return Number(((perSec[providerId] || 0) * seconds).toFixed(4));
}

async function concatAudio(files, out) {
  const listFile = path.join(path.dirname(out), 'concat.txt');
  fs.writeFileSync(listFile, files.map(f => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'));
  const { runFfmpeg } = await import('../media/ffmpeg.mjs');
  await runFfmpeg(['-f', 'concat', '-safe', '0', '-i', listFile, '-c:a', 'libmp3lame', '-b:a', '192k', out]);
}

// ── scene_plan (persist scenes + create production row) ───────────────
export async function stageScenePlan(ctx) {
  // Idempotent on resume: the production row already exists. A crash
  // between the production INSERT and the end of the scene loop used to
  // make this early return skip the missing scene rows forever — the
  // video rendered fine but production_scenes stayed silently truncated.
  if (ctx.productionId) {
    const existing = await one({ text: `SELECT /* unscoped: id-addressed from a channel-scoped read */ id FROM productions WHERE id=$1`, values: [ctx.productionId] });
    if (existing) {
      // insertSceneRow is ON CONFLICT-safe: a resumed run racing a retry
      // upserts the same (production_id, idx) instead of duplicating it
      for (const scene of ctx.script.scenes) {
        await insertSceneRow(ctx.productionId, scene);
      }
      return ctx;
    }
  }
  const channelId = ctx.channel.id;
  const fmt = ctx.formatRow;
  // The unique index on productions(job_id) is the real guard: INSERT …
  // ON CONFLICT DO NOTHING + a re-read means the loser of a race adopts
  // the winner's production instead of creating a second one.
  const inserted = await one({
    text: `INSERT INTO productions (id, channel_id, job_id, format, title, script, packaging, mode_id, harness_id, engine_id, aspect_ratio, status, review_status)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'generating','pending')
           ON CONFLICT (job_id) WHERE job_id IS NOT NULL DO NOTHING
           RETURNING id`,
    values: [genId('prod'), channelId, ctx.job.id, fmt.format, ctx.packaging.title,
      JSON.stringify(ctx.script), JSON.stringify(ctx.packaging),
      ctx.channel.mode_id, ctx.job.harness_snapshot?.id || ctx.channel.harness_id, ctx.job.engine_snapshot?.id || ctx.channel.engine_id,
      fmt.aspect_ratio]
  });
  const prodId = inserted?.id
    || (await one({ text: `SELECT /* unscoped: id-addressed from a channel-scoped read */ id FROM productions WHERE job_id=$1`, values: [ctx.job.id] }))?.id;
  if (!prodId) throw new Error('could not create the production row');
  ctx.productionId = prodId;
  await query({ text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ generation_jobs SET production_id=$1 WHERE id=$2 AND production_id IS DISTINCT FROM $1`, values: [prodId, ctx.job.id] });

  for (const scene of ctx.script.scenes) {
    await insertSceneRow(prodId, scene);
  }
  await query({ text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ generation_jobs SET production_id=$1, stage='render' WHERE id=$2`, values: [prodId, ctx.job.id] });
  return ctx;
}

async function insertSceneRow(prodId, scene) {
  await query({
    text: `INSERT INTO production_scenes (id, production_id, idx, kind, narration, on_screen, duration_seconds, visual, data)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
           ON CONFLICT (production_id, idx) DO UPDATE SET
             narration=EXCLUDED.narration, on_screen=EXCLUDED.on_screen,
             duration_seconds=EXCLUDED.duration_seconds, data=EXCLUDED.data`,
    values: [genId('scn'), prodId, scene.idx, scene.kind, scene.narration, scene.on_screen,
      scene.duration_seconds, JSON.stringify(scene.visual || {}), JSON.stringify(sceneDataFor(scene))]
  });
}

// scene data keeps a DATA_DIR-relative audio path (an absolute run path
// leaked the deploy layout and went stale the day the run dir was pruned)
function sceneDataFor(scene) {
  const data = { start: scene.start ?? null, end: scene.end ?? null };
  if (scene.audio_path) {
    try { data.audio_path = toRel(scene.audio_path); } catch { data.audio_path = path.basename(scene.audio_path); }
  }
  return data;
}

// ── captions (.ass + .srt) ────────────────────────────────────────────
export async function stageCaptions(ctx) {
  const { width, height } = resolutionFor(ctx.formatRow.aspect_ratio);
  ctx.assPath = path.join(ctx.dirs.run, 'captions.ass');
  fs.writeFileSync(ctx.assPath, writeKineticAss({
    events: ctx.narrationEvents,
    scenes: ctx.script.scenes.map(s => ({ start: s.start, end: s.end, narration: s.narration, on_screen: s.on_screen })),
    width, height,
    // Caption style precedence: an engine/harness override (ctx.captionStyle,
    // e.g. stickman's word-timed hard-swap) beats an explicit format-row
    // style, which beats the kit default. The format row's caption_style
    // used to be persisted and never read — every video silently rendered
    // hardswap. 'auto' (migration 004's engine-owned value) keeps today's
    // default instead of picking the column's stored value.
    style: ctx.captionStyle
      || (ctx.formatRow?.caption_style && ctx.formatRow.caption_style !== 'auto'
        ? ctx.formatRow.caption_style
        : 'hardswap')
  }));
  ctx.srtPath = path.join(ctx.dirs.run, 'captions.srt');
  fs.writeFileSync(ctx.srtPath, writeSrt({ scenes: ctx.script.scenes }));
  return ctx;
}

// ── qa ────────────────────────────────────────────────────────────────
// The checks implemented here must cover what the mode manifest declares
// (mode.qa). A declared check with no implementation is a FAIL, not an
// omission: the manifest is the source of truth, and silently dropping a
// declared gate is how audio desync used to sail through as "needs_review".
// The set is exported so a test can hold the manifests and the
// implementation together.
export const MODE_QA_IMPLEMENTED = new Set([
  'audio_sync', 'duration_match', 'caption_safe_area', 'deterministic_scene', 'provenance'
]);

export async function stageQA(ctx) {
  const checks = [];
  const add = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail: detail || '' });
  const mode = getMode(ctx.channel.mode_id);
  const modeQa = mode?.qa || [];
  const silent = ctx.noNarration === true; // optional-TTS mode ran without narration

  // audio must be real
  add('narration_present', silent || Boolean(ctx.narrationPath && fs.existsSync(ctx.narrationPath)), silent ? 'no narration in this mode' : (ctx.narrationPath || 'missing'));
  const duration = ctx.videoPath ? await probeDuration(ctx.videoPath) : 0;
  add('video_rendered', duration > 0.5, `${duration.toFixed(1)}s`);
  add('duration_match', duration > 0 && Math.abs(duration - (ctx.totalDuration || 0)) <= Math.max(2, (ctx.totalDuration || 0) * 0.1),
    `target ${(ctx.totalDuration || 0).toFixed(1)}s, video ${duration.toFixed(1)}s`);
  const hasAudio = ctx.videoPath ? await hasAudioStream(ctx.videoPath).catch(() => false) : false;
  add('audio_track_in_video', hasAudio);

  // the configured per-format maximum is a real limit: the mode's bound is
  // the ceiling, the format row is the operator's narrower (or equal) choice
  const bounds = ctx.durationBounds || { min: 0, max: Infinity };
  const fmtMax = Number(ctx.formatRow.max_duration_seconds) || null;
  const max = Math.min(bounds.max || Infinity, fmtMax || Infinity);
  add('duration_within_bounds', duration >= (bounds.min || 0) && duration <= max,
    `bounds ${bounds.min || 0}-${max === Infinity ? '∞' : max}s (format max ${fmtMax ?? '—'}s)`);

  // ── declared mode gates ─────────────────────────────────────────────
  if (modeQa.includes('audio_sync')) {
    if (silent) {
      add('audio_sync', true, 'no narration in this mode');
    } else {
      // the word/scene timeline must match the narration file, and every
      // caption moment must land inside the rendered video
      const narrationDur = ctx.narrationPath && fs.existsSync(ctx.narrationPath) ? await probeDuration(ctx.narrationPath).catch(() => 0) : 0;
      const timelineOk = Math.abs(narrationDur - (ctx.totalDuration || 0)) <= 1.0;
      const events = ctx.narrationEvents || [];
      const wordsOk = events.length === 0 || (events[0].start >= -0.25 && events[events.length - 1].end <= duration + 0.75);
      const scenesOk = (ctx.script?.scenes || []).every(s => typeof s.start === 'number' && typeof s.end === 'number' && s.end <= duration + 1.0);
      add('audio_sync', timelineOk && wordsOk && scenesOk && narrationDur > 0.5,
        `narration ${narrationDur.toFixed(1)}s vs timeline ${(ctx.totalDuration || 0).toFixed(1)}s${wordsOk ? '' : ', words outside the video'}`);
    }
  }
  if (modeQa.includes('caption_safe_area')) {
    const { width, height } = resolutionFor(ctx.formatRow.aspect_ratio);
    const fit = ctx.assPath && fs.existsSync(ctx.assPath)
      ? captionsWithinSafeArea(fs.readFileSync(ctx.assPath, 'utf8'), { width, height })
      : { ok: false, reason: 'no caption file' };
    add('caption_safe_area', fit.ok, fit.reason || `${width}×${height}`);
  }
  if (modeQa.includes('deterministic_scene')) {
    // code-rendered modes: every scene's visual comes from the local
    // renderer (no stochastic provider in the frame path) and has a real
    // segment on disk — same seed and script, same frames
    const scenes = ctx.script?.scenes || [];
    const bad = scenes.filter(s => {
      const v = s.visual || {};
      const deterministic = v.source === 'local-render' || v.local === true || Boolean(v.svg_frame || v.capture);
      return !deterministic || !s.segment_path || !fs.existsSync(s.segment_path);
    });
    add('deterministic_scene', scenes.length > 0 && bad.length === 0,
      bad.length ? `${bad.length} scene(s) not deterministic (${bad[0].visual?.source || 'no visual source'})` : `${scenes.length} locally rendered scenes`);
  }
  if (modeQa.includes('provenance')) {
    const scenes = ctx.script?.scenes || [];
    const missingLicense = scenes.filter(s => s.visual && !(s.visual.license && s.visual.source));
    const badClaims = (ctx.script?.claims || []).filter(c => !c.claim || !c.type);
    add('provenance', missingLicense.length === 0 && badClaims.length === 0,
      missingLicense.length ? `scene ${missingLicense[0].idx} has no license/source` : (badClaims.length ? `${badClaims.length} claim(s) missing type` : 'every visual and claim carries provenance'));
  }
  // fail closed on a declared gate with no implementation
  const implemented = new Set(checks.map(c => c.name));
  for (const name of modeQa) {
    if (!implemented.has(name)) add(`mode_qa:${name}`, false, 'declared by the mode manifest but not implemented — failing closed');
  }

  // ── channel gates and brand rules ───────────────────────────────────
  const gates = ctx.channel.gates || {};
  const bannedTopics = ctx.script?.banned_topics || [];
  if (bannedTopics.length) {
    const hay = [ctx.packaging?.title, ...((ctx.script?.scenes || []).map(s => `${s.narration} ${s.on_screen}`))].join(' ').toLowerCase();
    const hits = bannedTopics.filter(t => String(t).trim() && hay.includes(String(t).toLowerCase().trim()));
    add('brand_banned_topics', hits.length === 0, hits.length ? `generated content hits banned topic(s): ${hits.join(', ')}` : 'no banned topics present');
  }
  if (gates.mediaRights) {
    const scenes = (ctx.script?.scenes || []).filter(s => s.visual);
    const unlicensed = scenes.filter(s => !s.visual.license || !s.visual.source);
    add('media_rights_recorded', unlicensed.length === 0,
      unlicensed.length ? `scene ${unlicensed[0].idx} has no rights record` : `${scenes.length} scene(s) with recorded rights`);
  }

  const quality = {
    checks,
    passed: checks.every(c => c.ok),
    warnings: ctx.warnings,
    score: Math.round(100 * checks.filter(c => c.ok).length / Math.max(1, checks.length))
  };

  // settle artifacts into the media tree
  await persistArtifacts(ctx);
  await persistSceneVisuals(ctx);

  const simulated = !quality.passed;
  const provenance = buildProvenance(ctx);
  // Finalization is one transaction. It used to set needs_review first and
  // write the cost journal after: a failure in between left an approvable
  // production whose QA was never finished. Now the status change lands
  // with everything it describes, or nothing does.
  await withTransaction(async tx => {
    // idempotent on retry: a re-run after a half-finished QA would double
    // every journal line
    await tx.query({ text: `DELETE FROM cost_journal WHERE production_id=$1 AND channel_id=$2`, values: [ctx.productionId, ctx.channel.id] });
    for (const entry of ctx.cost) {
      await tx.query({
        text: `INSERT INTO cost_journal (id, channel_id, production_id, provider_config_id, capability, units, amount, currency, note)
               VALUES ($1,$2,$3,$4,$5,$6,$7,'USD',$8)`,
        values: [genId('cj'), ctx.channel.id, ctx.productionId, entry.configId || null, entry.capability, entry.units, entry.amount, entry.note]
      });
    }
    await tx.query({
      text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ productions SET video_path=$1, thumbnail_path=$2, caption_path=$3, audio_path=$4,
             duration_seconds=$5, quality=$6, simulated=$7, status=CASE WHEN $7 THEN 'needs_attention' ELSE 'needs_review' END,
             provenance=$8, disclosure=$9, cost=$10 WHERE id=$11`,
      values: [ctx.videoPathRel, ctx.thumbnailPathRel, ctx.assPathRel || null, ctx.narrationPathRel || null,
        duration, JSON.stringify(quality), simulated,
        JSON.stringify(provenance), JSON.stringify(buildDisclosure(ctx)),
        ctx.cost.reduce((a, c) => a + Number(c.amount || 0), 0), ctx.productionId]
    });
  });
  ctx.quality = quality;
  return ctx;
}

// scene visuals (license, source, credit, rights flags) are acquired after
// scene_plan wrote the rows — persist them so the API and the evidence desk
// see what actually went into the frame, not an empty {}
async function persistSceneVisuals(ctx) {
  for (const scene of ctx.script?.scenes || []) {
    if (!scene.visual) continue;
    const visual = { ...scene.visual };
    if (visual.path) {
      try { visual.path = toRel(visual.path); } catch { delete visual.path; }
    }
    await query({
      text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ production_scenes
             SET visual=$1, data=jsonb_set(COALESCE(data,'{}'::jsonb), '{segment_path}', to_jsonb($3::text), true) WHERE production_id=$2 AND idx=$4`,
      values: [JSON.stringify(visual), ctx.productionId, scene.segment_path ? relOrBasename(scene.segment_path) : null, scene.idx]
    });
  }
}

function relOrBasename(p) {
  try { return toRel(p); } catch { return path.basename(String(p)); }
}

function buildProvenance(ctx) {
  const claims = (ctx.script?.claims || []).map(c => ({ claim: c.claim, type: c.type, verified: false, source: c.source || null }));
  const visuals = [];
  for (const s of ctx.script?.scenes || []) {
    if (s.visual?.license) visuals.push({ scene: s.idx, license: s.visual.license, source: s.visual.source || null, credit: s.visual.credit || null });
  }
  const note = ctx.script?.templateGrade
    ? 'Script generated by the local template writer (template-grade). Verify claims before approval.'
    : 'AI-generated script. Verify claims before approval.';
  return {
    claims,
    visuals,
    // the prompt that produced this script and the music license chosen for
    // it were computed and then dropped: a production could never say which
    // prompt version wrote it, or under what license its bed plays
    prompt: ctx.promptVersion !== undefined ? { version: ctx.promptVersion } : null,
    musicLicense: ctx.licenseMusic || null,
    gates: {
      factReview: Boolean(ctx.channel.gates?.factReview),
      mediaRights: Boolean(ctx.channel.gates?.mediaRights)
    },
    note
  };
}

function buildDisclosure(ctx) {
  // the manifest is the source of truth; the old hardcoded alias list said
  // 'hybrid' and 'ai_video' were synthetic while the canonical modes they
  // alias to declare syntheticMedia: false — a legacy row got the opposite
  // label from the mode it actually runs
  const synthetic = Boolean(ctx.packaging?.syntheticVisuals) || Boolean(getMode(ctx.channel.mode_id)?.disclosure?.syntheticMedia);
  return {
    syntheticMedia: synthetic,
    alteredReality: synthetic,
    decidedAt: new Date().toISOString(),
    automated: true,
    reasoning: synthetic ? 'AI-generated visuals present' : 'No synthetic media in this production'
  };
}

async function persistArtifacts(ctx) {
  const prodDir = path.join(config.dataDir, 'media', ctx.channel.id, ctx.productionId);
  ensureDir(prodDir);
  const save = async (src, kind) => {
    if (!src || !fs.existsSync(src)) return null;
    const dest = path.join(prodDir, `${kind}${path.extname(src)}`);
    fs.copyFileSync(src, dest);
    const rel = path.relative(config.dataDir, dest);
    // awaited, and failures abort the stage: files copied with no artifact
    // row meant the media tree and the database disagreed, and the old
    // .catch(() => {}) made sure nobody ever found out
    await recordArtifact(ctx, kind, dest, rel);
    return rel;
  };
  ctx.videoPathRel = ctx.videoPath ? await save(ctx.videoPath, 'video') : null;
  ctx.thumbnailPathRel = ctx.thumbnailPath ? await save(ctx.thumbnailPath, 'thumbnail') : null;
  ctx.assPathRel = await save(ctx.assPath, 'captions');
  ctx.narrationPathRel = await save(ctx.narrationPath, 'narration');
  await save(ctx.srtPath, 'srt');
}

async function recordArtifact(ctx, kind, absPath, relPath) {
  const stats = fs.existsSync(absPath) ? fs.statSync(absPath) : null;
  await query({
    text: `INSERT INTO artifacts (id, channel_id, production_id, kind, path, mime, bytes) VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT (production_id, kind) DO UPDATE SET path=EXCLUDED.path, mime=EXCLUDED.mime, bytes=EXCLUDED.bytes`,
    values: [genId('art'), ctx.channel.id, ctx.productionId, kind, relPath, mimeFor(kind), stats?.size || 0]
  });
}

function mimeFor(kind) {
  return { video: 'video/mp4', thumbnail: 'image/jpeg', captions: 'text/plain', srt: 'text/plain', narration: 'audio/mpeg' }[kind] || 'application/octet-stream';
}

export function recordCost(ctx, entry) {
  ctx.cost.push(entry);
}

// ── stock_search: real stock or $0 procedural backgrounds ────────────
export async function stageStockSearch(ctx) {
  const p = ctx.providers.image; // stock-only image provider or null
  const imgDir = path.join(ctx.dirs.run, 'img');
  ensureDir(imgDir);
  for (let i = 0; i < ctx.script.scenes.length; i++) {
    const scene = ctx.script.scenes[i];
    let visual = null;
    if (p) {
      try {
        const adapter = createImageAdapter({ providerId: p.providerId, secret: p.secret, model: p.model });
        // a paid stock provider (some image APIs charge per search) is
        // still a provider call: same cap, same attribution
        const paid = !['openverse', 'local_procedural', 'pexels', 'pixabay'].includes(p.providerId);
        if (paid) await assertWithinBudget(ctx, { capability: 'image', estimatedCost: IMAGE_UNIT_COST });
        const hits = await adapter.stock({ query: stockQueryFor(scene), ratio: ctx.formatRow.aspect_ratio, outDir: imgDir });
        if (hits.length) visual = { path: hits[0].path, license: hits[0].license, credit: hits[0].credit, source: hits[0].source, stock: true };
        if (paid && hits.length && p.configId) recordCost(ctx, { capability: 'image', configId: p.configId, providerId: p.providerId, units: 1, amount: IMAGE_UNIT_COST, note: 'stock search' });
      } catch (e) {
        ctx.warnings.push(`scene ${i} stock search failed: ${e.message}`);
      }
    }
    if (!visual) {
      // $0 local rendering path: procedural gradient art (real, deterministic)
      const palette = SCENE_PALETTES[i % SCENE_PALETTES.length];
      const bgFile = path.join(imgDir, `bg_${String(i).padStart(3, '0')}.png`);
      const { rasterizeSvg, buildAmbientSvg } = await import('../media/svg.mjs');
      const { width, height } = resolutionFor(ctx.formatRow.aspect_ratio);
      await rasterizeSvg(buildAmbientSvg({ width, height, palette: [palette[0], palette[1], palette[2]], seed: i }), bgFile, { width, height });
      visual = { path: bgFile, license: 'Locally generated background (no third-party rights)', source: 'local-render', local: true };
    }
    scene.visual = visual;
  }
  ctx.packaging = ctx.packaging || {};
  ctx.packaging.syntheticVisuals = false;
  return ctx;
}

const SCENE_PALETTES = [
  ['#f4e9d6', '#e0c9a6', '#c9a566'],
  ['#e8f0e4', '#c7d9c0', '#a4b98f'],
  ['#f0e4ec', '#dcc4d6', '#c9a0ba'],
  ['#e4ecf0', '#c0d0d9', '#93aab8'],
  ['#f2ecdf', '#ddd1b8', '#bfae8e'],
  ['#ece4f0', '#cfc0d9', '#a78fb8']
];

function stockQueryFor(scene) {
  const words = String(scene.narration || '').split(/\s+/).filter(w => w.length > 4);
  return words.slice(0, 4).join(' ') || scene.on_screen || 'ambient';
}

// ── image_gen (AI images — requires image provider) ───────────────────
const IMAGE_UNIT_COST = 0.04;

export async function stageImageGen(ctx) {
  const p = ctx.providers.image;
  if (!p || !p.secret) {
    throw new Error('This mode requires an AI image provider. Configure one (OpenAI Images / Gemini Images) or switch the channel to a stock or free mode.');
  }
  const adapter = createImageAdapter({ providerId: p.providerId, secret: p.secret, model: p.model });
  const imgDir = path.join(ctx.dirs.run, 'img');
  ensureDir(imgDir);
  for (let i = 0; i < ctx.script.scenes.length; i++) {
    const scene = ctx.script.scenes[i];
    // the cap is checked per call: an image run that would blow the
    // per-video or monthly cap stops before the request is spent
    await assertWithinBudget(ctx, { capability: 'image', estimatedCost: IMAGE_UNIT_COST });
    const prompt = `${scene.on_screen || scene.narration.slice(0, 60)} — cinematic still, ${ctx.channel.niche_custom || 'documentary'} style, high detail`;
    const hit = await adapter.generate({ prompt, outDir: imgDir });
    scene.visual = { path: hit.path, license: hit.license, source: hit.source, synthetic: true };
    if (p.configId) recordCost(ctx, { capability: 'image', configId: p.configId, providerId: p.providerId, units: 1, amount: IMAGE_UNIT_COST, note: 'AI image' });
  }
  ctx.packaging.syntheticVisuals = true;
  return ctx;
}

// ── kenburns + concat (motion + assembly) ─────────────────────────────
export async function stageKenburns(ctx) {
  const { width, height } = resolutionFor(ctx.formatRow.aspect_ratio);
  const segDir = path.join(ctx.dirs.run, 'seg');
  ensureDir(segDir);
  ctx.segments = [];
  for (let i = 0; i < ctx.script.scenes.length; i++) {
    const scene = ctx.script.scenes[i];
    const out = path.join(segDir, `seg_${String(i).padStart(3, '0')}.mp4`);
    const { kenburnsSegment } = await import('../media/ffmpeg.mjs');
    await kenburnsSegment({ image: scene.visual.path, durationSeconds: scene.duration_seconds, width, height, out, transitionSeed: i });
    scene.segment_path = out;
    ctx.segments.push(out);
  }
  return ctx;
}

export async function stageConcat(ctx) {
  const { concatSegments, mixAudio } = await import('../media/ffmpeg.mjs');
  // a narration-less run (mode marks TTS optional and no provider resolved)
  // still needs scene spans: nothing else computed start/end
  if (ctx.noNarration) {
    let cursor = 0.0;
    for (const scene of ctx.script.scenes) {
      scene.duration_seconds = Number(scene.duration_seconds) || 4;
      scene.start = cursor;
      scene.end = cursor + scene.duration_seconds;
      cursor = scene.end;
    }
    ctx.totalDuration = cursor;
  }
  ctx.videoPath = path.join(ctx.dirs.run, 'visual.mp4');
  await concatSegments({ segmentFiles: ctx.segments, out: ctx.videoPath });

  // mix narration (+ optional bed) — AAC needs an .m4a container. A
  // narration-less run pads the bed (or silence) out to the video length
  // so the mux has an audio stream for the whole duration.
  const mixedAudio = path.join(ctx.dirs.run, 'audio_final.m4a');
  if (!ctx.narrationPath && !ctx.bgmPath) {
    await silentAudio(mixedAudio, ctx.totalDuration || 1);
  } else if (!ctx.narrationPath) {
    await mixAudio({ narration: null, music: ctx.bgmPath, out: mixedAudio, masterLufs: -14, padToSeconds: ctx.totalDuration || null });
  } else {
    await mixAudio({ narration: ctx.narrationPath, music: ctx.bgmPath, out: mixedAudio, masterLufs: -14 });
  }
  ctx.finalAudioPath = mixedAudio;
  return ctx;
}

// a silent track of the exact video length: the mux needs an audio input
// even when the mode runs without narration
async function silentAudio(out, seconds) {
  const { runFfmpeg } = await import('../media/ffmpeg.mjs');
  await runFfmpeg(['-f', 'lavfi', '-i', `anullsrc=r=44100:cl=stereo`, '-t', String(Math.max(0.5, seconds)), '-c:a', 'aac', '-b:a', '96k', out]);
}

// ── final mux (burn captions + audio) + thumbnail ────────────────────
export async function stageFinalize(ctx) {
  const { finalMux, thumbnailFromVideo } = await import('../media/ffmpeg.mjs');
  const finalPath = path.join(ctx.dirs.run, 'final.mp4');
  await finalMux({
    video: ctx.videoPath,
    audio: ctx.finalAudioPath || ctx.narrationPath,
    assSubtitle: ctx.assPath,
    out: finalPath
  });
  ctx.videoPath = finalPath;
  ctx.thumbnailPath = path.join(ctx.dirs.run, 'thumb.jpg');

  // Thumbnail — a still pulled from the finished video (the kit's poster
  // method: thumbnails and check frames are frames of the render itself,
  // never separate artwork, so the cover always matches the content).
  // Moment choice: a word-timed caption moment ~40% in (a speaking beat,
  // not a walk-in or a cut), falling back to early seconds.
  const words = ctx.narrationEvents || [];
  const captionMoment = words.length
    ? words[Math.floor(words.length * 0.4)]?.start + 0.15
    : (ctx.totalDuration || 2) * 0.4;
  const grabbed = await thumbnailFromVideo({
    video: finalPath,
    atSeconds: Math.min(Math.max(0.5, captionMoment), Math.max(1, (ctx.totalDuration || 2) - 0.5)),
    out: ctx.thumbnailPath
  }).then(() => true).catch(() => false);

  // composed cover as the fallback only (darkened frame + title type)
  if (!grabbed) {
    const title = ctx.packaging?.title || ctx.script?.title || '';
    const scripted = await composeMoviepyThumbnail({ video: finalPath, out: ctx.thumbnailPath, title, badge: ctx.formatRow?.format === 'short' ? 'short' : '' });
    if (!scripted) {
      await thumbnailFromVideo({ video: finalPath, atSeconds: Math.min(1.2, (ctx.totalDuration || 2) / 4), out: ctx.thumbnailPath }).catch(() => {});
    }
  }
  return ctx;
}

// moviepy thumbnail (scripts/thumbnail.py at the repo root) — best-effort,
// never blocks the pipeline.
async function composeMoviepyThumbnail({ video, out, title, badge }) {
  const { execFile } = await import('node:child_process');
  const root = path.resolve(new URL('../../../../', import.meta.url).pathname); // repo root
  const script = path.join(root, 'scripts', 'thumbnail.py');
  if (!fs.existsSync(script)) return false;
  try {
    await new Promise((resolve, reject) => {
      const args = [script, video, out];
      if (title) args.push('--title', String(title).slice(0, 90));
      if (badge) args.push('--badge', badge);
      execFile('python3', args, { timeout: 90_000, cwd: root }, (err, _so, _se) => err ? reject(err) : resolve(void 0));
    });
    return fs.existsSync(out);
  } catch (e) {
    ctxSafeWarn(`moviepy thumbnail skipped: ${String(e).slice(0, 160)}`);
    return false;
  }
}

function ctxSafeWarn(msg) { try { console.warn('[finalize]', msg); } catch { /* noop */ } }

// ── b-roll search: related video clips under the narration ──────────
// Each scene searches for a related stock clip (Pexels with a key,
// Wikimedia Commons keyless) and cuts it to the scene duration. Scenes
// without a clip fall back to the stock-still path (searched image or
// procedural art) with Ken Burns motion — the video always renders.
export async function stageBroll(ctx, { onlyEvenScenes = false } = {}) {
  const { searchBroll } = await import('../../../../harnesses/_shared/index.mjs');
  const { width, height } = resolutionFor(ctx.formatRow.aspect_ratio);
  const clipDir = path.join(ctx.dirs.run, 'broll');
  const stillDir = path.join(ctx.dirs.run, 'img');
  const segDir = path.join(ctx.dirs.run, 'seg');
  ensureDir(clipDir); ensureDir(stillDir); ensureDir(segDir);
  ctx.segments = ctx.segments || [];

  // The stock image provider doubles as the b-roll key holder (Pexels).
  const stockProvider = ctx.providers.image || null;

  for (let i = 0; i < ctx.script.scenes.length; i++) {
    const scene = ctx.script.scenes[i];
    if (onlyEvenScenes && i % 2 === 1) continue; // odd scenes keep stills

    let clip = null;
    try {
      clip = await searchBroll({ scene, i, aspectRatio: ctx.formatRow.aspect_ratio, outDir: clipDir, pexelsProvider: stockProvider });
    } catch (e) {
      ctx.warnings.push(`scene ${i} b-roll search failed: ${e.message}`);
    }

    const segPath = path.join(segDir, `seg_${String(i).padStart(3, '0')}.mp4`);
    if (clip) {
      try {
        const { clipSegment } = await import('../media/ffmpeg.mjs');
        await clipSegment({ video: clip.path, durationSeconds: scene.duration_seconds, width, height, out: segPath });
        scene.visual = { path: clip.path, license: clip.license, credit: clip.credit, source: clip.source, stock: true, kind: 'video' };
        scene.segment_path = segPath;
        ctx.segments.push(segPath);
        continue;
      } catch (e) {
        ctx.warnings.push(`scene ${i} clip encode failed (${e.message}) — falling back to a still`);
      }
    }

    // fallback: stock still (or procedural art) with Ken Burns
    if (!scene.visual?.path) {
      const still = await stillForScene(ctx, scene, i, stillDir);
      scene.visual = still;
    }
    const { kenburnsSegment } = await import('../media/ffmpeg.mjs');
    await kenburnsSegment({ image: scene.visual.path, durationSeconds: scene.duration_seconds, width, height, out: segPath, transitionSeed: i });
    scene.segment_path = segPath;
    ctx.segments.push(segPath);
  }
  return ctx;
}

// stock still per scene: provider-backed stock search or procedural art
async function stillForScene(ctx, scene, i, stillDir) {
  const p = ctx.providers.image;
  // openverse is keyless — it resolves without a secret
  if (p && (p.secret || p.providerId === 'openverse')) {
    try {
      const adapter = createImageAdapter({ providerId: p.providerId, secret: p.secret, model: p.model });
      const hits = await adapter.stock({ query: stockQueryFor(scene), ratio: ctx.formatRow.aspect_ratio, outDir: stillDir });
      if (hits.length) return { path: hits[0].path, license: hits[0].license, credit: hits[0].credit, source: hits[0].source, stock: true };
    } catch (e) {
      ctx.warnings.push(`scene ${i} stock search failed: ${e.message}`);
    }
  }
  const palette = SCENE_PALETTES[i % SCENE_PALETTES.length];
  const bgFile = path.join(stillDir, `bg_${String(i).padStart(3, '0')}.png`);
  const { rasterizeSvg, buildAmbientSvg } = await import('../media/svg.mjs');
  const { width, height } = resolutionFor(ctx.formatRow.aspect_ratio);
  await rasterizeSvg(buildAmbientSvg({ width, height, palette: [palette[0], palette[1], palette[2]], seed: i }), bgFile, { width, height });
  return { path: bgFile, license: 'Locally generated background (no third-party rights)', source: 'local-render', local: true };
}
