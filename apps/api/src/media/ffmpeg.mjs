import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// FFmpeg media helpers. All rendering funnels through these so every mode
// produces a REAL mp4 (or fails honestly).
//
// This is a TOOL, not an engine: the engine classes live in
// src/engines/registry.mjs and the "is ffmpeg installed?" probe in
// src/engines/availability.mjs (audit BE-19 — the old `src/engines/`
// directory mixed tools and engines under one name).

export function runFfmpeg(args, { cwd } = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { cwd });
    let stderr = '';
    proc.stderr.on('data', d => { stderr += d; });
    proc.on('error', err => reject(new Error(`ffmpeg spawn failed: ${err.message}`)));
    proc.on('close', (code, signal) => {
      if (code === 0) resolve();
      else if (signal) reject(new Error(`ffmpeg killed by ${signal} (likely OOM): ${stderr.slice(-400)}`));
      else reject(new Error(`ffmpeg failed (${code}): ${stderr.slice(-400)}`));
    });
  });
}

export function ffprobeJson(file) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]);
    let out = '', err = '';
    proc.stdout.on('data', d => { out += d; });
    proc.stderr.on('data', d => { err += d; });
    proc.on('close', code => {
      if (code !== 0) return reject(new Error(`ffprobe failed: ${err.slice(-300)}`));
      try { resolve(JSON.parse(out)); } catch (e) { reject(e); }
    });
  });
}

export async function probeDuration(file) {
  const info = await ffprobeJson(file);
  return Number(info?.format?.duration || 0);
}

export async function probeResolution(file) {
  const info = await ffprobeJson(file);
  const v = (info?.streams || []).find(s => s.codec_type === 'video');
  return v ? { width: v.width, height: v.height } : null;
}

export async function hasAudioStream(file) {
  const info = await ffprobeJson(file);
  return (info?.streams || []).some(s => s.codec_type === 'audio');
}

export function resolutionFor(aspect) {
  // 720p-class output: 1080p encoding exceeded the sandbox memory budget
  // (x264 + zoompan peak near 2 GB RSS and get OOM-killed at finalize).
  switch (aspect) {
    case '9:16': return { width: 720, height: 1280 };
    case '1:1': return { width: 960, height: 960 };
    default: return { width: 1280, height: 720 };
  }
}

// ── Ken Burns segment: image + duration → motion video ──────────────────
export async function kenburnsSegment({ image, durationSeconds, width, height, out, transitionSeed = 0 }) {
  const fps = 30;
  const frames = Math.max(2, Math.round(durationSeconds * fps));
  // Vary zoom direction per scene index for visual rhythm
  const variants = [
    'zoom+1.3:on', 'zoom-1.3:on', 'zoom+1.15:on', 'zoom-1.15:on'
  ];
  const z = variants[transitionSeed % variants.length];
  await runFfmpeg([
    '-loop', '1', '-i', image,
    '-vf', `scale=${width * 2}:${height * 2},scale=iw/2:ih/2,zoompan=${z}:d=${frames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${width}x${height}:fps=${fps},format=yuv420p`,
    '-t', String(durationSeconds),
    '-r', String(fps),
    '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
    '-an', out
  ]);
}

// ── Static-image segment (fallback motion) ─────────────────────────────
export async function staticSegment({ image, durationSeconds, width, height, out }) {
  await runFfmpeg([
    '-loop', '1', '-i', image,
    '-vf', `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},format=yuv420p`,
    '-t', String(durationSeconds),
    '-r', '30',
    '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
    '-an', out
  ]);
}

// B-roll clip → scene segment: fills the aspect (scale+crop), loops short
// clips up to the scene duration, drops the clip's own audio (narration
// and the music bed are mixed later).
export async function clipSegment({ video, durationSeconds, width, height, out }) {
  await runFfmpeg([
    '-stream_loop', '-1', '-i', video,
    '-t', String(durationSeconds),
    '-vf', `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},fps=30,format=yuv420p`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
    '-an', out
  ]);
}

// ── Frames → video encode (for SVG-rendered frame sequences) ────────────
export async function encodeFrames({ framesDir, fps = 30, width, height, out, durationSeconds }) {
  const args = [
    '-framerate', String(fps),
    '-i', path.join(framesDir, 'frame_%05d.png'),
    '-s', `${width}x${height}`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
    '-an', out
  ];
  if (durationSeconds) args.splice(2, 0, '-t', String(durationSeconds));
  await runFfmpeg(args);
}

// ── Concat segments (hard cuts — exact scene timing for caption sync) ──
export async function concatSegments({ segmentFiles, out, _transitionSeconds = 0 }) {
  if (segmentFiles.length === 0) throw new Error('no segments to concat');
  if (segmentFiles.length === 1) {
    fs.copyFileSync(segmentFiles[0], out);
    return;
  }
  const listFile = out + '.concat.txt';
  fs.writeFileSync(listFile, segmentFiles.map(f => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'));
  try {
    await runFfmpeg(['-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', out]);
  } catch {
    // re-encode fallback if streams differ
    await runFfmpeg(['-f', 'concat', '-safe', '0', '-i', listFile,
      '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-an', out]);
  }
}

// ── Mix narration + optional music with auto-ducking + -14 LUFS ────────
export async function mixAudio({ narration, music, out, duckMusic = true, masterLufs = -14, padToSeconds = null }) {
  const pad = padToSeconds ? `,apad,atrim=0:${Math.ceil(padToSeconds)}` : '';
  if (!narration && !music) throw new Error('mixAudio: no audio inputs');
  if (narration && !music) {
    await runFfmpeg([
      '-i', narration,
      '-af', `loudnorm=I=${masterLufs}:TP=-1.5:LRA=11${pad}`,
      '-ar', '44100', '-ac', '2',
      '-c:a', 'aac', '-b:a', '192k', out
    ]);
    return;
  }
  if (!narration && music) {
    await runFfmpeg([
      '-i', music,
      '-af', `volume=0.9,loudnorm=I=${masterLufs}:TP=-1.5:LRA=11${pad}`,
      '-ar', '44100', '-ac', '2',
      '-c:a', 'aac', '-b:a', '192k', out
    ]);
    return;
  }
  const duck = duckMusic
    ? `[1:a]volume=0.35[bgm];[0:a][bgm]sidechaincompress=threshold=0.05:ratio=8:attack=5:release=300[ducked]`
    : `[0:a][1:a]amix=inputs=2:duration=longest[mix0]`;
  const chain = duckMusic
    ? `[ducked]loudnorm=I=${masterLufs}:TP=-1.5:LRA=11${pad}[aout]`
    : `[mix0]loudnorm=I=${masterLufs}:TP=-1.5:LRA=11${pad}[aout]`;
  await runFfmpeg([
    '-i', narration, '-i', music,
    '-filter_complex', `${duck};${chain}`,
    '-map', '[aout]',
    '-ar', '44100', '-ac', '2',
    '-c:a', 'aac', '-b:a', '192k', out
  ]);
}

// ── Mux video + audio, burn ASS captions ───────────────────────────────
// x264 knobs are memory-capped on purpose: the final re-encode of a
// 1080×1920 video with `medium` lookahead pushed RSS past 1.4 GB on
// small hosts and got the process OOM-killed (exit signal, no stderr).
// veryfast + short lookahead keeps quality for this content class at a
// fraction of the footprint and encodes faster.
export async function finalMux({ video, audio, assSubtitle, out, assFontsDir }) {
  const args = ['-i', video];
  const videoFilter = assSubtitle
    ? `ass='${assSubtitle.replace(/\\/g, '/')}'${assFontsDir ? ':fontsdir=\'' + assFontsDir.replace(/\\/g, '/') + '\'' : ''}`
    : null;
  if (audio) args.push('-i', audio);
  if (videoFilter) {
    args.push('-vf', videoFilter);
  }
  const mapArgs = ['-map', '0:v'];
  if (audio) mapArgs.push('-map', '1:a', '-shortest');
  args.push(...mapArgs);
  args.push(
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p',
    '-x264-params', 'rc-lookahead=12:ref=1:bframes=2',
    '-threads', '2',
    '-c:a', 'aac', '-b:a', '192k', '-ar', '44100', '-ac', '2',
    '-movflags', '+faststart',
    out
  );
  await runFfmpeg(args);
}

// ── Procedural background generators ($0-mode visuals) ─────────────────
export async function gradientBackground({ width, height, seconds, colors, out, motion = 'kenburns' }) {
  const [c1, c2] = colors;
  const geo = `${width}x${height}`;
  // `gradients` is a SOURCE filter (lavfi) — feed it as an input, never as a
  // -vf chain element (chaining it yields "0 inputs" on modern ffmpeg).
  const gradSrc = `gradients=s=${geo}:c0=${c1}:c1=${c2}:nb_colors=2:x0=0:y0=0:x1=${width}:y1=${height}:d=${seconds}:rate=30`;
  const noise = 'noise=alls=6:allf=t+u';
  const vf = motion === 'kenburns'
    ? `${noise},zoompan=z='min(zoom+0.0008,1.15)':d=1:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${geo}:fps=30,format=yuv420p`
    : `${noise},format=yuv420p`;
  try {
    await runFfmpeg([
      '-f', 'lavfi', '-i', gradSrc,
      '-vf', vf,
      '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
      '-t', String(seconds), '-an', out
    ]);
  } catch {
    // last resort: a plain color background — the pipeline must never die here
    await runFfmpeg([
      '-f', 'lavfi', '-i', `color=c=${c1}:s=${geo}:d=${seconds}:r=30`,
      '-vf', `${noise},format=yuv420p`,
      '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
      '-an', out
    ]).catch(() => {});
  }
}

// ── Thumbnail from a frame of the video ─────────────────────────────────
// By default the frame is grabbed at native resolution — the poster
// method from the animation kit: the cover IS a frame of the video, not a
// crop of it. (A fixed 1280x720 crop silently destroyed portrait videos.)
// Pass width/height only when a specific size is genuinely wanted.
export async function thumbnailFromVideo({ video, atSeconds = 1, out, width = null, height = null }) {
  const vf = width && height
    ? `scale=${width}:${height}:force_original_aspect_ratio=decrease`
    : null;
  await runFfmpeg([
    '-ss', String(atSeconds),
    '-i', video,
    '-frames:v', '1',
    ...(vf ? ['-vf', vf] : []),
    '-q:v', '2', out
  ]);
}

export async function safeDelete(file) {
  try { fs.rmSync(file, { force: true }); } catch { /* noop */ }
}

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function tmpRunDir(base, jobId) {
  const dir = path.join(base, 'runs', jobId);
  ensureDir(dir);
  return dir;
}
