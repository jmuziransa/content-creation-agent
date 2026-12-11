import fs from 'node:fs';
import path from 'node:path';
import { one, many, query } from '../db/pool.mjs';
import { id as genId } from '../db/ids.mjs';
import { config } from '../config.mjs';
import { createTextAdapter } from '../domain/providers/adapters/text.mjs';
import { createTtsAdapter } from '../domain/providers/adapters/tts.mjs';
import { createImageAdapter } from '../domain/providers/adapters/image.mjs';
import { createMusicAdapter } from '../domain/providers/adapters/music.mjs';
import { resolutionFor, ensureDir, hasAudioStream, probeDuration} from '../engines/ffmpeg.mjs';
import { writeKineticAss, writeSrt } from '../engines/captions.mjs';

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
    cost: [],
    warnings: []
  };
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
  // generation; falls back to the bundled default when nothing is registered.
  const { getActivePrompt, renderPrompt } = await import('../domain/prompts/service.mjs');
  const prompt = await getActivePrompt(ctx.channel.mode_id, 'script').catch(() => null) || {
    system: 'You are a short-form video scriptwriter. Return strict JSON.',
    user: defaultScriptPrompt()
  };
  const vars = {
    topic: ctx.topic,
    brief: ctx.brief || '',
    format: ctx.formatRow.format,
    durationSeconds: ctx.formatRow.max_duration_seconds,
    channelName: ctx.channel.name,
    niche: ctx.channel.niche_custom || ctx.channel.niche_id || null,
    mode: ctx.channel.mode_id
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
  const res = await adapter.complete({ messages: [{ role: 'system', content: system }, { role: 'user', content: user }] });
  ctx.script = parseScript(res.text);
  ctx.promptVersion = prompt.source === 'registry' ? prompt.version : 0;
  if (p.configId) recordCost(ctx, { capability: 'text', providerId: p.providerId, units: (res.usage?.out || 0) + (res.usage?.in || 0), amount: estimateTextCost(p.providerId, res.usage), note: 'script generation' });
  return ctx;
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

function parseScript(raw) {
  let data = null;
  try { data = JSON.parse(raw); } catch {
    const m = String(raw).match(/\{[\s\S]*\}/);
    if (m) { try { data = JSON.parse(m[0]); } catch { data = null; } }
  }
  if (!data || !Array.isArray(data.scenes) || data.scenes.length === 0) {
    throw new Error('script provider returned unusable output (expected JSON with scenes)');
  }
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
  ctx.packaging = {
    title: s.title || ctx.topic,
    description: `${s.hook || ''} ${s.cta || ''}`.trim(),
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
  if (!p) throw new Error('No TTS provider resolved: configure narration (the free Edge-TTS provider works out of the box).');
  const adapter = createTtsAdapter({ providerId: p.providerId, secret: p.secret, model: p.model, baseUrl: p.baseUrl, extra: p.extra });
  const audioDir = path.join(ctx.dirs.run, 'audio');
  ensureDir(audioDir);
  const events = [];
  let cursor = 0.0;
  for (let i = 0; i < ctx.script.scenes.length; i++) {
    const scene = ctx.script.scenes[i];
    const out = path.join(audioDir, `scene_${String(i).padStart(3, '0')}.mp3`);
    const sub = path.join(audioDir, `scene_${String(i).padStart(3, '0')}.srt`);
    const res = await adapter.synthesize({ text: scene.narration, outPath: out, subtitlesPath: sub });
    scene.audio_path = out;
    scene.duration_seconds = Math.max(0.8, res.durationSeconds || scene.duration_seconds);
    scene.start = cursor;
    scene.end = cursor + scene.duration_seconds;
    cursor = scene.end;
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
  if (p.configId) recordCost(ctx, { capability: 'tts', providerId: p.providerId, units: ctx.totalDuration, amount: estimateTtsCost(p.providerId, ctx.totalDuration), note: 'narration' });
  return ctx;
}

function estimateTtsCost(providerId, seconds) {
  const perSec = { elevenlabs: 0.0003, openai_tts: 0.0001, gemini_tts: 0.0001 };
  return Number(((perSec[providerId] || 0) * seconds).toFixed(4));
}

async function concatAudio(files, out) {
  const listFile = path.join(path.dirname(out), 'concat.txt');
  fs.writeFileSync(listFile, files.map(f => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'));
  const { runFfmpeg } = await import('../engines/ffmpeg.mjs');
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
      const haveIdx = new Set((await many({
        text: `SELECT idx FROM production_scenes WHERE production_id=$1`,
        values: [ctx.productionId]
      })).map(r => r.idx));
      for (const scene of ctx.script.scenes) {
        if (!haveIdx.has(scene.idx)) await insertSceneRow(ctx.productionId, scene);
      }
      return ctx;
    }
  }
  const channelId = ctx.channel.id;
  const prodId = genId('prod');
  const fmt = ctx.formatRow;
  await query({
    text: `INSERT INTO productions (id, channel_id, job_id, format, title, script, packaging, mode_id, harness_id, engine_id, aspect_ratio, status, review_status)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'generating','pending')`,
    values: [prodId, channelId, ctx.job.id, fmt.format, ctx.packaging.title,
      JSON.stringify(ctx.script), JSON.stringify(ctx.packaging),
      ctx.channel.mode_id, ctx.job.harness_snapshot?.id || ctx.channel.harness_id, ctx.job.engine_snapshot?.id || ctx.channel.engine_id,
      fmt.aspect_ratio]
  });
  ctx.productionId = prodId;
  await query({ text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ generation_jobs SET production_id=$1 WHERE id=$2`, values: [prodId, ctx.job.id] });

  for (const scene of ctx.script.scenes) {
    await insertSceneRow(prodId, scene);
  }
  await query({ text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ generation_jobs SET production_id=$1, stage='render' WHERE id=$2`, values: [prodId, ctx.job.id] });
  return ctx;
}

async function insertSceneRow(prodId, scene) {
  await query({
    text: `INSERT INTO production_scenes (id, production_id, idx, kind, narration, on_screen, duration_seconds, visual, data)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    values: [genId('scn'), prodId, scene.idx, scene.kind, scene.narration, scene.on_screen,
      scene.duration_seconds, JSON.stringify({}), JSON.stringify({ start: scene.start, end: scene.end, audio_path: scene.audio_path })]
  });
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
export async function stageQA(ctx) {
  const checks = [];
  const add = (name, ok, detail) => checks.push({ name, ok, detail: detail || '' });

  // audio must be real
  add('narration_present', Boolean(ctx.narrationPath && fs.existsSync(ctx.narrationPath)), ctx.narrationPath || '');
  const duration = ctx.videoPath ? await probeDuration(ctx.videoPath) : 0;
  add('video_rendered', duration > 0.5, `${duration.toFixed(1)}s`);
  add('duration_match', Math.abs(duration - ctx.totalDuration) <= Math.max(2, ctx.totalDuration * 0.1), `target ${ctx.totalDuration.toFixed(1)}s`);
  const hasAudio = ctx.videoPath ? await hasAudioStream(ctx.videoPath).catch(() => false) : false;
  add('audio_track_in_video', hasAudio);

  const bounds = ctx.durationBounds || { min: 0, max: Infinity };
  add('duration_within_bounds', duration >= (bounds.min || 0) && duration <= (bounds.max || Infinity),
    `bounds ${bounds.min || 0}-${bounds.max || Infinity}s`);

  const quality = {
    checks,
    passed: checks.every(c => c.ok),
    warnings: ctx.warnings,
    score: Math.round(100 * checks.filter(c => c.ok).length / Math.max(1, checks.length))
  };

  // settle artifacts into the media tree
  await persistArtifacts(ctx);

  const simulated = !quality.passed;
  await query({
    text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ productions SET video_path=$1, thumbnail_path=$2, caption_path=$3, audio_path=$4,
           duration_seconds=$5, quality=$6, simulated=$7, status=CASE WHEN $7 THEN 'needs_attention' ELSE 'needs_review' END,
           provenance=$8, disclosure=$9, cost=$10 WHERE id=$11`,
    values: [ctx.videoPathRel, ctx.thumbnailPathRel, ctx.assPathRel || null, ctx.narrationPathRel || null,
      duration, JSON.stringify(quality), simulated,
      JSON.stringify(buildProvenance(ctx)), JSON.stringify(buildDisclosure(ctx)),
      ctx.cost.reduce((a, c) => a + Number(c.amount || 0), 0), ctx.productionId]
  });

  for (const entry of ctx.cost) {
    await query({
      text: `INSERT INTO cost_journal (id, channel_id, production_id, provider_config_id, capability, units, amount, currency, note)
             VALUES ($1,$2,$3,$4,$5,$6,$7,'USD',$8)`,
      values: [genId('cj'), ctx.channel.id, ctx.productionId, entry.configId || null, entry.capability, entry.units, entry.amount, entry.note]
    });
  }
  ctx.quality = quality;
  return ctx;
}

function buildProvenance(ctx) {
  const claims = (ctx.script?.claims || []).map(c => ({ claim: c.claim, type: c.type, verified: false, source: null }));
  const visuals = [];
  for (const s of ctx.script?.scenes || []) {
    if (s.visual?.license) visuals.push({ scene: s.idx, license: s.visual.license, source: s.visual.source || null });
  }
  return { claims, visuals, note: ctx.script?.templateGrade ? 'Script generated by the local template writer (template-grade). Verify claims before approval.' : 'AI-generated script. Verify claims before approval.' };
}

function buildDisclosure(ctx) {
  const synthetic = Boolean(ctx.packaging?.syntheticVisuals) || ['ai_image_slideshow', 'ai_video', 'hybrid'].includes(ctx.channel.mode_id);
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
  const save = (src, kind) => {
    if (!src || !fs.existsSync(src)) return null;
    const dest = path.join(prodDir, `${kind}${path.extname(src)}`);
    fs.copyFileSync(src, dest);
    const rel = path.relative(config.dataDir, dest);
    recordArtifact(ctx, kind, dest, rel);
    return rel;
  };
  ctx.videoPathRel = ctx.videoPath ? save(ctx.videoPath, 'video') : null;
  ctx.thumbnailPathRel = ctx.thumbnailPath ? save(ctx.thumbnailPath, 'thumbnail') : null;
  ctx.assPathRel = save(ctx.assPath, 'captions');
  ctx.narrationPathRel = save(ctx.narrationPath, 'narration');
  save(ctx.srtPath, 'srt');
}

function recordArtifact(ctx, kind, absPath, relPath) {
  const stats = fs.existsSync(absPath) ? fs.statSync(absPath) : null;
  query({
    text: `INSERT INTO artifacts (id, channel_id, production_id, kind, path, mime, bytes) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    values: [genId('art'), ctx.channel.id, ctx.productionId, kind, relPath, mimeFor(kind), stats?.size || 0]
  }).catch(() => {});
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
        const hits = await adapter.stock({ query: stockQueryFor(scene), ratio: ctx.formatRow.aspect_ratio, outDir: imgDir });
        if (hits.length) visual = { path: hits[0].path, license: hits[0].license, credit: hits[0].credit, source: hits[0].source, stock: true };
      } catch (e) {
        ctx.warnings.push(`scene ${i} stock search failed: ${e.message}`);
      }
    }
    if (!visual) {
      // $0 local rendering path: procedural gradient art (real, deterministic)
      const palette = SCENE_PALETTES[i % SCENE_PALETTES.length];
      const bgFile = path.join(imgDir, `bg_${String(i).padStart(3, '0')}.png`);
      const { rasterizeSvg, buildAmbientSvg } = await import('../engines/svg.mjs');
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
    const prompt = `${scene.on_screen || scene.narration.slice(0, 60)} — cinematic still, ${ctx.channel.niche_custom || 'documentary'} style, high detail`;
    const hit = await adapter.generate({ prompt, outDir: imgDir });
    scene.visual = { path: hit.path, license: hit.license, source: hit.source, synthetic: true };
  }
  ctx.packaging.syntheticVisuals = true;
  recordCost(ctx, { capability: 'image', providerId: p.providerId, units: ctx.script.scenes.length, amount: Number((ctx.script.scenes.length * 0.04).toFixed(4)), note: 'AI images' });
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
    const { kenburnsSegment } = await import('../engines/ffmpeg.mjs');
    await kenburnsSegment({ image: scene.visual.path, durationSeconds: scene.duration_seconds, width, height, out, transitionSeed: i });
    scene.segment_path = out;
    ctx.segments.push(out);
  }
  return ctx;
}

export async function stageConcat(ctx) {
  const { concatSegments, mixAudio } = await import('../engines/ffmpeg.mjs');
  ctx.videoPath = path.join(ctx.dirs.run, 'visual.mp4');
  await concatSegments({ segmentFiles: ctx.segments, out: ctx.videoPath });

  // mix narration (+ optional bed) — AAC needs an .m4a container
  const mixedAudio = path.join(ctx.dirs.run, 'audio_final.m4a');
  await mixAudio({ narration: ctx.narrationPath, music: ctx.bgmPath, out: mixedAudio, masterLufs: -14 });
  ctx.finalAudioPath = mixedAudio;
  return ctx;
}

// ── final mux (burn captions + audio) + thumbnail ────────────────────
export async function stageFinalize(ctx) {
  const { finalMux, thumbnailFromVideo } = await import('../engines/ffmpeg.mjs');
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
        const { clipSegment } = await import('../engines/ffmpeg.mjs');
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
    const { kenburnsSegment } = await import('../engines/ffmpeg.mjs');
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
  const { rasterizeSvg, buildAmbientSvg } = await import('../engines/svg.mjs');
  const { width, height } = resolutionFor(ctx.formatRow.aspect_ratio);
  await rasterizeSvg(buildAmbientSvg({ width, height, palette: [palette[0], palette[1], palette[2]], seed: i }), bgFile, { width, height });
  return { path: bgFile, license: 'Locally generated background (no third-party rights)', source: 'local-render', local: true };
}
