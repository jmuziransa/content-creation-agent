import path from 'node:path';
import fs from 'node:fs';
import { ensureDir, resolutionFor, encodeFrames } from '../../apps/api/src/engines/ffmpeg.mjs';
import { rasterizeSvg } from '../../apps/api/src/engines/svg.mjs';
import { buildTimeline, RENDER_FPS } from './clock.mjs';
import { characterAt } from './rig.mjs';
import { takeFor, cameraAt, applyCamera } from './takes.mjs';
import { runGates } from './gates.mjs';

// svg_frames v2 — the animated shots stage. Where the old stage drew ONE
// static SVG per scene and ken-burnsed it, this renders every frame of
// every shot from the clock: characters act over local time, the camera
// pushes per take, gates clamp the staging before a single pixel is
// rasterized, and word timings drive the whole cut. (Kit engine model —
// see docs/CLOCK_MODEL.md.)
//
// 2d variant → this stage. 3d variant keeps the depth-set ken-burns path.
//
// Guard: a narration longer than ~75s would rasterize thousands of PNGs —
// those fall back to the still+ken-burns route with a recorded warning.

const PALETTES = [
  ['#f4e9d6', '#e0c9a6', '#c9a566'], ['#e8f0e4', '#c7d9c0', '#a4b98f'],
  ['#f0e4ec', '#dcc4d6', '#c9a0ba'], ['#e4ecf0', '#c0d0d9', '#93aab8']
];
const HATS = [null, 'cap', 'top', 'crown'];
const COLORS = ['#e8dcc8', '#d9c9b2', '#cfd8c5'];

export async function shotsFramesStage(ctx, { fallbackStage } = {}) {
  const scenes = ctx.script.scenes;
  const timeline = buildTimeline({ scenes });
  ctx.timeline = { // JSON-safe summary for checkpoints/QA
    fps: timeline.fps, total: timeline.TOTAL, voiceEnd: timeline.voiceEnd,
    shots: timeline.SHOT_REAL.map(s => ({ name: s.name, start: s.start, len: s.len }))
  };

  if (timeline.voiceEnd > 75) {
    ctx.warnings.push(`animated frames skipped: narration ${timeline.voiceEnd.toFixed(0)}s > 75s guard — using still+ken-burns`);
    return fallbackStage(ctx);
  }

  const { width, height } = resolutionFor(ctx.formatRow.aspect_ratio);
  const imgDir = path.join(ctx.dirs.run, 'frames');
  const segDir = path.join(ctx.dirs.run, 'seg');
  ensureDir(imgDir); ensureDir(segDir);
  ctx.segments = [];
  ctx.gateFindings = [];

  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i];
    const shot = timeline.SHOT_REAL[i];

    // 1) stage the shot: cast + acts + camera take, then run gates on it
    const staged = stageShot(scene, i, { width, height });
    ctx.gateFindings.push(...runGates([{ name: shot.name, cast: staged.cast, cam: staged.take }]));

    // 2) render every frame of the shot from the clock
    const shotDir = path.join(imgDir, `shot_${String(i).padStart(3, '0')}`);
    ensureDir(shotDir);
    const frames = Math.max(2, Math.ceil(shot.len * RENDER_FPS));
    for (let f = 0; f < frames; f++) {
      const t = Math.min(shot.len, f / RENDER_FPS);
      const cam = cameraAt(staged.take, t, shot.len);
      const svg = frameSvg({ t, staged, cam, width, height, palette: PALETTES[i % PALETTES.length], kicker: staged.kicker });
      await rasterizeSvg(svg, path.join(shotDir, `frame_${String(f).padStart(5, '0')}.png`), { width, height });
    }

    // 3) frames → segment, then drop the PNGs (disk discipline)
    const segPath = path.join(segDir, `seg_${String(i).padStart(3, '0')}.mp4`);
    await encodeFrames({ framesDir: shotDir, fps: RENDER_FPS, width, height, out: segPath, durationSeconds: shot.len });
    fs.rmSync(shotDir, { recursive: true, force: true });
    scene.segment_path = segPath;
    scene.visual = { source: 'local-render', license: 'Locally rendered frames (no third-party rights)' };
    ctx.segments.push(segPath);
  }
  return ctx;
}

// ── Shot staging: who stands where, acting what, under which camera ──────
function stageShot(scene, i) {
  const take = takeFor(scene, i);
  const kind = String(scene.kind || 'scene');
  const os = String(scene.on_screen || '').toLowerCase();

  // speaker acts follow the story beat (the kit's stage.ts pose keys,
  // expressed as an act timeline in local seconds). Deterministic in i —
  // the render is a pure function of the script, never of chance.
  const speakerActs = [
    { from: 0, act: 'walk' },
    { from: 0.8, act: speakerActFor(kind, os) },
    { from: Math.max(1.6, lastBeat(kind)), act: closingActFor(kind, os) }
  ];
  const cast = [
    {
      name: 'speaker', role: 'speaker',
      x01: 0.38, scale: 1.0, hat: HATS[i % HATS.length], color: COLORS[i % COLORS.length],
      look: 0, walkIn: { dur: 0.7 }, acts: speakerActs
    },
    {
      name: 'reactor', role: 'reactor',
      x01: 0.72, scale: 0.95, hat: HATS[(i + 2) % HATS.length], color: COLORS[(i + 1) % COLORS.length],
      look: -1, // watches the speaker
      acts: [
        { from: 0, act: 'idle' },
        { from: 1.0, act: reactorActFor(kind, os, i) }
      ]
    }
  ];
  // crowd rule (RULEBOOK §D): every 4th scene gets a third character
  if (i % 4 === 3) {
    cast.push({
      name: 'crowd', role: 'extra',
      x01: 0.9, scale: 0.82, hat: HATS[(i + 1) % HATS.length], color: COLORS[(i + 2) % COLORS.length],
      look: -1, acts: [{ from: 0, act: 'cheer' }]
    });
  }

  return { cast, take, kicker: kickerFor(scene, i) };
}

function speakerActFor(kind, os) {
  if (kind === 'hook') return 'present';
  if (/twist/.test(os)) return 'shock';
  if (/wait|why/.test(os)) return 'shrug';
  if (/analogy/.test(os)) return 'explain';
  if (kind === 'cta') return 'point';
  return 'talk';
}
function closingActFor(kind, os) {
  if (/twist/.test(os)) return 'tired';
  if (/wait|why/.test(os)) return 'point';
  if (kind === 'cta' || /point|the point/.test(os)) return 'cheer';
  return 'talk';
}
function lastBeat(kind) {
  return kind === 'hook' ? 2.2 : 3.0;
}
function reactorActFor(kind, os, i) {
  if (/twist/.test(os)) return 'shock';
  if (/wait|why/.test(os)) return 'talk';
  if (kind === 'cta') return 'cheer';
  // deterministic variety: every other non-special beat, the reactor winks
  return i % 2 === 1 ? 'wink' : 'idle';
}
function kickerFor(scene, i) {
  const kind = String(scene.kind || 'scene');
  if (kind === 'hook') return 'HOOK';
  if (kind === 'cta') return 'OUT';
  return `BEAT ${i}`;
}

// ── One frame → SVG ─────────────────────────────────────────────────────
function frameSvg({ t, staged, cam, width, height, palette, kicker }) {
  const [bg1, bg2, ground] = palette;
  const groundY = height * 0.86;

  const parts = [];
  parts.push(`<defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${bg1}"/><stop offset="1" stop-color="${bg2}"/>
    </linearGradient>
  </defs>`);
  parts.push(`<rect width="${width}" height="${height}" fill="url(#bg)"/>`);
  parts.push(`<ellipse cx="${width / 2}" cy="${groundY - height * 0.18}" rx="${width * 0.55}" ry="${height * 0.34}" fill="#ffffff" opacity="0.28"/>`);
  parts.push(`<rect x="0" y="${groundY}" width="${width}" height="${height - groundY}" fill="${ground}"/>`);
  parts.push(`<line x1="0" y1="${groundY}" x2="${width}" y2="${groundY}" stroke="#2b2119" stroke-width="6"/>`);

  for (const c of staged.cast) {
    parts.push(characterAt(t, {
      x01: c.x01, groundY, width,
      scale: c.scale, hat: c.hat, color: c.color, look: c.look,
      acts: c.acts, walkIn: c.walkIn
    }));
  }

  if (kicker) {
    parts.push(`<text x="${width * 0.06}" y="${height * 0.12}" font-family="DejaVu Sans, Arial, sans-serif" font-weight="700" font-size="52" fill="#2b2119">${kicker}</text>`);
  }

  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  ${parts.join('\n  ')}
</svg>`;
  // camera solved per frame → zoom/recenter the viewBox
  return applyCamera(svg, width, height, cam);
}
