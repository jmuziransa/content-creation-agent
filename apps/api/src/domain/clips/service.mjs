import { spawn } from 'node:child_process';
import { lookup } from 'node:dns/promises';
import fs from 'node:fs';
import path from 'node:path';
import { one, query } from '../../db/pool.mjs';
import { id as genId } from '../../db/ids.mjs';
import { config } from '../../config.mjs';
import { mediaUrl } from '../../media/storage.mjs';
import { writeKineticAss } from '../../media/captions.mjs';
import { isPrivateIp } from '../../security/net.mjs';
import { audit } from '../audit/service.mjs';
import { enqueue, abort as abortQueued } from './queue.mjs';

// Clip Studio service (user call): paste a YouTube link → the video and its
// subtitles are fetched with yt-dlp, the transcript is analyzed for the most
// clip-worthy moments, and MULTIPLE clips are cut with FFmpeg. Strategies
// distilled from mutonby/openshorts and Sangeok/ApcH (subtitle-driven moment
// detection) plus WyattBlue/auto-editor (cut on real speech boundaries).
//
// Deep-audit pass (10 Dec 2026): channel-scoped queries, an allowlisted URL
// parser (no more SSRF), a serial job queue with cancellation, per-clip
// failure isolation, relative media paths, real binary probing, and a v2
// scorer (per-second density, own-distribution pace, intro/sign-off
// exclusion, timeline diversity).

export const BIN = {
  ytdlp: process.env.YTDLP_BIN || findBin('yt-dlp'),
  ffmpeg: process.env.FFMPEG_BIN || findBin('ffmpeg'),
  ffprobe: process.env.FFPROBE_BIN || findBin('ffprobe')
};

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

// ── URL parsing (audit CS-03) ────────────────────────────────────────────────
// Allowlist, not denylist: anything that is not a YouTube video/shorts/live
// link is rejected before yt-dlp ever sees it. The old parser returned a
// 'direct' fetch target for any http(s) string, which turned
// http://169.254.169.254/latest/meta-data/ into a valid import — SSRF against
// the server's own loopback and cloud metadata.

const YT_PATTERNS = [
  /^https?:\/\/(www\.|m\.|music\.)?youtube\.com\/watch\?[^#]*v=[\w-]{6,}/i,
  /^https?:\/\/youtu\.be\/[\w-]{6,}/i,
  /^https?:\/\/(www\.)?youtube\.com\/shorts\/[\w-]{6,}/i,
  /^https?:\/\/(www\.)?youtube\.com\/live\/[\w-]{6,}/i
];

export function parseYouTubeUrl(url) {
  const raw = String(url || '').trim();
  if (!raw) return null;
  const u = (() => { try { return new URL(raw); } catch { return null; } })();
  if (!u || !['http:', 'https:'].includes(u.protocol)) return null;
  if (!YT_PATTERNS.some(re => re.test(raw))) return null;
  const m =
    raw.match(/[?&]v=([\w-]{6,})/) ||
    raw.match(/youtu\.be\/([\w-]{6,})/) ||
    raw.match(/\/shorts\/([\w-]{6,})/) ||
    raw.match(/\/live\/([\w-]{6,})/);
  return m ? m[1] : null;
}

// Belt and braces for the day someone widens the allowlist: resolve the host
// and refuse private/link-local/metadata ranges before invoking yt-dlp.
// The address rules live in security/net.mjs — one list for every URL the
// server fetches on a user's behalf (clips, webhooks).
async function assertPublicHost(hostname) {
  let address;
  try { ({ address } = await lookup(hostname)); } catch {
    throw httpError(400, `could not resolve ${hostname}`);
  }
  if (isPrivateIp(address)) throw httpError(400, 'that host is not reachable from this server');
}

// ── cookies.txt management (QA round 2, hardened 10 Dec 2026) ───────────────
// The cookies.txt file is now per-channel (audit CS-04): a channel's YouTube
// credentials are isolated so a viewer in channel A cannot overwrite the
// owner's session for channel B. The global file is kept as a fallback for
// legacy imports that don't specify a channel (upload fallback).

function cookieFile(channelId) {
  if (!channelId) {
    // Legacy fallback: global cookies.txt for uploads without channel context
    return path.join(config.dataDir, 'yt-cookies.txt');
  }
  return path.join(config.dataDir, 'cookies', `${channelId}.txt`);
}

export function cookiesStatus(channelId) {
  try {
    const st = fs.statSync(cookieFile(channelId));
    if (!st.isFile() || st.size === 0) return { present: false };
    return { present: true, sizeBytes: st.size, updatedAt: st.mtime.toISOString() };
  } catch {
    return { present: false };
  }
}

export function saveCookies(buffer, channelId) {
  const text = String(buffer || '');
  if (!/#\s*Netscape|youtube/i.test(text.slice(0, 4096))) {
    throw httpError(422, 'that does not look like a cookies.txt export (Netscape format, exported from a logged-in browser)');
  }
  const file = cookieFile(channelId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buffer);
  return cookiesStatus(channelId);
}

export function clearCookies(channelId) {
  fs.rmSync(cookieFile(channelId), { force: true });
  return { present: false };
}

export function ytCookiesArgs(channelId) {
  try {
    fs.accessSync(cookieFile(channelId), fs.constants.R_OK);
    return ['--cookies', cookieFile(channelId)];
  } catch {
    return [];
  }
}

function botCheckError(stderr) {
  return /Sign in to confirm|not a bot|cookies-from-browser|HTTP Error 429|Too Many Requests/i.test(String(stderr || ''));
}

export function findBin(name) {
  const candidates = [`/home/z/.venv/bin/${name}`, `/usr/local/bin/${name}`, `/usr/bin/${name}`];
  for (const c of candidates) {
    try { fs.accessSync(c, fs.constants.X_OK); return c; } catch { /* keep looking */ }
  }
  return name; // fall back to PATH
}

// child process runner with timeout AND cancellation support (audit CS-07/08)
function run(bin, args, { timeoutMs = 15 * 60_000, signal, cwd } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], cwd });
    let timedOut = false, aborted = false;
    const onAbort = () => { aborted = true; child.kill('SIGKILL'); };
    if (signal) {
      if (signal.aborted) { child.kill('SIGKILL'); return reject(abortErr()); }
      signal.addEventListener('abort', onAbort, { once: true });
    }
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
    let err = '';
    child.stderr.on('data', d => { err += String(d); if (err.length > 4000) err = err.slice(-4000); });
    child.on('error', e => { clearTimeout(timer); if (signal) signal.removeEventListener('abort', onAbort); reject(e); });
    child.on('close', () => {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      if (aborted) return reject(abortErr());
      if (timedOut) return reject(new Error(`${path.basename(bin)} timed out`));
      resolve({ code: child.exitCode, stderr: err });
    });
  }).then(res => {
    if (!res || typeof res.code !== 'number') return true; // safety
    if (res.code === 0) return true;
    const err = res.stderr || '';
    if (botCheckError(err)) {
      throw httpError(429, 'YouTube asked this server to prove it is not a bot (datacenter IP). Drop a cookies.txt export at data/yt-cookies.txt (from a logged-in browser) and retry, or upload the video file directly. From a home IP this usually just works.');
    }
    throw new Error(`${path.basename(bin)} failed: ${err.slice(-400)}`);
  });
}

function abortErr() {
  const e = new Error('cancelled');
  e.cancelled = true;
  return e;
}

function runJson(bin, args, { timeoutMs = 60_000, signal } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const onAbort = () => child.kill('SIGKILL');
    if (signal) {
      if (signal.aborted) { child.kill('SIGKILL'); return reject(abortErr()); }
      signal.addEventListener('abort', onAbort, { once: true });
    }
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('error', e => { clearTimeout(timer); if (signal) signal.removeEventListener('abort', onAbort); reject(e); });
    child.on('close', code => {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      if (code !== 0) {
        if (botCheckError(err)) return reject(new Error('youtube bot check (429)'));
        return reject(new Error(`${path.basename(bin)} failed: ${err.slice(-300)}`));
      }
      try { resolve(JSON.parse(out)); } catch (e) { reject(e); }
    });
  });
}

// ── import options (audit CS-07) ───────────────────────────────────────────
// One validator shared by every entry point (URL route, upload route, CLI).
// Reject out-of-range values instead of silently clamping: a caller that
// asks for 60s min / 30s max used to get a ready import with zero clips and
// no explanation.

export function validateImportOptions(input = {}) {
  const clampInt = (v, lo, hi, dflt, name) => {
    if (v === undefined || v === null || v === '') return dflt;
    const n = Number(v);
    if (!Number.isFinite(n)) throw httpError(400, `${name} must be a number`);
    if (n < lo || n > hi) throw httpError(400, `${name} must be between ${lo} and ${hi}`);
    return Math.round(n);
  };
  const opts = {
    count: clampInt(input.count ?? input.count?.toString?.(), 1, 10, 5, 'count'),
    minDuration: clampInt(input.minDuration ?? input.min_duration, 5, 120, 15, 'min_duration'),
    maxDuration: clampInt(input.maxDuration ?? input.max_duration, 10, 180, 60, 'max_duration'),
    variant: input.variant === 'vertical' ? 'vertical' : 'source',
    burnCaptions: input.burnCaptions !== false
  };
  if (opts.minDuration >= opts.maxDuration) {
    throw httpError(400, 'min_duration must be smaller than max_duration');
  }
  return opts;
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

// ── word timings + sentence building (audit NF-03) ──────────────────────────
// Auto-captions carry no punctuation, so the old "concatenate cues until a
// [.!?] or 220 characters" rule turned every auto-captioned video into
// 40-second word blobs and cut clips mid-word. Words are distributed across
// the cue duration, then segments split on a real breath (gap), punctuation,
// or a hard 18-second cap.

export function wordsFromCues(cues) {
  const out = [];
  for (const c of cues) {
    const words = String(c.text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    if (!words.length) continue;
    const dur = Math.max(0.2, (c.end - c.start) / words.length);
    words.forEach((w, i) => out.push({ word: w, start: c.start + i * dur, end: c.start + (i + 1) * dur }));
  }
  return out;
}

export function segmentsFromWords(words, { pauseSec = 0.45, maxSec = 18 } = {}) {
  const out = [];
  let cur = null;
  const clean = w => String(w).replace(/[.,!?;:]+$/, '');
  for (const w of words) {
    if (!cur) { cur = { start: w.start, end: w.end, text: w.word, raw: w.word, words: [w] }; continue; }
    const gap = w.start - cur.end;
    const tooLong = w.end - cur.start > maxSec;
    const punctuated = /[.!?]$/.test(cur.text.trim());
    if (gap >= pauseSec || tooLong || punctuated) {
      out.push(cur);
      cur = { start: w.start, end: w.end, text: w.word, raw: w.word, words: [w] };
    } else {
      cur.end = w.end;
      cur.text += ' ' + w.word;
      cur.raw += ' ' + w.word;
      cur.words.push(w);
    }
  }
  if (cur) out.push(cur);
  return out.map(s => ({ ...s, text: s.text.replace(/\s+/g, ' ').trim(), lastWord: clean(s.words.at(-1)?.word || '') }));
}

export function buildSentences(cues) {
  return segmentsFromWords(wordsFromCues(cues));
}

// ── scoring v2 (audit §1.5) ─────────────────────────────────────────────────
// The old scorer: two of six terms sat at their ceiling for every window
// (why/how/what were "hook words"), longer windows always beat shorter ones
// (score grew ~sqrt(dur)), the intro was down-weighted by 1.5 rather than
// excluded, and everything scored twice per (i,j) pair. v2: score each
// segment once, z-score pace against the video's own distribution, keep
// content-word hooks + payoff markers only, exclude intro/sign-off windows
// outright, rank windows by per-second density with a 20–45s target band,
// and spread picks across the timeline (one per equal bucket).

const HOOK_WORDS = new Set([
  'crazy', 'insane', 'actually', 'literally', 'secret', 'nobody', 'never',
  'always', 'huge', 'massive', 'incredible', 'unbelievable', 'shocking',
  'worst', 'best', 'biggest', 'mistake', 'problem', 'truth', 'money',
  'million', 'billion', 'percent', 'free', 'remember', 'listen', 'imagine',
  'believe', 'realize', 'discovered', 'revealed', 'explained', 'changed',
  'everything', 'lost', 'cost', 'wrong'
  // deliberately NOT: why / how / what — three of the most frequent spoken
  // words; scoring them as "hooks" put the term at its ceiling everywhere
]);
const PAYOFF = /\b(that'?s (why|how|the)|here'?s the thing|the problem is|what happened was|it turns out)\b/i;
const INTRO = /^(hey |hi |hello |welcome back|in today'?s video|before we (start|begin)|so today|don'?t forget to (like|subscribe)|today we'?re going to)/i;
const SIGNOFF = /\b(thanks for watching|see you (next|in the)|subscribe|like and comment|link in the description)\b/i;

const INTRO_SECONDS = 20;   // absolute, not %-of-video: 4% of a 3h podcast
const SIGNOFF_SECONDS = 30; // is 7 minutes, of a 10-min video 24s

function wpmOf(text) {
  return (String(text).toLowerCase().match(/[a-z']+/g) || []).length;
}

export function scoreSentence(sent, ctx = {}) {
  const text = String(sent.text || '');
  const words = text.toLowerCase().match(/[a-z']+/g) || [];
  if (!words.length) return { total: 0, hooks: 0, pace: 0, question: 0, figures: 0, payoff: 0, firstPerson: 0, reaction: 0 };

  // pace: z-scored against the video's own distribution when available,
  // absolute words/sec otherwise (both discriminate; the old absolute cap
  // saturated at conversational speed and stopped discriminating entirely)
  let pace;
  if (Number.isFinite(ctx.paceZ)) pace = Math.max(-1.5, Math.min(1.5, ctx.paceZ)) * 1.2;
  else {
    const wps = words.length / Math.max(1, sent.end - sent.start);
    pace = Math.min(2.5, wps / 1.2);
  }

  let hooks = 0;
  for (const w of words) if (HOOK_WORDS.has(w)) hooks++;
  hooks = Math.min(3, hooks * 0.6);

  const question = /\?/.test(text) ? 1.2 : 0;
  const nums = (text.match(/\b\d[\d,.]*\b/g) || []).length;
  const figures = Math.min(2, nums * 0.8);
  const payoff = PAYOFF.test(text) ? 1.0 : 0;
  const firstPerson = /\bi (was|had|thought|said|went|realized)|we (were|found)\b/i.test(text) ? 0.8 : 0;
  const reaction = /\[(laughs?|laughter|applause)/i.test(sent.raw || '') ? 1.5 : 0;

  return { total: pace + hooks + question + figures + payoff + firstPerson + reaction, hooks, pace, question, figures, payoff, firstPerson, reaction };
}

export function pickClipWindowsWithMeta({ sentences, totalDuration, count, minDuration, maxDuration }) {
  const total = Math.max(1, totalDuration || (sentences.at(-1)?.end ?? 60));
  const n = Math.max(1, Math.min(10, count));
  if (!sentences.length) return { clips: [], requested: n, delivered: 0, shortfallReason: 'no transcript to analyse' };

  // score every segment ONCE, with the video's own pace distribution
  const wpsAll = sentences.map(s => wpmOf(s.text) / Math.max(1, s.end - s.start));
  const mean = wpsAll.reduce((a, b) => a + b, 0) / Math.max(1, wpsAll.length);
  const variance = wpsAll.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, wpsAll.length);
  const sd = Math.sqrt(variance) || 1;
  const scored = sentences.map((s, i) => {
    const paceZ = (wpsAll[i] - mean) / sd;
    return { ...s, breakdown: scoreSentence(s, { paceZ }) };
  });

  const isIntro = s => s.start < INTRO_SECONDS || INTRO.test(String(s.text || '').slice(0, 80));
  const isSignoff = s => s.end > total - SIGNOFF_SECONDS || SIGNOFF.test(String(s.text || ''));

  // candidate windows: extend from each segment start until maxDuration
  const candidates = [];
  for (let i = 0; i < scored.length; i++) {
    if (isIntro(scored[i])) continue;
    let sum = 0;
    const breakdownSum = { hooks: 0, pace: 0, question: 0, figures: 0, payoff: 0, firstPerson: 0, reaction: 0 };
    for (let j = i; j < scored.length; j++) {
      if (isSignoff(scored[j])) break;
      const dur = scored[j].end - scored[i].start;
      if (dur > maxDuration) break;
      sum += scored[j].breakdown.total;
      for (const k of Object.keys(breakdownSum)) breakdownSum[k] += scored[j].breakdown[k] ?? 0;
      if (dur >= minDuration) {
        // per-second density with a target-length band: a 60s window with the
        // same speech density no longer beats a 25s one by construction
        const TARGET = { lo: 20, hi: 45 };
        const lenPen = dur < TARGET.lo ? (TARGET.lo - dur) * 0.15 : dur > TARGET.hi ? (dur - TARGET.hi) * 0.10 : 0;
        const density = sum / Math.max(1, dur);
        candidates.push({
          start: scored[i].start,
          end: scored[j].end,
          endsClean: /[.!?]["')\]]?$/.test(scored[j].lastWord || scored[j].text || ''),
          score: density * 10 - lenPen,
          text: scored.slice(i, j + 1).map(x => x.text).join(' '),
          breakdown: {
            density: Number(density.toFixed(3)),
            length_penalty: Number(lenPen.toFixed(2)),
            segments: j - i + 1,
            ...Object.fromEntries(Object.entries(breakdownSum).map(([k, v]) => [k, Number(v.toFixed(2))]))
          }
        });
      }
    }
  }

  // diversity: one pick per equal bucket of the timeline (all five clips
  // coming from the same dense three minutes was the default outcome before)
  const buckets = new Map();
  for (const w of candidates) {
    const b = Math.min(n - 1, Math.floor(((w.start + w.end) / 2) / total * n));
    if (!buckets.has(b) || w.score > buckets.get(b).score) buckets.set(b, w);
  }
  const chosen = [];
  const overlaps = (w, c, tol) => !(w.end + tol <= c.start || w.start >= c.end - tol);
  for (const tol of [1, 3, 5]) {
    const pool = candidates.slice().sort((a, b) => b.score - a.score);
    for (const w of pool) {
      if (chosen.length >= n) break;
      if (chosen.includes(w)) continue;
      if (!chosen.some(c => overlaps(w, c, tol))) chosen.push(w);
    }
    if (chosen.length >= n) break;
  }
  chosen.sort((a, b) => b.score - a.score);

  const shortfallReason = chosen.length < n && candidates.length
    ? `only ${new Set(candidates.map(c => Math.floor(c.start))).size} non-overlapping spans of ${minDuration}s+ exist in this source`
    : (chosen.length < n ? `only ${candidates.length} candidate window(s) between ${minDuration}s and ${maxDuration}s exist in this source` : null);

  return { clips: chosen, requested: n, delivered: chosen.length, shortfallReason };
}

export function pickClipWindows(args) {
  return pickClipWindowsWithMeta(args).clips;
}

// deterministic clip titles (NF-21 lite): no provider needed, the top
// sentence of the window becomes the title and the opening words the hook
export function clipTitleFor(w) {
  const first = String(w.text || '').split(/(?<=[.!?])\s+/)[0] || String(w.text || '');
  const title = first.replace(/\s+/g, ' ').trim().slice(0, 60).replace(/[,;:\s]+$/, '');
  const hook = String(w.text || '').trim().split(/\s+/).slice(0, 8).join(' ');
  return { title: title || 'clip', hook: hook.slice(0, 90) };
}

// ── FFmpeg cutting ──────────────────────────────────────────────────────────

export function cutClip({ source, start, end, out, vertical, cwd }) {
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
  return run(BIN.ffmpeg, args, { timeoutMs: 10 * 60_000, cwd });
}

export function extractThumbnail({ source, at, out, cwd }) {
  return run(BIN.ffmpeg, [
    '-y', '-ss', String(at), '-i', source, '-frames:v', '1', '-vf', 'scale=360:-2', out
  ], { timeoutMs: 60_000, cwd });
}

// burned captions (NF-02): the ASS generators the long-form pipeline already
// uses, applied to the clip span. Proper subs get kinetic karaoke; auto-
// captions (no punctuation, coarse timing) get block captions instead.
export function burnCaptions({ clipPath, cues, start, end, cwd, base }) {
  const words = wordsFromCues(cues)
    .filter(w => w.start >= start - 0.05 && w.end <= end + 0.05)
    .map(w => ({ ...w, start: w.start - start, end: w.end - start, word: w.word.replace(/[.,;:]+$/, '') }))
    .filter(w => w.end > 0 && w.word);
  if (words.length < 3) return Promise.resolve(false);
  const punctuated = words.some(w => /[.!?]$/.test(w.word));
  const ass = punctuated
    ? writeKineticAss({ events: words, width: 720, height: 1280, style: 'kinetic-pop' })
    : writeKineticAss({ events: words, width: 720, height: 1280, style: 'hardswap' });
  const assFile = `${base}_captions.ass`;
  fs.writeFileSync(path.join(cwd, assFile), ass);
  // cwd trick: a relative filter filename avoids every path-escaping trap
  return run(BIN.ffmpeg, [
    '-y', '-i', path.basename(clipPath), '-vf', `ass=${assFile}`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
    '-c:a', 'copy', '-movflags', '+faststart', `${base}_captioned.mp4`
  ], { timeoutMs: 5 * 60_000, cwd }).then(() => {
    fs.renameSync(path.join(cwd, `${base}_captioned.mp4`), clipPath);
    return true;
  });
}

// ── import job ──────────────────────────────────────────────────────────────

async function setStage(importId, stage) {
  await query({ text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ source_imports SET stage=$2 WHERE id=$1`, values: [importId, stage] });
}

// channel-scoped read (audit CS-01): every query filters by channel_id, and
// a row from another channel is a 404 — a 403 would confirm the id exists.
async function getImportRow(importId, channelId) {
  return one({ text: `SELECT * FROM source_imports WHERE id=$1 AND channel_id=$2`, values: [importId, channelId] });
}

async function requireChannel(channelId) {
  if (!channelId) throw httpError(400, 'channelId is required — Clip Studio is channel-scoped');
  const ch = await one({ text: `SELECT id FROM channels WHERE id=$1`, values: [channelId] });
  if (!ch) throw httpError(404, 'channel not found');
  return ch;
}

export async function createImport({ url, channelId, options = {} }, { userId, ip } = {}) {
  const videoId = parseYouTubeUrl(url);
  if (!videoId) throw httpError(400, 'paste a YouTube link (video, shorts or live) — other sources must be uploaded as a file');
  await requireChannel(channelId);
  const opts = validateImportOptions(options);
  const importId = genId('imp');
  await query({
    text: `INSERT INTO source_imports (id, channel_id, created_by, source_url, video_id, status, stage, options)
           VALUES ($1,$2,$3,$4,$5,'queued','queued',$6)`,
    values: [importId, channelId, userId || null, String(url).slice(0, 500), videoId, JSON.stringify(opts)]
  });
  await audit({ userId, channelId, action: 'clips.import', targetType: 'source_import', targetId: importId, ip });
  startImportJob(importId, channelId, { url, ...opts });
  return { id: importId, status: 'queued' };
}

// Direct video upload fallback (QA round 2): when YouTube bot-checks the
// server IP, a local file skips yt-dlp entirely — no subtitles either, so
// evenly spaced clips replace transcript-scored ones.
// Accepts either an in-memory buffer (small files, tests) or a filePath the
// streaming route already landed on disk (audit CS-05 — no 800MB heap hits).
export async function createUploadImport({ channelId, filename, originalName, buffer, filePath, options = {} }, { userId, ip } = {}) {
  await requireChannel(channelId);
  const opts = validateImportOptions(options);
  // streaming route: the file already sits in media/sources/<importId>/
  // own directory — take the id from it so the row id and the media dir match
  const importId = filePath
    ? path.basename(path.dirname(path.resolve(filePath)))
    : genId('imp');
  const dir = path.join(config.dataDir, 'media', 'sources', importId);
  fs.mkdirSync(dir, { recursive: true });

  let localFile;
  if (filePath) {
    localFile = filePath; // already inside <dir>, streamed by the route
  } else {
    if (!buffer || !buffer.length) throw httpError(400, 'empty upload');
    const safeName = String(filename || 'upload.mp4').replace(/[^\w.-]+/g, '_').slice(0, 80) || 'upload.mp4';
    localFile = path.join(dir, safeName);
    fs.writeFileSync(localFile, buffer);
  }

  await query({
    text: `INSERT INTO source_imports (id, channel_id, created_by, source_url, video_id, status, stage, options, source_type, original_name)
           VALUES ($1,$2,$3,$4,'local','queued','queued',$5,'upload',$6)`,
    values: [importId, channelId, userId || null, `upload: ${path.basename(localFile)}`, JSON.stringify(opts),
      String(originalName || filename || 'upload').replace(/[^\w .-]+/g, '_').slice(0, 120)]
  });
  await audit({ userId, channelId, action: 'clips.import.upload', targetType: 'source_import', targetId: importId, ip });
  startImportJob(importId, channelId, { localFile, ...opts });
  return { id: importId, status: 'queued' };
}

// queued through the serial import queue (audit CS-08): bounded concurrency,
// one AbortController per import, restart-safe statuses.
function startImportJob(importId, channelId, opts) {
  enqueue(importId, signal => runImportJob(importId, channelId, opts, signal)
    .catch(async e => {
      const error = String(e?.message || e).slice(0, 400);
      if (e?.cancelled || signal.aborted) {
        await query({ text: `UPDATE source_imports SET status='cancelled', stage='done', completed_at=now() WHERE id=$1 AND channel_id=$2`, values: [importId, channelId] });
      } else {
        await query({ text: `UPDATE source_imports SET status='failed', error=$2 WHERE id=$1 AND channel_id=$3`, values: [importId, error, channelId] });
      }
    }));
}

// A restart leaves queued/processing rows with no worker behind them — reap
// at boot so the UI never shows a spinner that will never move again.
export async function reapOrphanImports() {
  const res = await query({
    text: `UPDATE /* unscoped: boot-time reaper marks imports orphaned by a restart (CS-08) */ source_imports SET status='failed', error='interrupted by a server restart — retry the import',
           stage='done', completed_at=now()
            WHERE status IN ('queued','processing')`
  });
  return res.rowCount || 0;
}

async function runImportJob(importId, channelId, opts, signal) {
  const dir = path.join(config.dataDir, 'media', 'sources', importId);
  fs.mkdirSync(dir, { recursive: true });
  const base = path.join(dir, 'source');
  const throwIfAborted = () => { if (signal?.aborted) throw abortErr(); };

  let sourcePath, duration = null, cues = [], lang = 'en', title;

  if (opts.localFile) {
    await setStage(importId, 'probe');
    const probe = await runJson(BIN.ffprobe, [
      '-v', 'error', '-show_entries', 'format=duration', '-of', 'json', opts.localFile
    ], { signal }).catch(() => null);
    throwIfAborted();
    title = path.basename(opts.localFile);
    duration = Number(probe?.format?.duration) || null;
    sourcePath = opts.localFile;
    lang = 'local';
    await query({ text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ source_imports SET status='processing', title=$2, duration_seconds=$3 WHERE id=$1`, values: [importId, String(title).slice(0, 300), duration] });
  } else {
    await assertPublicHost(new URL(opts.url).hostname);
    await setStage(importId, 'meta');
    await query({ text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ source_imports SET status='processing' WHERE id=$1`, values: [importId] });
    const meta = await runJson(BIN.ytdlp, [
      '--no-playlist', '--skip-download', '--dump-json', '--no-warnings',
      ...ytCookiesArgs(channelId),
      '-f', 'bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/best[height<=720][ext=mp4]/best[ext=mp4]/best',
      opts.url
    ], { signal }).catch(() => null);
    throwIfAborted();
    title = meta?.title || 'source video';
    duration = meta?.duration || null;
    const channelName = meta?.channel || meta?.uploader || null;
    await query({ text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ source_imports SET title=$2, duration_seconds=$3, channel_name=$4 WHERE id=$1`,
      values: [importId, String(title).slice(0, 300), duration, channelName] });

    await setStage(importId, 'subs');
    const subOut = path.join(dir, 'subs');
    fs.mkdirSync(subOut, { recursive: true });
    await run(BIN.ytdlp, [
      '--no-playlist', '--skip-download', '--no-warnings',
      ...ytCookiesArgs(channelId),
      '--write-auto-subs', '--write-subs', '--sub-langs', 'en.*,en',
      '--sub-format', 'vtt/srt/best', '--convert-subs', 'vtt',
      '-o', path.join(subOut, 'subs.%(ext)s'),
      opts.url
    ], { timeoutMs: 5 * 60_000, signal });
    throwIfAborted();
    const vttFile = fs.readdirSync(subOut).find(f => f.endsWith('.vtt') || f.endsWith('.srt'));
    if (!vttFile) throw httpError(422, 'no subtitles available for this video (try one with captions enabled)');
    cues = parseVtt(fs.readFileSync(path.join(subOut, vttFile), 'utf8'));
    if (!cues.length) throw httpError(422, 'subtitle track was empty');
    lang = vttFile.match(/\.([a-z-]+)\.(vtt|srt)$/)?.[1] || 'en';

    await setStage(importId, 'download');
    await run(BIN.ytdlp, [
      '--no-playlist', '--no-warnings',
      ...ytCookiesArgs(channelId),
      '-f', 'bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/best[height<=720][ext=mp4]/best[ext=mp4]/best',
      '--merge-output-format', 'mp4',
      '-o', `${base}.%(ext)s`,
      opts.url
    ], { timeoutMs: 15 * 60_000, signal });
    throwIfAborted();
    const source = fs.readdirSync(dir).find(f => f.startsWith('source.'));
    if (!source) throw httpError(422, 'could not download the video');
    sourcePath = path.join(dir, source);
  }

  const realDuration = duration || (cues.length ? cues[cues.length - 1].end : 600);

  await setStage(importId, 'analyse');
  const sentences = buildSentences(cues);
  const picked = pickClipWindowsWithMeta({
    sentences,
    totalDuration: realDuration,
    count: opts.count,
    minDuration: opts.minDuration,
    maxDuration: opts.maxDuration
  });
  const windows = picked.clips;
  if (!windows.length) {
    // no subtitles (uploads) or nothing scored: evenly spaced fallback
    const n = Math.max(1, Math.min(10, opts.count));
    for (let i = 0; i < n; i++) {
      const start = (realDuration / (n + 1)) * (i + 0.5);
      windows.push({ start, end: start + Math.min(60, (realDuration / (n + 1)) * 0.7), score: 0, text: '' });
    }
  }

  // persist the full transcript once per import (NF-21): re-cutting with
  // different settings and transcript search no longer need a re-download
  if (cues.length) {
    await query({
      text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ source_imports SET transcript=$2 WHERE id=$1`,
      values: [importId, JSON.stringify({ cues: cues.slice(0, 4000), lang })]
    }).catch(() => { /* non-fatal */ });
  }

  await setStage(importId, 'cut');
  const vertical = opts.variant === 'vertical';
  const relDir = path.relative(config.dataDir, dir);
  let cut = 0, failed = 0;
  const clipsForProduction = []; // rows the clips-mode channel turns into reviewable productions
  for (const w of windows) {
    throwIfAborted();
    const clipId = genId('clip');
    try {
      await cutClip({ source: sourcePath, start: w.start, end: w.end, out: `${clipId}.mp4`, vertical, cwd: dir });
      const clipAbs = path.join(dir, `${clipId}.mp4`);
      let captionError = null;
      if (cues.length && opts.burnCaptions !== false) {
        // Step 4 (11 Dec 2026 round): a failed caption burn used to be
        // swallowed entirely (.catch(() => {})) — the clip shipped with no
        // captions while still looking successful. The failure is recorded
        // on the clip row now (and surfaces in QA for clips-mode
        // productions); the clip itself survives, honestly labelled.
        try {
          const burned = await burnCaptions({ clipPath: clipAbs, cues, start: w.start, end: w.end, cwd: dir, base: clipId });
          if (!burned) captionError = 'too few caption words in this span';
        } catch (e) {
          captionError = String(e?.message || e).slice(0, 200);
        }
      }
      const thumbRel = `${relDir}${path.sep}${clipId}.jpg`;
      await extractThumbnail({ source: sourcePath, at: w.start + 1, out: `${clipId}.jpg`, cwd: dir })
        .catch(() => {});
      const { title, hook } = clipTitleFor(w);
      await query({
        text: `INSERT INTO source_clips (id, import_id, start_seconds, end_seconds, duration_seconds, score, hook_reason,
                                        transcript_text, variant, video_path, thumbnail_path, title, hook_text, score_breakdown)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        values: [clipId, importId, w.start, w.end, w.end - w.start,
          Number(Number(w.score || 0).toFixed(2)), reasonFor(w), String(w.text || '').slice(0, 2000),
          vertical ? 'vertical' : 'source',
          `${relDir}${path.sep}${clipId}.mp4`, fs.existsSync(path.join(dir, `${clipId}.jpg`)) ? thumbRel : null,
          title, hook, w.breakdown ? JSON.stringify(w.breakdown) : null]
      });
      if (captionError) {
        await query({
          text: `UPDATE source_clips SET score_breakdown = jsonb_set(COALESCE(score_breakdown,'{}'::jsonb), '{captionError}', to_jsonb($2::text))
                 WHERE id=$1`,
          values: [clipId, captionError]
        }).catch(() => {});
      }
      clipsForProduction.push({
        id: clipId, title, hook, score: Number(Number(w.score || 0).toFixed(2)), reason: reasonFor(w),
        captionError, duration: w.end - w.start, text: String(w.text || '').slice(0, 2000)
      });
      cut++;
    } catch (e) {
      if (e?.cancelled || signal?.aborted) throw e;
      failed++; // one bad timestamp must not destroy the batch (audit CS-09)
    }
  }

  // honest end states: all-failed is failed, some-failed is partial
  if (cut === 0) {
    throw new Error(`no clips could be cut from this source${failed ? ` (${failed} attempts failed)` : ''}`);
  }
  const status = failed > 0 ? 'partial' : 'ready';
  await query({
    text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ source_imports SET status=$2, clip_failures=$3, completed_at=now(),
           duration_seconds=COALESCE(duration_seconds,$4), transcript_lang=$5 WHERE id=$1`,
    values: [importId, status, failed, realDuration, lang]
  });
  if (picked.shortfallReason && picked.delivered < picked.requested) {
    await query({ text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ source_imports SET error=$2 WHERE id=$1`,
      values: [importId, `delivered ${picked.delivered} of ${picked.requested} clips — ${picked.shortfallReason}`] })
      .catch(() => {});
  }
  await setStage(importId, 'done');

  // ── Clips MODE: every cut becomes a reviewable production ────────────
  // A channel locked in the 'clips' mode is a clipper, not a generator:
  // its whole output is this import pipeline, so the cuts flow straight
  // into the same review/approve/publish machinery the other modes use.
  // The trap this avoids: copying the cutting code into a harness while
  // still writing bare source_clips rows that nothing ever reviews.
  const ch = await one({ text: `SELECT mode_id FROM channels WHERE id=$1`, values: [channelId] });
  if (ch?.mode_id === 'clips') {
    const { createClipProductions } = await import('./clips-mode.mjs');
    await createClipProductions({ channelId, importId, clips: clipsForProduction,
      sourceTitle: title, sourceUrl: opts.url, lang });
  }
}

function reasonFor(w) {
  const t = String(w.text || '').toLowerCase();
  const bits = [];
  if (t.includes('?')) bits.push('question hook');
  if (/\d/.test(t)) bits.push('has figures');
  const hooks = (t.match(/[a-z']+/g) || []).filter(x => HOOK_WORDS.has(x));
  if (hooks.length) bits.push(`hooks: ${[...new Set(hooks)].slice(0, 4).join(', ')}`);
  if (PAYOFF.test(t)) bits.push('payoff line');
  if (!bits.length) bits.push('strong pacing');
  return bits.join(' · ');
}

// ── reads (all channel-scoped, audit CS-01) ───────────────────────────────

export async function listImports({ channelId } = {}) {
  if (!channelId) throw httpError(400, 'channelId is required');
  const res = await query({
    text: `SELECT i.*, (SELECT COUNT(*)::int FROM source_clips WHERE import_id = i.id) AS clip_count
            FROM source_imports i WHERE i.channel_id=$1 ORDER BY i.created_at DESC LIMIT 50`,
    values: [channelId]
  });
  return res.rows;
}

export async function getImport(importId, { channelId } = {}) {
  if (!channelId) throw httpError(400, 'channelId is required');
  const imp = await getImportRow(importId, channelId);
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

export async function deleteImport(importId, { channelId } = {}) {
  if (!channelId) throw httpError(400, 'channelId is required');
  // ownership first, DB rows before files (audit CS-02): an orphan file can
  // be swept, a row pointing at nothing is worse.
  const imp = await getImportRow(importId, channelId);
  if (!imp) throw httpError(404, 'import not found');
  const clips = await query({
    text: `SELECT video_path, thumbnail_path FROM source_clips WHERE import_id=$1`, values: [importId]
  });
  await query({ text: `DELETE FROM source_imports WHERE id=$1 AND channel_id=$2`, values: [importId, channelId] });

  // containment: only paths under data/media/sources may ever be removed,
  // whatever the row says
  const sourcesRoot = path.resolve(config.dataDir, 'media', 'sources');
  const safe = rel => {
    if (!rel) return null;
    const abs = path.resolve(config.dataDir, rel);
    const relToRoot = path.relative(sourcesRoot, abs);
    if (relToRoot.startsWith('..') || path.isAbsolute(relToRoot)) return null;
    return abs;
  };
  const targets = [
    ...clips.rows.flatMap(c => [safe(c.video_path), safe(c.thumbnail_path)])
  ].filter(Boolean);
  targets.push(path.join(sourcesRoot, importId)); // the import's own directory
  for (const p of new Set(targets)) {
    try { fs.rmSync(p, { force: true, recursive: true }); } catch { /* log, do not fail the request */ }
  }
  abortQueued(importId);
  return { ok: true };
}

// ── cancellation (audit CS-07) ─────────────────────────────────────────────

export async function cancelImport(importId, { channelId } = {}) {
  if (!channelId) throw httpError(400, 'channelId is required');
  const imp = await getImportRow(importId, channelId);
  if (!imp) throw httpError(404, 'import not found');
  if (!['queued', 'processing'].includes(imp.status)) throw httpError(409, 'this import is not running');
  abortQueued(importId); // the job's catch flips the row to 'cancelled'
  return { ok: true, status: 'cancelling' };
}

// ── tool status (audit CS-11) ────────────────────────────────────────────────
// Probe by running the binary (existsSync passed for stale binaries and for
// directories named ffmpeg), cached for a minute. A missing yt-dlp does not
// kill the feature — uploads still work — so the statuses are separate.

let toolCache = null;
export async function clipsToolStatus(channelId) {
  if (toolCache && Date.now() - toolCache.at < 60_000) return toolCache.value;
  const probe = async (bin, args) => {
    try {
      await run(bin, args, { timeoutMs: 15_000 });
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: String(e.message || e).slice(0, 200) };
    }
  };
  const [ytdlp, ffmpeg] = await Promise.all([
    probe(BIN.ytdlp, ['--version']),
    probe(BIN.ffmpeg, ['-version'])
  ]);
  const value = {
    ok: ytdlp.ok && ffmpeg.ok,
    ytdlp, ffmpeg,
    egressNote: ytdlp.ok ? null : 'yt-dlp missing — URL imports disabled, direct file uploads still work',
    cookies: cookiesStatus(channelId)
  };
  toolCache = { at: Date.now(), value };
  return value;
}
