import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { one, query } from '../../db/pool.mjs';
import { id as genId } from '../../db/ids.mjs';
import { config } from '../../config.mjs';
import { mediaUrl } from '../../media/storage.mjs';
import { audit } from '../audit/service.mjs';

// Clip Studio service (user call): paste a YouTube link → the video and its
// subtitles are fetched with yt-dlp, the transcript is analyzed for the most
// clip-worthy moments, and MULTIPLE clips are cut with FFmpeg. Strategies
// distilled from mutonby/openshorts and Sangeok/ApcH (subtitle-driven moment
// detection) plus WyattBlue/auto-editor (cut on real speech boundaries).

const BIN = {
  ytdlp: process.env.YTDLP_BIN || findBin('yt-dlp'),
  ffmpeg: process.env.FFMPEG_BIN || findBin('ffmpeg'),
  ffprobe: process.env.FFPROBE_BIN || findBin('ffprobe')
};

// YouTube bot-checks datacenter IPs ("Sign in to confirm you're not a bot").
// The standard fix (yt-dlp FAQ): export cookies.txt from a logged-in browser
// and drop it at DATA_DIR/yt-cookies.txt — the service picks it up here.
function ytCookiesArgs() {
  const cookieFile = path.join(config.dataDir, 'yt-cookies.txt');
  try {
    fs.accessSync(cookieFile, fs.constants.R_OK);
    return ['--cookies', cookieFile];
  } catch {
    return [];
  }
}

// ── cookies.txt management (QA round 2) ────────────────────────────────────
// The import already picks up data/yt-cookies.txt automatically (above); these
// give the UI an upload control + status readout instead of asking people to
// move files with a shell.
export function cookiesStatus() {
  const cookieFile = path.join(config.dataDir, 'yt-cookies.txt');
  try {
    const st = fs.statSync(cookieFile);
    if (!st.isFile() || st.size === 0) return { present: false };
    return { present: true, sizeBytes: st.size, updatedAt: st.mtime.toISOString() };
  } catch {
    return { present: false };
  }
}

export function saveCookies(buffer) {
  const text = String(buffer || '');
  if (!/#\s*Netscape|youtube/i.test(text.slice(0, 4096))) {
    const e = new Error('that does not look like a cookies.txt export (Netscape format, exported from a logged-in browser)');
    e.status = 422;
    throw e;
  }
  const cookieFile = path.join(config.dataDir, 'yt-cookies.txt');
  fs.mkdirSync(path.dirname(cookieFile), { recursive: true });
  fs.writeFileSync(cookieFile, buffer);
  return cookiesStatus();
}

export function clearCookies() {
  fs.rmSync(path.join(config.dataDir, 'yt-cookies.txt'), { force: true });
  return { present: false };
}

function botCheckError(stderr) {
  return /Sign in to confirm|not a bot|cookies-from-browser|HTTP Error 429|Too Many Requests/i.test(String(stderr || ''));
}

function findBin(name) {
  const candidates = [
    `/home/z/.venv/bin/${name}`,
    `/usr/local/bin/${name}`,
    `/usr/bin/${name}`
  ];
  for (const c of candidates) {
    try { fs.accessSync(c, fs.constants.X_OK); return c; } catch { /* keep looking */ }
  }
  return name; // fall back to PATH
}

function run(bin, args, { timeoutMs = 15 * 60_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let killed = false;
    const timer = setTimeout(() => { killed = true; child.kill('SIGKILL'); }, timeoutMs);
    let err = '';
    child.stderr.on('data', d => { err += String(d); if (err.length > 4000) err = err.slice(-4000); });
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => {
      clearTimeout(timer);
      if (killed) return reject(new Error(`${path.basename(bin)} timed out`));
      if (code !== 0) {
        if (botCheckError(err)) {
          const e = new Error('YouTube asked this server to prove it is not a bot (datacenter IP). Drop a cookies.txt export at data/yt-cookies.txt (from a logged-in browser) and retry, or paste a link from another platform. From a home IP this usually just works.');
          e.status = 429;
          return reject(e);
        }
        return reject(new Error(`${path.basename(bin)} failed: ${err.slice(-400)}`));
      }
      resolve(true);
    });
  });
}

function runJson(bin, args, timeoutMs = 60_000) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) {
        if (botCheckError(err)) return reject(new Error('youtube bot check (429)'));
        return reject(new Error(`${path.basename(bin)} failed: ${err.slice(-300)}`));
      }
      try { resolve(JSON.parse(out)); } catch (e) { reject(e); }
    });
  });
}

export function parseYouTubeUrl(url) {
  const patterns = [
    /(?:youtube\.com\/watch\?[^ ]*v=)([\w-]{6,})/i,
    /(?:youtu\.be\/)([\w-]{6,})/i,
    /(?:youtube\.com\/shorts\/)([\w-]{6,})/i,
    /(?:youtube\.com\/live\/)([\w-]{6,})/i
  ];
  for (const p of patterns) {
    const m = String(url || '').match(p);
    if (m) return m[1];
  }
  if (/^https?:\/\/[^ ]+$/i.test(String(url || '').trim())) return 'direct';
  return null;
}

// ── VTT parsing ────────────────────────────────────────────────────────────

export function parseVtt(vttText) {
  const cues = [];
  const lines = String(vttText).replace(/\r/g, '').split('\n');
  let i = 0;
  const ts = s => {
    const m = s.match(/(?:(\d+):)?(\d{2}):(\d{2})[.,](\d{3})/);
    if (!m) return null;
    return (m[1] ? Number(m[1]) * 3600 : 0) + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000;
  };
  while (i < lines.length) {
    const line = lines[i];
    const m = line.match(/^(\d{2}:\d{2}[\d:.,]+?)\s+-->\s+(\d{2}:\d{2}[\d:.,]+)/);
    if (m) {
      const start = ts(m[1]);
      const end = ts(m[2]);
      let text = '';
      i++;
      while (i < lines.length && lines[i].trim() !== '' && !/^WEBVTT|^NOTE|^\d+$|-->/.test(lines[i])) {
        text += (text ? ' ' : '') + lines[i].trim();
        i++;
      }
      text = text.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      if (start != null && end != null && text && !/^\[.*\]$/.test(text)) {
        cues.push({ start, end, text });
      }
    } else {
      i++;
    }
  }
  return cues;
}

// ── Transcript analysis ─────────────────────────────────────────────────────

const HOOK_WORDS = new Set([
  'crazy', 'insane', 'actually', 'literally', 'secret', 'nobody', 'never',
  'always', 'huge', 'massive', 'incredible', 'unbelievable', 'shocking',
  'worst', 'best', 'biggest', 'mistake', 'problem', 'truth', 'money',
  'million', 'billion', 'percent', 'free', 'why', 'how', 'what',
  'remember', 'listen', 'look', 'imagine', 'believe', 'realize',
  'discovered', 'revealed', 'explained', 'changed', 'everything'
]);

function scoreSentence(sent) {
  const words = sent.text.toLowerCase().match(/[a-z']+/g) || [];
  if (!words.length) return 0;
  let score = 0;
  const wps = words.length / Math.max(1, sent.end - sent.start);
  score += Math.min(2.5, wps / 1.2);
  let hooks = 0;
  for (const w of words) if (HOOK_WORDS.has(w)) hooks++;
  score += Math.min(3, hooks * 0.6);
  if (/\?/.test(sent.text)) score += 1.2;
  const nums = (sent.text.match(/\b\d[\d,.]*\b/g) || []).length;
  score += Math.min(2, nums * 0.8);
  if (/\[(laughs?|laughter|applause)/i.test(sent.raw || '')) score += 1.5;
  if (/\bi (was|had|thought|said|went|realized)|we (were|found)\b/i.test(sent.text)) score += 0.8;
  return score;
}

function buildSentences(cues) {
  const sentences = [];
  let cur = null;
  for (const c of cues) {
    if (!cur) cur = { start: c.start, end: c.end, text: c.text, raw: c.text };
    else {
      cur.end = c.end;
      cur.text += ' ' + c.text;
      cur.raw += ' ' + c.text;
    }
    const endsSentence = /[.!?]["')\]]?\s*$/.test(c.text) || (cur.text.length > 220);
    if (endsSentence) {
      sentences.push(cur);
      cur = null;
    }
  }
  if (cur) sentences.push(cur);
  return sentences;
}

export function pickClipWindows({ sentences, totalDuration, count, minDuration, maxDuration }) {
  const windows = [];
  for (let i = 0; i < sentences.length; i++) {
    let j = i;
    const startTime = sentences[i].start;
    let s = 0;
    while (j < sentences.length) {
      const dur = sentences[j].end - startTime;
      if (dur > maxDuration) break;
      s += scoreSentence(sentences[j]);
      if (dur >= minDuration) {
        const pos = startTime / Math.max(1, totalDuration);
        const positionBoost = pos < 0.04 ? -1.5 : pos > 0.94 ? -1.5 : 0.4;
        windows.push({
          start: startTime,
          end: sentences[j].end,
          score: s / Math.sqrt(dur / minDuration || 1) + positionBoost,
          text: sentences.slice(i, j + 1).map(x => x.text).join(' ')
        });
      }
      j++;
    }
  }
  windows.sort((a, b) => b.score - a.score);
  const chosen = [];
  for (const w of windows) {
    if (chosen.length >= count) break;
    const overlaps = chosen.some(c => !(w.end + 1 <= c.start || w.start >= c.end - 1));
    if (!overlaps) chosen.push(w);
  }
  return chosen;
}

// ── FFmpeg cutting ──────────────────────────────────────────────────────────

function cutClip({ source, start, end, out, vertical }) {
  const args = ['-y', '-ss', String(Math.max(0, start - 0.15)), '-to', String(end + 0.2), '-i', source];
  if (vertical) {
    args.push(
      '-filter_complex',
      'split=2[bg][fg];[bg]scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,boxblur=18:2,eq=brightness=-0.05[bgb];[fg]scale=720:1280:force_original_aspect_ratio=decrease[fgs];[bgb][fgs]overlay=(W-w)/2:(H-h)/2',
      '-r', '30'
    );
  } else {
    args.push('-r', '30');
  }
  args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', out);
  return run(BIN.ffmpeg, args, { timeoutMs: 10 * 60_000 });
}

function extractThumbnail({ source, at, out }) {
  return run(BIN.ffmpeg, [
    '-y', '-ss', String(at), '-i', source, '-frames:v', '1', '-vf', 'scale=360:-2', out
  ], { timeoutMs: 60_000 });
}

// ── Import job ──────────────────────────────────────────────────────────────

// progress stages the UI can render while a job runs (QA round 2: the bare
// "extracting…" chip gave no sense of where the job actually was)
const STAGES = {
  queued: 'queued',
  meta: 'fetching video info',
  subs: 'reading subtitles',
  download: 'downloading video',
  probe: 'probing uploaded file',
  analyse: 'scoring moments',
  cut: 'cutting clips',
  done: 'done'
};

async function setStage(importId, stage) {
  await query({ text: `UPDATE source_imports SET stage=$2 WHERE id=$1`, values: [importId, stage] });
}

export async function createImport({ url, count = 5, minDuration = 15, maxDuration = 60, variant = 'source' }, { userId, ip } = {}) {
  const videoId = parseYouTubeUrl(url);
  if (!videoId) { const e = new Error('provide a valid YouTube (or direct media) link'); e.status = 400; throw e; }
  const importId = genId('imp');
  await query({
    text: `INSERT INTO source_imports (id, source_url, video_id, status, stage, options) VALUES ($1,$2,$3,'processing','queued',$4)`,
    values: [importId, String(url).slice(0, 500), videoId, JSON.stringify({ count, minDuration, maxDuration, variant })]
  });
  await audit({ userId, action: 'clips.import', targetType: 'source_import', targetId: importId, ip });
  runImportJob(importId, { url, count, minDuration, maxDuration, variant }).catch(async e => {
    await query({ text: `UPDATE source_imports SET status='failed', error=$2 WHERE id=$1`,
      values: [importId, String(e.message).slice(0, 400)] });
  });
  return { id: importId, status: 'processing' };
}

// Direct video upload fallback (QA round 2): when YouTube bot-checks the
// server IP, a local file skips yt-dlp entirely — no subtitles either, so
// evenly spaced clips replace transcript-scored ones.
export async function createUploadImport({ filename, buffer, count = 5, minDuration = 15, maxDuration = 60, variant = 'source' }, { userId, ip } = {}) {
  if (!buffer || !buffer.length) { const e = new Error('empty upload'); e.status = 400; throw e; }
  const importId = genId('imp');
  const dir = path.join(config.dataDir, 'media', 'sources', importId);
  fs.mkdirSync(dir, { recursive: true });
  const safeName = String(filename || 'upload.mp4').replace(/[^\w.-]+/g, '_').slice(-80) || 'upload.mp4';
  const localFile = path.join(dir, safeName);
  fs.writeFileSync(localFile, buffer);
  await query({
    text: `INSERT INTO source_imports (id, source_url, video_id, status, stage, options, source_type) VALUES ($1,$2,$3,'processing','queued',$4,'upload')`,
    values: [importId, `upload: ${safeName}`, 'local', JSON.stringify({ count, minDuration, maxDuration, variant })]
  });
  await audit({ userId, action: 'clips.import.upload', targetType: 'source_import', targetId: importId, ip });
  runImportJob(importId, { url: null, localFile, count, minDuration, maxDuration, variant }).catch(async e => {
    await query({ text: `UPDATE source_imports SET status='failed', error=$2 WHERE id=$1`,
      values: [importId, String(e.message).slice(0, 400)] });
  });
  return { id: importId, status: 'processing' };
}

async function runImportJob(importId, opts) {
  const dir = path.join(config.dataDir, 'media', 'sources', importId);
  fs.mkdirSync(dir, { recursive: true });
  const base = path.join(dir, 'source');

  let sourcePath, duration = null, cues = [], lang = 'en', title;

  if (opts.localFile) {
    // uploaded file: ffprobe for duration, no subtitles (evenly spaced
    // clips come from the fallback path below), nothing to download
    await setStage(importId, 'probe');
    const probe = await runJson(BIN.ffprobe, [
      '-v', 'error', '-show_entries', 'format=duration', '-of', 'json', opts.localFile
    ]).catch(() => null);
    title = path.basename(opts.localFile);
    duration = Number(probe?.format?.duration) || null;
    sourcePath = opts.localFile;
    lang = 'local';
    await query({ text: `UPDATE source_imports SET title=$2, duration_seconds=$3 WHERE id=$1`,
      values: [importId, String(title).slice(0, 300), duration] });
  } else {
    await setStage(importId, 'meta');
    const meta = await runJson(BIN.ytdlp, [
      '--no-playlist', '--skip-download', '--dump-json', '--no-warnings',
      ...ytCookiesArgs(),
      '-f', 'bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/best[height<=720][ext=mp4]/best[ext=mp4]/best',
      opts.url
    ]).catch(() => null);
    title = meta?.title || 'source video';
    duration = meta?.duration || null;
    const channelName = meta?.channel || meta?.uploader || null;
    await query({ text: `UPDATE source_imports SET title=$2, duration_seconds=$3, channel_name=$4 WHERE id=$1`,
      values: [importId, String(title).slice(0, 300), duration, channelName] });

    await setStage(importId, 'subs');
    const subOut = path.join(dir, 'subs');
    fs.mkdirSync(subOut, { recursive: true });
    await run(BIN.ytdlp, [
      '--no-playlist', '--skip-download', '--no-warnings',
      ...ytCookiesArgs(),
      '--write-auto-subs', '--write-subs', '--sub-langs', 'en.*,en',
      '--sub-format', 'vtt/srt/best', '--convert-subs', 'vtt',
      '-o', path.join(subOut, 'subs.%(ext)s'),
      opts.url
    ], { timeoutMs: 5 * 60_000 }).catch(e => { throw e; });
    let vttFile = fs.readdirSync(subOut).find(f => f.endsWith('.vtt') || f.endsWith('.srt'));
    if (!vttFile) { const e = new Error('no subtitles available for this video (try one with captions enabled)'); e.status = 422; throw e; }
    cues = parseVtt(fs.readFileSync(path.join(subOut, vttFile), 'utf8'));
    if (!cues.length) { const e = new Error('subtitle track was empty'); e.status = 422; throw e; }
    lang = vttFile.match(/\.([a-z-]+)\.(vtt|srt)$/)?.[1] || 'en';

    await setStage(importId, 'download');
    await run(BIN.ytdlp, [
      '--no-playlist', '--no-warnings',
      ...ytCookiesArgs(),
      '-f', 'bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/best[height<=720][ext=mp4]/best[ext=mp4]/best',
      '--merge-output-format', 'mp4',
      '-o', `${base}.%(ext)s`,
      opts.url
    ], { timeoutMs: 15 * 60_000 });
    const source = fs.readdirSync(dir).find(f => f.startsWith('source.'));
    if (!source) { const e = new Error('could not download the video'); e.status = 422; throw e; }
    sourcePath = path.join(dir, source);
  }

  const realDuration = duration || (cues.length ? cues[cues.length - 1].end : 600);

  await setStage(importId, 'analyse');
  const sentences = buildSentences(cues);
  const windows = pickClipWindows({
    sentences,
    totalDuration: realDuration,
    count: Math.max(1, Math.min(10, opts.count)),
    minDuration: Math.max(5, opts.minDuration),
    maxDuration: Math.min(180, opts.maxDuration)
  });
  if (!windows.length) {
    const n = Math.max(1, Math.min(10, opts.count));
    for (let i = 0; i < n; i++) {
      const start = (realDuration / (n + 1)) * (i + 0.5);
      windows.push({ start, end: start + Math.min(60, (realDuration / (n + 1)) * 0.7), score: 0, text: '' });
    }
  }

  await setStage(importId, 'cut');
  const vertical = opts.variant === 'vertical';
  for (const w of windows) {
    const clipId = genId('clip');
    const clipPath = path.join(dir, `${clipId}.mp4`);
    const thumbPath = path.join(dir, `${clipId}.jpg`);
    await cutClip({ source: sourcePath, start: w.start, end: w.end, out: clipPath, vertical });
    await extractThumbnail({ source: sourcePath, at: w.start + 1, out: thumbPath }).catch(() => {});
    await query({
      text: `INSERT INTO source_clips (id, import_id, start_seconds, end_seconds, duration_seconds, score, hook_reason, transcript_text, variant, video_path, thumbnail_path)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      values: [clipId, importId, w.start, w.end, w.end - w.start,
        Number(w.score.toFixed(2)), reasonFor(w), String(w.text || '').slice(0, 2000),
        vertical ? 'vertical' : 'source', clipPath, fs.existsSync(thumbPath) ? thumbPath : null]
    });
  }

  await query({
    text: `UPDATE source_imports SET status='ready', completed_at=now(),
           duration_seconds=COALESCE(duration_seconds,$2), transcript_lang=$3 WHERE id=$1`,
    values: [importId, realDuration, lang]
  });
  await setStage(importId, 'done');
}

function reasonFor(w) {
  const t = String(w.text || '').toLowerCase();
  const bits = [];
  if (t.includes('?')) bits.push('question hook');
  if (/\d/.test(t)) bits.push('has figures');
  const hooks = (t.match(/[a-z']+/g) || []).filter(x => HOOK_WORDS.has(x));
  if (hooks.length) bits.push(`hooks: ${[...new Set(hooks)].slice(0, 4).join(', ')}`);
  if (!bits.length) bits.push('strong pacing');
  return bits.join(' · ');
}

// ── reads ──────────────────────────────────────────────────────────────────

export async function listImports() {
  const res = await query({
    text: `SELECT i.*, (SELECT COUNT(*)::int FROM source_clips WHERE import_id = i.id) AS clip_count
            FROM source_imports i ORDER BY i.created_at DESC LIMIT 50`
  });
  return res.rows;
}

export async function getImport(importId) {
  const imp = await one({ text: `SELECT * FROM source_imports WHERE id=$1`, values: [importId] });
  if (!imp) return null;
  const clipsRes = await query({
    text: `SELECT * FROM source_clips WHERE import_id=$1 ORDER BY score DESC`, values: [importId]
  });
  return {
    ...imp,
    clips: clipsRes.rows.map(c => ({
      ...c,
      video_url: c.video_path ? mediaUrl(c.video_path, { ttlMinutes: 240 }) : null,
      thumbnail_url: c.thumbnail_path ? mediaUrl(c.thumbnail_path, { ttlMinutes: 240 }) : null
    }))
  };
}

export async function deleteImport(importId) {
  const dir = path.join(config.dataDir, 'media', 'sources', importId);
  await query({ text: `DELETE FROM source_imports WHERE id=$1`, values: [importId] });
  fs.rmSync(dir, { recursive: true, force: true });
  return { ok: true };
}

export function clipsToolStatus() {
  const ok = {
    ytdlp: fs.existsSync(BIN.ytdlp),
    ffmpeg: fs.existsSync(BIN.ffmpeg)
  };
  return { ok: ok.ytdlp && ok.ffmpeg, ...ok };
}
