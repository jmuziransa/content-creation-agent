import path from 'node:path';
import fs from 'node:fs';
import { ensureDir, resolutionFor, staticSegment } from '../../apps/api/src/engines/ffmpeg.mjs';
import { directScene } from '../../packages/style-engines/src/index.mjs';
import { buildSceneSvg, buildKineticSvg, buildProcessSvg, buildAmbientSvg } from '../../apps/api/src/engines/svg.mjs';

// Shared engine building blocks: every mode engine (engine/<mode>.mjs)
// composes its stage plan from these. One mode = one engine = one harness.

// Frame-based visual stage factory: renders one SVG/PNG per scene, then
// encodes each to a segment — used by stickman, kinetic, process, ambient.
export function framesStage({ buildSvg, motion = 'static' }) {
  return async function stageFrames(ctx) {
    const { width, height } = resolutionFor(ctx.formatRow.aspect_ratio);
    const imgDir = path.join(ctx.dirs.run, 'frames');
    const segDir = path.join(ctx.dirs.run, 'seg');
    ensureDir(imgDir); ensureDir(segDir);
    ctx.segments = [];
    for (let i = 0; i < ctx.script.scenes.length; i++) {
      const scene = ctx.script.scenes[i];
      const svg = buildSvg(ctx, scene, i, { width, height });
      const framePath = path.join(imgDir, `frame_${String(i).padStart(3, '0')}.png`);
      const { rasterizeSvg } = await import('../../apps/api/src/engines/svg.mjs');
      await rasterizeSvg(svg, framePath, { width, height });
      scene.visual = { path: framePath, license: 'Locally rendered frame (no third-party rights)', source: 'local-render' };
      const segPath = path.join(segDir, `seg_${String(i).padStart(3, '0')}.mp4`);
      if (motion === 'kenburns') {
        const { kenburnsSegment } = await import('../../apps/api/src/engines/ffmpeg.mjs');
        await kenburnsSegment({ image: framePath, durationSeconds: scene.duration_seconds, width, height, out: segPath, transitionSeed: i });
      } else {
        await staticSegment({ image: framePath, durationSeconds: scene.duration_seconds, width, height, out: segPath });
      }
      scene.segment_path = segPath;
      ctx.segments.push(segPath);
    }
    return ctx;
  };
}

// Stickman scene direction: the cast comes from the measured style kit
// (RicksClips RULEBOOK language — poses, moods, hats, crowding rules).
export function stickmanSvgFor(ctx, scene, i, { width, height }) {
  const palettes = [
    ['#f4e9d6', '#e0c9a6', '#c9a566'], ['#e8f0e4', '#c7d9c0', '#a4b98f'],
    ['#f0e4ec', '#dcc4d6', '#c9a0ba'], ['#e4ecf0', '#c0d0d9', '#93aab8']
  ];
  const pal = palettes[i % palettes.length];
  const direction = directScene(scene, i);
  return buildSceneSvg({
    width, height,
    spec: {
      bg: [pal[0], pal[1]],
      ground: pal[2],
      cast: direction.cast,
      caption: scene.on_screen,
      kicker: direction.kicker
    }
  });
}

export function kineticSvgFor(ctx, scene, i, { width, height }) {
  const words = String(scene.narration || '').split(/\s+/).filter(Boolean);
  const word = (scene.on_screen || words.slice(0, 2).join(' ') || '...').toUpperCase();
  return buildKineticSvg({ width, height, word, phrase: words.slice(0, 6).join(' '), progress: 0.5 });
}

export function processSvgFor(ctx, scene, i, { width, height }) {
  const palettes = [
    ['#1c180d', '#35322d', '#ccff00'], ['#0f1512', '#1d2b25', '#8fd48a'],
    ['#170f14', '#2b1d2b', '#e0a531'], ['#10141c', '#1d2733', '#7ab5d4']
  ];
  const pal = palettes[i % palettes.length];
  return buildProcessSvg({ width, height, stage: i, palette: pal });
}

export function ambientSvgFor(ctx, scene, i, { width, height }) {
  const palettes = [
    ['#2b2119', '#110e08', '#4d4a46'], ['#1d2b25', '#0f1512', '#35322d'], ['#2b1d1d', '#170f0f', '#4d3a3a']
  ];
  return buildAmbientSvg({ width, height, palette: palettes[i % palettes.length], seed: i });
}

export function escapeHtml(s) {
  return String(s)
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

// b-roll stock search (engine feature): real related video clips per scene.
// Pexels videos when an image/stock provider with a key is configured,
// Wikimedia Commons otherwise (keyless), procedural fallback last.
export async function searchBroll({ scene, i, aspectRatio, outDir, pexelsProvider }) {
  const query = brollQueryFor(scene);
  const ratio = aspectRatio || '16:9';

  // 1) Pexels videos (needs a key on the stock provider)
  if (pexelsProvider?.secret) {
    try {
      return await pexelsVideo({ query, ratio, outDir, secret: pexelsProvider.secret, i });
    } catch (e) {
      // fall through to wikimedia
      void e;
    }
  }

  // 2) Wikimedia Commons (keyless, CC media)
  try {
    return await wikimediaVideo({ query, ratio, outDir, i });
  } catch (e) {
    void e;
  }

  return null;
}

function brollQueryFor(scene) {
  const words = String(scene.narration || '').split(/\s+/).filter(w => w.length > 4);
  return words.slice(0, 3).join(' ').toLowerCase() || String(scene.on_screen || '').toLowerCase() || 'abstract';
}

async function pexelsVideo({ query, ratio, outDir, secret, i }) {
  const orientation = ratio === '9:16' ? 'portrait' : 'landscape';
  const res = await fetch(`https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&per_page=5&orientation=${orientation}`, {
    headers: { authorization: secret }
  });
  if (!res.ok) throw new Error(`pexels videos ${res.status}`);
  const data = await res.json();
  const hit = (data.videos || [])[0];
  if (!hit) throw new Error('no pexels video results');
  const file = (hit.video_files || []).filter(f => f.file_type === 'video/mp4')
    .sort((a, b) => (a.width || 0) - (b.width || 0)).find(f => (f.width || 0) >= 640)
    || (hit.video_files || [])[0];
  if (!file?.link) throw new Error('no playable pexels file');
  const out = path.join(outDir, `broll_${String(i).padStart(3, '0')}.mp4`);
  await downloadTo(file.link, out);
  return { path: out, license: 'Pexels License (free)', credit: hit.user?.name || '', source: hit.url, stock: true, kind: 'video' };
}

async function wikimediaVideo({ query, ratio, outDir, i }) {
  const params = new URLSearchParams({
    action: 'query', format: 'json', generator: 'search',
    gsrsearch: `filetype:video ${query}`, gsrnamespace: '6', gsrlimit: '10',
    prop: 'imageinfo', iiprop: 'url|mime|size', iiurlwidth: ''
  });
  const res = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`, {
    headers: { 'user-agent': 'content-creation-agent/3.0 (studio demo)' }
  });
  if (!res.ok) throw new Error(`commons ${res.status}`);
  const data = await res.json();
  const pages = Object.values(data.query?.pages || {});
  const playable = pages.find(p => (p.imageinfo?.[0]?.mime || '').startsWith('video/'));
  const info = playable?.imageinfo?.[0];
  if (!info?.url) throw new Error('no commons video results');
  const out = path.join(outDir, `broll_${String(i).padStart(3, '0')}.webm`);
  await downloadTo(info.url, out);
  return {
    path: out, license: 'Wikimedia Commons — check the file page for the specific license',
    credit: playable.title, source: info.descriptionurl || info.url, stock: true, kind: 'video'
  };
}

async function downloadTo(url, out) {
  const res = await fetch(url, { signal: AbortSignal.timeout(45_000) });
  if (!res.ok) throw new Error(`download ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength < 10_000) throw new Error('download too small / empty');
  fs.writeFileSync(out, buf);
  return out;
}
