// Kinetic caption writer (`.ass`) — word-by-word captions with active-word
// highlight, derived from the legacy kinetic-captions service. Styles:
// kinetic-pop | karaoke-bold | clean-bottom | classic-srt.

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
    const CHUNK = 4;
    for (let i = 0; i < events.length; i += CHUNK) {
      const chunk = events.slice(i, i + CHUNK);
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
      const CHUNK = 5;
      const n = Math.max(1, Math.ceil(words.length / CHUNK));
      const span = Math.max(0.5, (Number(sc.end) || 0) - (Number(sc.start) || 0));
      for (let i = 0; i < words.length; i += CHUNK) {
        const chunk = words.slice(i, i + CHUNK);
        const segStart = (Number(sc.start) || 0) + (i / words.length) * span;
        const segEnd = (Number(sc.start) || 0) + ((i + CHUNK) / words.length) * span;
        const text = chunk.map((w, j) => j === Math.floor(chunk.length / 2)
          ? `{\\c${LIME}\\b1}${esc(w)}{\\b0}` : esc(w)).join(' ');
        lines.push(`Dialogue: 0,${ts(segStart)},${ts(segEnd)},Base,,0,0,0,,${text}`);
      }
      if (sc.on_screen) {
        lines.push(`Dialogue: 1,${ts(sc.start)},${ts(Math.min(sc.end, (Number(sc.start) || 0) + 3))},Plate,,0,0,0,,${esc(sc.on_screen).toUpperCase()}`);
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

  const CHUNK = 3;
  for (let i = 0; i < evs.length; i += CHUNK) {
    const chunk = evs.slice(i, i + CHUNK);
    const start = chunk[0].start;
    const nextStart = evs[i + CHUNK]?.start ?? Infinity;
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
