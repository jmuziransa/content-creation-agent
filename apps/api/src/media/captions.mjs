// Kinetic caption writer (`.ass`) — word-by-word captions with active-word
// highlight, derived from the legacy kinetic-captions service. Styles:
// kinetic-pop | karaoke-bold | clean-bottom | classic-srt.
//
// A media helper, not an engine (audit BE-19): engine classes live in
// src/engines/registry.mjs, renderer availability in
// src/engines/availability.mjs.

const ASS_HEADER = (width, height, font = 'DejaVu Sans') => `[Script Info]
ScriptType: v4.00+
PlayResX: ${width}
PlayResY: ${height}
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Base,${font},52,&H00FFFFFF,&H0000CCFF,&H00000000,&H88000000,1,0,0,0,100,100,0,0,1,3,1,2,60,60,60,1
Style: Active,${font},52,&H00CCFF00,&H0000CCFF,&H00000000,&H88000000,1,0,0,0,100,100,0,0,1,3,1,2,60,60,60,1
Style: Plate,${font},46,&H00FFFFFF,&H0000CCFF,&H00000000,&H88000000,1,0,0,0,100,100,0,0,3,8,0,2,80,80,80,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
// NB: default font is DejaVu Sans — an actually-installed font. 'Arial'
// silently rendered NOTHING through libass on this system (captions were
// written but never drawn).

const LIME = '&H00CCFF00'; // active-word highlight (BGR)

// WrapStyle: 2 in the header means libass never wraps — a caption line wider
// than the frame is clipped at the edge. So the chunking has to respect the
// safe area itself: chunk greedily by measured width, not by a fixed word
// count (the fixed counts used to let a run of long words through, and QA's
// safe-area gate then failed a caption the writer had clipped).
const AVG_CHAR_EM = 0.62; // DejaVu Sans bold average advance, em units

function chunkByWidth(items, { textOf = w => String(w?.word ?? w), fontSize, usableWidth }) {
  const maxChars = Math.max(6, Math.floor(usableWidth / (fontSize * AVG_CHAR_EM)));
  const chunks = [];
  let cur = [];
  let curLen = 0;
  for (const item of items) {
    const len = textOf(item).length;
    const candidateLen = cur.length ? curLen + 1 + len : len;
    if (candidateLen > maxChars && cur.length) {
      chunks.push(cur);
      cur = [item];
      curLen = len;
    } else {
      cur.push(item);
      curLen = candidateLen;
    }
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

function ts(seconds) {
  const s = Math.max(0, Number(seconds) || 0);
  const h = String(Math.floor(s / 3600)).padStart(2, '0');
  const m = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const sec = (s % 60).toFixed(2).padStart(5, '0');
  return `${h}:${m}:${sec}`;
}

function esc(s) {
  return String(s).replace(/\r?\n/g, ' ').replace(/\{/g, '(').replace(/\}/g, ')');
}

// events: [{ start, end, word }] — word timings (edge-tts subtitles)
// scenes: [{ start, end, narration }] — scene-level if no word timings
// style: kinetic-pop | karaoke-bold | clean-bottom | classic-srt |
//         hardswap — the animated-shorts-kit caption language: 1–3
//         lowercase words, hard swap on a word start, white bold with a
//         fat black stroke, no highlight.
export function writeKineticAss({ events, scenes = [], width = 1080, height = 1920, style = 'kinetic-pop' }) {
  if (style === 'hardswap') return writeHardswapAss({ events, scenes, width, height });
  const lines = [ASS_HEADER(width, height)];

  if (events?.length) {
    // ONE event per chunk with karaoke \k timing: each word lights up in
    // sequence inside a single line — no overlapping stacked events (the
    // old per-word events rendered 3 near-identical lines at once, which
    // looked like duplicated subtitles).
    const chunked = chunkByWidth(events, { textOf: w => String(w.word || ''), fontSize: 52, usableWidth: width - 120 });
    for (const chunk of chunked) {
      const start = chunk[0].start;
      const end = chunk[chunk.length - 1].end;
      const karaoke = chunk.map(w => {
        const dur = Math.max(6, Math.round((w.end - w.start) * 100));
        return '{\\k' + dur + '}{\\c' + LIME + '\\b1}' + esc(w.word) + '{\\b0\\c&HFFFFFF&}';
      }).join(' ');
      const pre = style === 'kinetic-pop' ? '{\\fscx90\\fscy90\\t(0,60,\\fscx100\\fscy100)}' : '';
      lines.push('Dialogue: 0,' + ts(start) + ',' + ts(end) + ',Base,,0,0,0,,' + pre + karaoke);
    }
  } else if (scenes?.length) {
    // scene-level captions: phrase chunks without word timing
    for (const sc of scenes) {
      const words = String(sc.narration || '').split(/\s+/).filter(Boolean);
      const chunks = chunkByWidth(words, { textOf: w => String(w), fontSize: 52, usableWidth: width - 120 });
      const span = Math.max(0.5, (Number(sc.end) || 0) - (Number(sc.start) || 0));
      const wordsSoFar = [];
      for (const chunk of chunks) {
        const segStart = (Number(sc.start) || 0) + (wordsSoFar.length / words.length) * span;
        wordsSoFar.push(...chunk);
        const segEnd = (Number(sc.start) || 0) + (wordsSoFar.length / words.length) * span;
        const text = chunk.map((w, j) => j === Math.floor(chunk.length / 2)
          ? `{\\c${LIME}\\b1}${esc(w)}{\\b0}` : esc(w)).join(' ');
        lines.push(`Dialogue: 0,${ts(segStart)},${ts(segEnd)},Base,,0,0,0,,${text}`);
      }
      if (sc.on_screen) {
        // the title card shrinks to fit rather than clipping at the frame
        // edge (WrapStyle 2 never wraps): 46px fits ~32 uppercase chars
        const onScreen = esc(sc.on_screen).toUpperCase();
        const fit = Math.min(46, Math.floor(920 / Math.max(1, onScreen.length * AVG_CHAR_EM)));
        const fsTag = fit < 46 ? `{\\fs${Math.max(24, fit)}}` : '';
        lines.push(`Dialogue: 1,${ts(sc.start)},${ts(Math.min(sc.end, (Number(sc.start) || 0) + 3))},Plate,,0,0,0,,${fsTag}${onScreen}`);
      }
    }
  }

  return lines.join('\n') + '\n';
}

// The kit's caption writer, ported: words are chunked 1–3 at a time, each
// line shows the moment its first word starts, holds to last word end +
// 0.6s or the next line — a hard swap, lowercase, white with a black
// stroke, bottom-centered.
function writeHardswapAss({ events, scenes, width, height }) {
  const lines = [`[Script Info]
ScriptType: v4.00+
PlayResX: ${width}
PlayResY: ${height}
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Hardswap,DejaVu Sans,${Math.round(height * 0.045)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H96000000,1,0,0,0,100,100,0,0,1,${Math.round(height * 0.006)},0,2,${Math.round(width * 0.08)},${Math.round(width * 0.08)},${Math.round(height * 0.06)},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`];
  // no word timings → derive them from scene narration (length-weighted,
  // anchored to the scene's real start/end — the same fallback the clock
  // model uses)
  const evs = events?.length ? events : [];
  if (!evs.length && scenes?.length) {
    for (const sc of scenes) {
      const words = String(sc.narration || '').split(/\s+/).filter(Boolean);
      const span = Math.max(0.5, (Number(sc.end) || 0) - (Number(sc.start) || 0));
      const weights = words.map(w => Math.max(2, w.length));
      const total = weights.reduce((a, b) => a + b, 0) || 1;
      let cursor = Number(sc.start) || 0;
      words.forEach((w, i) => {
        const dur = (weights[i] / total) * span;
        evs.push({ word: w, start: cursor, end: cursor + dur });
        cursor += dur;
      });
    }
  }

  const styleFontSize = Math.round(height * 0.045);
  const usable = width * 0.84; // the style's 8% side margins
  const chunked = chunkByWidth(evs, { textOf: w => String(w.word || ''), fontSize: styleFontSize, usableWidth: usable });
  for (let i = 0; i < chunked.length; i++) {
    const chunk = chunked[i];
    const start = chunk[0].start;
    const nextStart = chunked[i + 1]?.[0].start ?? Infinity;
    const hold = chunk[chunk.length - 1].end + 0.6;
    const text = chunk.map(w => esc(w.word).toLowerCase()).join(' ');
    lines.push(`Dialogue: 0,${ts(start)},${ts(Math.min(hold, nextStart))},Hardswap,,0,0,0,,${text}`);
  }
  return lines.join('\n') + '\n';
}

export function writeSrt({ scenes }) {
  return (scenes || []).map((sc, i) => {
    const text = String(sc.narration || '').trim();
    return `${i + 1}\n${ts(sc.start)} --> ${ts(sc.end)}\n${text}\n`;
  }).join('\n');
}

// ── caption safe-area gate (mode.qa 'caption_safe_area') ────────────────
// WrapStyle: 2 in the header means libass does NOT wrap long lines — a
// caption wider than the frame is clipped at the edges, which is exactly
// what the gate exists to catch. Measured, not asserted: each Dialogue
// line's estimated ink width is compared against the style's usable width
// (PlayRes minus the style's own margins).

export function captionsWithinSafeArea(assText, { width = 1080 } = {}) {
  const text = String(assText || '');
  // Style fields (0-based after "Style: "): Name, Fontname, Fontsize, …,
  // Alignment(18), MarginL(19), MarginR(20), MarginV(21), Encoding(22)
  const styles = {};
  for (const line of text.split('\n')) {
    if (line.startsWith('Style:')) {
      const f = line.slice(6).split(',');
      styles[f[0].trim()] = { fontSize: Number(f[2]) || 0, marginL: Number(f[19]) || 0, marginR: Number(f[20]) || 0 };
    }
  }
  if (!Object.keys(styles).length) return { ok: false, reason: 'no styles in the caption file' };
  let checked = 0;
  let worst = null;
  for (const line of text.split('\n')) {
    if (!line.startsWith('Dialogue:')) continue;
    // Dialogue fields: Layer, Start, End, Style, Name, MarginL, MarginR,
    // MarginV, Effect, Text — the text is field 9 onward and may itself
    // contain commas, so split the prefix and rejoin the rest
    const f = line.split(',');
    const styleName = (f[3] || '').trim();
    const style = styles[styleName];
    if (!style) return { ok: false, reason: `unknown caption style "${styleName}"` };
    const raw = f.slice(9).join(',');
    // an inline {\fsN} override rescales the whole line (the title card
    // shrinks to fit); the effective size is the last one declared
    const fsOverrides = [...raw.matchAll(/\{\\fs(\d+(?:\.\d+)?)\}/g)].map(m => Number(m[1]));
    const fontSize = fsOverrides.length ? fsOverrides[fsOverrides.length - 1] : style.fontSize;
    const body = raw.replace(/\{[^}]*\}/g, '').trim();
    if (!body) continue;
    checked++;
    const usable = width - style.marginL - style.marginR;
    const estWidth = fontSize * AVG_CHAR_EM * body.length;
    if (estWidth > usable) {
      if (!worst || estWidth - usable > worst.over) worst = { text: body.slice(0, 40), over: estWidth - usable };
    }
  }
  if (!checked) return { ok: false, reason: 'no caption lines to check' };
  if (worst) return { ok: false, reason: `caption line exceeds the safe area by ${Math.round(worst.over)}px ("${worst.text}…")` };
  return { ok: true, reason: `${checked} caption line(s) inside the safe area` };
}
