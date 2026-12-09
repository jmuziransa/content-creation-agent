// Clock model — adopted from the animated-shorts-kit engine (see
// docs/CLOCK_MODEL.md). This is the timing backbone of every stickman
// render: the voice track is the clock, shots cut on spoken beats, and
// captions swap on word boundaries.
//
//   WORDS      [{ word, start, end }]      — seconds of real voice
//   SHOT_REAL  [{ name, start, end, len }] — a shot per script scene,
//                                             lengths from real TTS audio
//   CAPS       [{ start, end, words }]      — 1–3 lowercase words, hard swap
//   TOTAL      ceil(lastWordEnd * fps)     — frames at the render fps
//
// Word timings come from the TTS provider (edge-tts emits them as subtitle
// events). When a provider gives none, words are distributed inside the
// scene by character length — anchored to the REAL scene duration, exactly
// how the kit interpolated word times from silence boundaries.

export const RENDER_FPS = 30;

/**
 * Build the timeline for one video from the voice-stage scenes.
 * Each scene carries real TTS timing (start, end, duration_seconds) and,
 * when the TTS provider supports it, its own word events.
 */
export function buildTimeline({ scenes, fps = RENDER_FPS }) {
  const WORDS = [];
  const SHOT_REAL = [];
  const SHOT_START = [];

  scenes.forEach((scene, i) => {
    const start = Number(scene.start) || 0;
    const end = Number(scene.end) || start + Math.max(0.8, Number(scene.duration_seconds) || 1.5);
    const name = shotNameFor(scene, i);

    // real word timings → offset into the video clock; otherwise
    // distribute by word length inside the scene (length-weighted,
    // like the kit's silence-anchored interpolation)
    const words = String(scene.narration || '')
      .split(/\s+/).filter(Boolean);
    const timed = Array.isArray(scene.words) && scene.words.length === words.length
      ? scene.words
      : distributeWords(words, start, end);

    timed.forEach((w, j) => WORDS.push({
      word: w.word ?? words[j],
      start: start + Number(w.start || 0),
      end: start + Number(w.end || 0)
    }));

    SHOT_REAL.push({ name, start, end, len: end - start, idx: i });
    SHOT_START.push(Math.round(start * fps));
  });

  const voiceEnd = WORDS.length ? WORDS[WORDS.length - 1].end : (SHOT_REAL.at(-1)?.end || 0);
  return {
    WORDS,
    SHOT_REAL,
    SHOT_START,
    CAPS: buildCaps(WORDS),
    TOTAL: Math.ceil(voiceEnd * fps),
    voiceEnd,
    fps
  };
}

// Captions the kit way: 1–3 lowercase words, hard swap on a word start,
// hold until the last word ends + 0.6s or the next caption begins.
export function buildCaps(WORDS) {
  const CAPS = [];
  let i = 0;
  while (i < WORDS.length) {
    const chunk = WORDS.slice(i, i + 3);
    const start = chunk[0].start;
    const nextStart = WORDS[i + 3]?.start ?? Infinity;
    const lastEnd = chunk[chunk.length - 1].end;
    const hold = lastEnd + 0.6;
    CAPS.push({
      start,
      end: Math.min(hold, nextStart),
      words: chunk.map(w => w.word.toLowerCase())
    });
    i += 3;
  }
  return CAPS;
}

/**
 * Which shot covers time t, and the LOCAL time inside it (the kit's
 * shotAt(f) — local frame — recast on seconds, which is all the rig needs).
 */
export function shotAt(timeline, t) {
  const shots = timeline.SHOT_REAL;
  for (const s of shots) {
    if (t >= s.start && t < s.end) return { name: s.name, idx: s.idx, t: t - s.start, len: s.len };
  }
  const last = shots.at(-1) || { name: 'shot', idx: 0, t: 0, len: 1 };
  return { ...last, t: last.len };
}

// Shot names read like the kit's: reach / help / gift / wink. We derive
// them from the scene's role in the story skeleton.
export function shotNameFor(scene, i) {
  const kind = String(scene.kind || 'scene');
  if (kind === 'hook') return 'hook';
  if (kind === 'cta') return 'outro';
  const os = String(scene.on_screen || '').toLowerCase();
  if (/twist/.test(os)) return 'twist';
  if (/wait|why/.test(os)) return 'wait';
  if (/analogy/.test(os)) return 'analogy';
  return `beat${i}`;
}

// Length-weighted word distribution inside [start, end] — the same
// interpolation the kit used when ASR word timestamps were unavailable.
export function distributeWords(words, start, end) {
  if (!words.length) return [];
  const span = Math.max(0.2, end - start);
  const weights = words.map(w => Math.max(2, String(w).length));
  const total = weights.reduce((a, b) => a + b, 0);
  let cursor = start;
  return words.map((w, i) => {
    const dur = (weights[i] / total) * span;
    const ev = { word: w, start: cursor - start, end: cursor - start + dur };
    cursor += dur;
    return ev;
  });
}

/**
 * Sentence cues → word events. Edge-TTS (7.x CLI) only writes sentence-
 * level subtitle cues, so word timing is interpolated by length inside
 * each cue's REAL time span — anchored to true cue boundaries, at most a
 * word's length of drift (the kit's silence-anchored interpolation).
 * Returns times in the CUE FILE's clock (scene-local: each scene is its
 * own TTS call) — distributeWords returns cue-relative times, so the cue
 * offset is added back here.
 */
export function wordsFromCues(cues) {
  const out = [];
  for (const cue of cues || []) {
    const text = String(cue.word || '').trim();
    if (!text) continue;
    const words = text.split(/\s+/);
    for (const w of distributeWords(words, cue.start, cue.end)) {
      out.push({ word: w.word, start: cue.start + w.start, end: cue.start + w.end });
    }
  }
  return out;
}
