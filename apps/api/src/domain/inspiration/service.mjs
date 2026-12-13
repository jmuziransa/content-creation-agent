import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { one, many, query } from '../../db/pool.mjs';
import { id as genId } from '../../db/ids.mjs';
import { config } from '../../config.mjs';
import { audit } from '../audit/service.mjs';

// Inspiration service (user call: "something like copying channels but we're
// not copying them — we're just getting ideas, reproducing everything they do
// but tuned to avoid copyright, for booming channels").
//
// What this does: paste a successful channel's URL → yt-dlp lists its recent
// videos (metadata only, no downloads) → the FORMULA is extracted (upload
// cadence, duration profile, title patterns, keyword clusters, what performed
// best) → briefs are generated that follow the SAME STRUCTURE re-targeted to
// the user's own niche with new wording. Structure and cadence are ideas, not
// copyrightable expression — briefs never reuse titles, scripts or phrasing.
// This is the CLONE-ANY-VIDEO workflow from SyedBahjat/claude-stickman-shorts
// generalized to channel level.

const BIN = { ytdlp: process.env.YTDLP_BIN || findBin('yt-dlp') };

function findBin(name) {
  for (const c of [`/home/z/.venv/bin/${name}`, '/usr/local/bin/name'.replace('name', name), `/usr/bin/${name}`]) {
    try { fs.accessSync(c, fs.constants.X_OK); return c; } catch { /* keep looking */ }
  }
  return name;
}

function ytCookiesArgs() {
  const cookieFile = path.join(config.dataDir, 'yt-cookies.txt');
  try {
    fs.accessSync(cookieFile, fs.constants.R_OK);
    return ['--cookies', cookieFile];
  } catch { return []; }
}

function botCheckError(stderr) {
  return /Sign in to confirm|not a bot|HTTP Error 429|Too Many Requests/i.test(String(stderr || ''));
}

export function inspirationToolStatus() {
  return {
    ytdlp: fs.existsSync(BIN.ytdlp) || BIN.ytdlp === 'yt-dlp',
    ready: true,
    note: 'Channel analysis reads public video metadata only (titles, durations, view counts, upload dates). Briefs follow the detected structure, never the content.'
  };
}

// ── URL handling ──────────────────────────────────────────────────────────

export function parseChannelUrl(input) {
  const raw = String(input || '').trim();
  if (!raw) return { error: 'channel URL required' };
  const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  let u;
  try { u = new URL(withProto); } catch { return { error: 'not a valid URL' }; }
  const host = u.hostname.replace(/^www\./, '');
  if (host !== 'youtube.com' && host !== 'm.youtube.com') {
    return { error: 'only YouTube channel links are supported for now (@handle, /channel/UC…, /c/name or /user/name URLs)' };
  }
  const m = u.pathname.match(/^\/(@[\w.-]+)(?:\/videos)?\/?$/)
    || u.pathname.match(/^\/channel\/(UC[\w-]+)(?:\/videos)?\/?$/)
    || u.pathname.match(/^\/(?:c|user)\/([\w.-]+)(?:\/videos)?\/?$/);
  if (!m) return { error: 'could not find a channel in that link — use a @handle, /channel/UC… or /c/name URL' };
  const kind = m[1].startsWith('@') ? 'handle' : m[1].startsWith('UC') ? 'id' : 'legacy';
  const videosUrl = kind === 'handle' ? `https://www.youtube.com/${m[1]}/videos`
    : kind === 'id' ? `https://www.youtube.com/channel/${m[1]}/videos`
      : `https://www.youtube.com/c/${m[1]}/videos`;
  return { kind, ref: m[1], videosUrl };
}

// ── fetch recent videos (metadata only) ───────────────────────────────────

function fetchChannelVideos(videosUrl, limit = 60) {
  return new Promise((resolve, reject) => {
    const args = [
      '--flat-playlist', '--dump-json', '--no-warnings',
      '--playlist-end', String(limit),
      '--extractor-args', 'youtubetab:approximate_metadata',
      ...ytCookiesArgs(),
      videosUrl
    ];
    const child = spawn(BIN.ytdlp, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 180_000);
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) {
        if (botCheckError(err)) {
          const e = new Error('YouTube asked this server to prove it is not a bot (datacenter IP). Drop a cookies.txt export at data/yt-cookies.txt and retry, or run from a home IP.');
          e.status = 429;
          return reject(e);
        }
        return reject(new Error(`yt-dlp failed: ${err.slice(-400)}`));
      }
      const videos = [];
      for (const line of out.split('\n')) {
        const t = line.trim();
        if (!t) continue;
        try {
          const v = JSON.parse(t);
          if (v && (v.id || v.title)) videos.push(v);
        } catch { /* skip partial lines */ }
      }
      resolve(videos);
    });
  });
}

// ── formula extraction ───────────────────────────────────────────────────

const STOPWORDS = new Set(('the a an and or but if while of to in on for with at by from as is are was were be been being this that these those you your it its his her they their we our i me my he she what which who whom how why when where do does did can could should would will just about more most than then them there here get got make made really very into out up down over under again once only other some such no nor not so too own same s t don now').split(' '));

function classifyTitle(title) {
  const t = String(title || '').trim();
  if (/^\d/.test(t) || /\b\d+\s+(things|ways|reasons|facts|tips|rules|mistakes|secrets|tricks|levels|stages|signs)\b/i.test(t)) return 'listicle';
  if (t.includes('?')) return 'question';
  if (/^how to\b/i.test(t)) return 'howto';
  if (/^i (tried|did|spent|built|survived|made)\b/i.test(t) || /^we (tried|did|spent|built|survived)\b/i.test(t)) return 'firstperson-challenge';
  if (/\bvs\.?\b|\bversus\b/i.test(t)) return 'comparison';
  if (/^(the|this) .*(secret|truth|reality|problem|trap|mistake|reason)\b/i.test(t)) return 'revealed-truth';
  if (/^(stop|never|always|why you should|don't)\b/i.test(t)) return 'warning';
  return 'statement';
}

function median(sorted) {
  if (!sorted.length) return 0;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export function extractFormula(videos) {
  const now = Date.now() / 1000;
  const rows = videos
    .map(v => ({
      title: String(v.title || ''),
      duration: Number(v.duration) || 0,
      views: Number(v.view_count) || 0,
      ts: Number(v.timestamp) || Number(v.release_timestamp) || 0
    }))
    .filter(v => v.title);

  if (rows.length < 3) throw new Error('only found ' + rows.length + ' videos — make sure the link points at a channel (not a single video)');

  const withTs = rows.filter(v => v.ts > 0);
  let cadence = null;
  if (withTs.length >= 4) {
    const span = (Math.max(...withTs.map(v => v.ts)) - Math.min(...withTs.map(v => v.ts))) / 604_800; // weeks
    cadence = span > 0.2 ? Math.round((withTs.length / span) * 10) / 10 : null;
  }

  const durations = rows.map(v => v.duration).filter(d => d > 0).sort((a, b) => a - b);
  const shorts = durations.filter(d => d <= 65).length;

  // title pattern stats
  const titles = rows.map(v => v.title);
  const pct = fn => Math.round((titles.filter(fn).length / titles.length) * 100);
  const words = titles.map(t => t.split(/\s+/).length);

  // keyword clusters: frequency × log(views) weight (stopword-filtered)
  const unigram = new Map(), bigram = new Map();
  for (const v of rows) {
    const toks = v.title.toLowerCase().replace(/[^\w\s']/g, ' ').split(/\s+/).filter(w => w.length > 2 && !STOPWORDS.has(w));
    const w = 1 + Math.log10(Math.max(v.views, 10));
    toks.forEach(t => unigram.set(t, (unigram.get(t) || 0) + w));
    for (let i = 0; i < toks.length - 1; i++) {
      const b = `${toks[i]} ${toks[i + 1]}`;
      bigram.set(b, (bigram.get(b) || 0) + w);
    }
  }
  const topKeywords = [...unigram.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k]) => k);
  const topBigrams = [...bigram.entries()].filter(([, c]) => c > 1).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k]) => k);

  // title formulas
  const formulas = {};
  for (const t of titles) {
    const c = classifyTitle(t);
    formulas[c] = (formulas[c] || 0) + 1;
  }
  const formulaPct = Object.fromEntries(
    Object.entries(formulas).map(([k, n]) => [k, Math.round((n / titles.length) * 100)]).sort((a, b) => b[1] - a[1])
  );
  const dominantFormula = Object.keys(formulaPct)[0] || 'statement';

  const topVideos = rows
    .filter(v => v.views > 0)
    .sort((a, b) => b.views - a.views)
    .slice(0, 6)
    .map(v => ({ title: v.title, views: v.views, durationSeconds: v.duration, weeksAgo: v.ts ? Math.round((now - v.ts) / 604_800) : null }));

  return {
    videoCount: rows.length,
    cadencePerWeek: cadence,
    durationProfile: {
      medianSeconds: median(durations),
      p25Seconds: durations.length ? durations[Math.floor(durations.length * 0.25)] : 0,
      p75Seconds: durations.length ? durations[Math.floor(durations.length * 0.75)] : 0,
      shortsSharePct: durations.length ? Math.round((shorts / durations.length) * 100) : null
    },
    titlePatterns: {
      withNumbersPct: pct(t => /\d/.test(t)),
      questionPct: pct(t => t.includes('?')),
      howtoPct: pct(t => /^how to/i.test(t)),
      bracketsPct: pct(t => /[[(]/.test(t)),
      allCapsPct: pct(t => /\b[A-Z]{4,}\b/.test(t)),
      avgTitleWords: Math.round((words.reduce((a, b) => a + b, 0) / words.length) * 10) / 10
    },
    dominantFormula,
    formulaMix: formulaPct,
    recurringTopics: topBigrams.length ? topBigrams : topKeywords.slice(0, 6),
    topKeywords,
    topVideos
  };
}

// ── brief generation (structure only, re-targeted) ────────────────────────

const NICHE_DEFAULT = 'your niche';

const TITLE_POOLS = {
  listicle: [
    n => `${pick([5, 7, 9])} ${n} rules everyone ignores until it's too late`,
    n => `${pick([3, 6, 10])} ${n} mistakes that quietly cost you everything`,
    n => `the ${pick([4, 8])} levels of ${n} nobody talks about`
  ],
  question: [
    n => `what happens if you take ${n} seriously for 30 days?`,
    n => `why does ${n} work for them but not for you?`,
    n => `is ${n} still worth it? the honest answer`
  ],
  howto: [
    n => `how to get started with ${n} (the unglamorous way)`,
    n => `how to win at ${n} without wasting a year`
  ],
  'firstperson-challenge': [
    n => `i tried ${n} for 30 days — here's what broke first`,
    n => `i did ${n} the wrong way so you don't have to`
  ],
  comparison: [
    n => `${n}: the cheap way vs the right way`,
    n => `old ${n} vs new ${n} — the gap nobody admits`
  ],
  'revealed-truth': [
    n => `the ${n} trap almost everyone falls into`,
    n => `the truth about ${n} that gets buried`
  ],
  warning: [
    n => `stop doing ${n} like this (do this instead)`,
    n => `never start ${n} before you know this`
  ],
  statement: [
    n => `${n} is broken — and it's easy to fix`,
    n => `the quiet advantage hiding inside ${n}`
  ]
};

const STRUCTURE_POOLS = [
  ['hook', 'stake', 'evidence', 'turn', 'payoff', 'cta'],
  ['hook', 'misconception', 'reality', 'example', 'twist', 'callback'],
  ['cold open', 'context', 'escalation', 'reveal', 'lesson'],
  ['hook', 'problem', 'three beats', 'counterintuitive close']
];

function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

function heuristicBriefs(formula, niche, count) {
  const n = niche && String(niche).trim() ? String(niche).trim() : NICHE_DEFAULT;
  const pool = TITLE_POOLS[formula.dominantFormula] || TITLE_POOLS.statement;
  const briefs = [];
  for (let i = 0; i < count; i++) {
    const makeTitle = pool[i % pool.length];
    const structure = STRUCTURE_POOLS[i % STRUCTURE_POOLS.length];
    const median = formula.durationProfile.medianSeconds;
    const format = median && median <= 65 ? 'short' : 'long';
    briefs.push({
      title: makeTitle(n),
      hook: `Open on the strongest claim from the ${formula.dominantFormula} formula — a number, a reversal or a direct question. First 2 seconds must land.`,
      structure,
      formatRecommendation: {
        format,
        reason: `${formula.durationProfile.shortsSharePct ?? '—'}% of their catalog is under 65s (median ${median || '?'}s)`
      },
      rationale: [
        `Follows their dominant title formula (${formula.dominantFormula}, ${formula.formulaMix[formula.dominantFormula] || '?'}% of titles)`,
        formula.cadencePerWeek ? `Their cadence is ~${formula.cadencePerWeek} uploads/week — match the rhythm, not the words` : null,
        `Recurring topic clusters detected: ${(formula.recurringTopics || []).slice(0, 4).join(', ')} — pick your own angle in your niche`
      ].filter(Boolean).join(' · ')
    });
  }
  return briefs;
}

// LLM upgrade path: if a text provider is bound, the same formula drives a
// richer, niche-specific set of briefs. Same rule: structure yes, copying no.
async function llmBriefs(formula, niche, count, channelId) {
  const { resolveProvider } = await import('../providers/registry.mjs');
  const p = await resolveProvider({ channelId: channelId || null, capability: 'text' }).catch(() => null);
  if (!p || !p.secret) return null;
  const { createTextAdapter } = await import('../providers/adapters/text.mjs');
  const adapter = createTextAdapter({ providerId: p.providerId, secret: p.secret, model: p.model, baseUrl: p.baseUrl, extra: p.extra });
  const system = 'You are a content strategist. You extract the FORMULA of successful channels (cadence, structure, title patterns) and generate NEW briefs for a different niche. You never copy titles or phrasing — same structure, original expression. Return strict JSON.';
  const user = `Channel formula (measured from their public catalog):\n${JSON.stringify({ cadencePerWeek: formula.cadencePerWeek, durationProfile: formula.durationProfile, dominantFormula: formula.dominantFormula, formulaMix: formula.formulaMix, titlePatterns: formula.titlePatterns, recurringTopics: formula.recurringTopics }, null, 1)}\n\nTarget niche: ${niche || 'general'}.\nGenerate ${count} video briefs that follow this formula's structure and format mix but with entirely original wording and angles for the target niche. Each brief: {"title", "hook", "structure": ["beat1", ...], "formatRecommendation": {"format": "short"|"long", "reason"}, "rationale"}.\nReturn JSON: {"briefs": [...]} with no markdown.`;
  const raw = await adapter.complete({ messages: [{ role: 'system', content: system }, { role: 'user', content: user }], maxTokens: 2400, json: true, temperature: 0.8 });
  let parsed;
  try {
    const text = typeof raw === 'string' ? raw : raw?.text || raw?.content || JSON.stringify(raw);
    parsed = JSON.parse(String(text));
  } catch { return null; }
  const briefs = Array.isArray(parsed?.briefs) ? parsed.briefs : [];
  return briefs.filter(b => b && b.title).map(b => ({
    title: String(b.title).slice(0, 200),
    hook: String(b.hook || '').slice(0, 500),
    structure: Array.isArray(b.structure) && b.structure.length ? b.structure.map(String) : STRUCTURE_POOLS[0],
    formatRecommendation: b.formatRecommendation && b.formatRecommendation.format
      ? { format: b.formatRecommendation.format === 'long' ? 'long' : 'short', reason: String(b.formatRecommendation.reason || '').slice(0, 300) }
      : { format: 'short', reason: '' },
    rationale: String(b.rationale || '').slice(0, 500)
  }));
}

// ── service API ───────────────────────────────────────────────────────────

export async function listTargets() {
  return many({
    text: `SELECT t.*,
              (SELECT COUNT(*)::int FROM inspiration_briefs b WHERE b.target_id = t.id) AS brief_count,
              (SELECT COUNT(*)::int FROM inspiration_briefs b WHERE b.target_id = t.id AND b.status = 'adopted') AS adopted_count
           FROM inspiration_targets t
           ORDER BY t.created_at DESC LIMIT 50`
  });
}

export async function getTarget(id) {
  const target = await one({ text: `SELECT * FROM inspiration_targets WHERE id = $1`, values: [id] });
  if (!target) return null;
  target.briefs = await many({
    text: `SELECT * FROM inspiration_briefs WHERE target_id = $1 ORDER BY created_at DESC`,
    values: [id]
  });
  return target;
}

export async function createTarget({ url, niche }, { userId }) {
  const parsed = parseChannelUrl(url);
  if (parsed.error) { const e = new Error(parsed.error); e.status = 400; throw e; }

  const tid = genId('ins');
  await query({
    text: `INSERT INTO inspiration_targets (id, source_url, channel_ref, channel_kind, niche, status)
           VALUES ($1,$2,$3,$4,$5,'analyzing')`,
    values: [tid, parsed.videosUrl, parsed.ref, parsed.kind, niche ? String(niche).slice(0, 120) : null]
  });
  await audit({ userId, action: 'inspiration.create', targetType: 'inspiration_target', targetId: tid, detail: { url: parsed.videosUrl }, ip: null });
  // analyze in the background; the UI polls
  runAnalysis(tid, parsed.videosUrl, parsed.ref).catch(() => {});
  return { id: tid };
}

// ── upload dates via the channel's RSS feed ───────────────────────────────
// Flat-playlist metadata carries no upload dates, so cadence would be null.
// The channel's RSS feed lists the latest 15 videos WITH <published> dates —
// enough to estimate the upload cadence and date the recent videos.

async function enrichUploadDates(videos, videosUrl, ref) {
  try {
    let cid = null;
    if (typeof ref === 'string' && ref.startsWith('UC')) cid = ref; // /channel/UC… links
    if (!cid) {
      const withChannel = videos.find(v => v.channel_id || v.uploader_id);
      cid = withChannel?.channel_id || withChannel?.uploader_id || null;
    }
    if (!cid && videosUrl) {
      // resolve from the channel page (@handle and legacy /c/ or /user/ URLs)
      const res = await fetch(videosUrl, {
        headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
        signal: AbortSignal.timeout(15_000)
      });
      if (res.ok) {
        const html = await res.text();
        cid = html.match(/itemprop="identifier" content="(UC[A-Za-z0-9_-]{20,})"/)?.[1]
          || html.match(/"externalId":"(UC[A-Za-z0-9_-]{20,})"/)?.[1] || null;
      }
    }
    if (!cid) return null;
    const res = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(cid)}`, {
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; content-creation-agent)' },
      signal: AbortSignal.timeout(15_000)
    });
    if (!res.ok) return null;
    const xml = await res.text();
    const dates = new Map();
    for (const m of xml.matchAll(/<yt:videoId>([\w-]{6,})<\/yt:videoId>[\s\S]*?<published>([^<]+)<\/published>/g)) {
      const ts = Math.floor(Date.parse(m[2]) / 1000);
      if (Number.isFinite(ts)) dates.set(m[1], ts);
    }
    for (const v of videos) {
      if (v.id && dates.has(v.id)) v.timestamp = dates.get(v.id);
    }
    const title = xml.match(/<title>([^<]{1,120})<\/title>/)?.[1] || null;
    return title;
  } catch { /* dates and name are best-effort */ return null; }
}

async function runAnalysis(tid, videosUrl, ref) {
  try {
    const videos = await fetchChannelVideos(videosUrl);
    const rssChannelName = await enrichUploadDates(videos, videosUrl, ref);
    const nameGuess = videos.find(v => v.channel || v.uploader);
    const channelName = (rssChannelName || nameGuess?.channel || nameGuess?.uploader || '').slice(0, 120) || null;
    const formula = extractFormula(videos);
    await query({
      text: `UPDATE inspiration_targets
             SET status='ready', formula=$1, video_count=$2, channel_name=$3, completed_at=now()
             WHERE id=$4`,
      values: [JSON.stringify(formula), formula.videoCount, channelName, tid]
    });
  } catch (err) {
    await query({
      text: `UPDATE inspiration_targets SET status='failed', error=$2 WHERE id=$1`,
      values: [tid, String(err.message || err).slice(0, 500)]
    });
  }
}

export async function deleteTarget(id, { userId } = {}) {
  await query({ text: `DELETE FROM inspiration_targets WHERE id=$1`, values: [id] });
  await audit({ userId, action: 'inspiration.delete', targetType: 'inspiration_target', targetId: id, ip: null });
}

export async function generateBriefs(id, { count = 5, channelId = null }, { userId }) {
  const target = await one({ text: `SELECT * FROM inspiration_targets WHERE id=$1`, values: [id] });
  if (!target) { const e = new Error('target not found'); e.status = 404; throw e; }
  if (target.status !== 'ready' || !target.formula) {
    const e = new Error(`target is ${target.status} — analyze first`);
    e.status = 409; throw e;
  }
  const formula = typeof target.formula === 'string' ? JSON.parse(target.formula) : target.formula;
  const clamped = Math.min(Math.max(Number(count) || 5, 1), 10);

  // LLM when a provider is bound; heuristic templates always work
  let briefs = null;
  let generator = 'heuristic';
  try { briefs = await llmBriefs(formula, target.niche, clamped, channelId); } catch { briefs = null; }
  if (briefs && briefs.length) {
    generator = 'llm';
  } else {
    briefs = heuristicBriefs(formula, target.niche, clamped);
  }

  const ids = [];
  for (const b of briefs.slice(0, clamped)) {
    const bid = genId('brf');
    ids.push(bid);
    await query({
      text: `INSERT INTO inspiration_briefs (id, target_id, title, hook, structure, format_recommendation, rationale, generator)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      values: [bid, id, b.title, b.hook || '', JSON.stringify(b.structure || []), JSON.stringify(b.formatRecommendation || {}), b.rationale || '', generator]
    });
  }
  await audit({ userId, action: 'inspiration.briefs', targetType: 'inspiration_target', targetId: id, detail: { count: ids.length, generator }, ip: null });
  return { created: ids.length, generator };
}

// Adopt: turn a brief into a content idea in one of the user's channels —
// from there the existing pipeline generates the video.
export async function adoptBrief(briefId, { channelId, format }, { userId }) {
  const brief = await one({ text: `SELECT * FROM inspiration_briefs WHERE id=$1`, values: [briefId] });
  if (!brief) { const e = new Error('brief not found'); e.status = 404; throw e; }
  const channel = await one({ text: `SELECT * FROM channels WHERE id=$1`, values: [channelId] });
  if (!channel) { const e = new Error('channel not found'); e.status = 404; throw e; }

  const iid = genId('idea');
  const structure = Array.isArray(brief.structure) ? brief.structure.join(' → ') : String(brief.structure || '');
  const angle = [brief.hook, structure ? `Structure: ${structure}` : '', brief.rationale ? `Why: ${brief.rationale}` : '']
    .filter(Boolean).join('\n\n');
  const fmt = format === 'long' ? 'long' : format === 'short' ? 'short' : null;
  // The adopted idea's format has to be one the channel actually
  // publishes. An idea for a format the channel does not have can never
  // be queued, so it would sit in the idea list forever as dead weight.
  const enabled = await many({
    text: `SELECT format FROM channel_formats WHERE channel_id=$1 AND enabled=TRUE ORDER BY format DESC`,
    values: [channelId]
  });
  if (!enabled.length) { const e = new Error('channel has no enabled format'); e.status = 422; throw e; }
  const wanted = fmt || enabled[0].format;
  if (!enabled.some(f => f.format === wanted)) {
    const e = new Error(`format "${wanted}" is not enabled for this channel (${enabled.map(f => f.format).join(', ')})`);
    e.status = 422;
    throw e;
  }
  await query({
    text: `INSERT INTO content_ideas (id, channel_id, title, angle, format, source, source_url)
           VALUES ($1,$2,$3,$4,$5,'inspiration',$6)`,
    values: [iid, channelId, brief.title, angle.slice(0, 2000), wanted, null]
  });
  await query({ text: `UPDATE inspiration_briefs SET status='adopted', adopted_channel_id=$2 WHERE id=$1`, values: [briefId, channelId] });
  await audit({ userId, action: 'inspiration.adopt', targetType: 'content_idea', targetId: iid, detail: { briefId, channelId }, ip: null });
  return { ideaId: iid };
}
