import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseYouTubeUrl, validateImportOptions, buildSentences, wordsFromCues,
  scoreSentence, pickClipWindows, pickClipWindowsWithMeta, parseVtt
} from '../src/domain/clips/service.mjs';

// Clip Studio unit tests (audit TE-06): pure functions, no DB, no FFmpeg,
// milliseconds each. These are the tests that would have caught the P0s —
// the tenancy bug was untested, the SSRF parser accepted anything, options
// were clamped silently, and nobody ever asserted the intro is excluded.

// ── SSRF allowlist (would have caught CS-03) ────────────────────────────────

test('parseYouTubeUrl: only allowlisted YouTube links parse', () => {
  assert.equal(parseYouTubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeUrl('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeUrl('https://www.youtube.com/shorts/abcdefghijk'), 'abcdefghijk');
  assert.equal(parseYouTubeUrl('https://www.youtube.com/live/abcdefghijk'), 'abcdefghijk');
  assert.equal(parseYouTubeUrl('https://music.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
});

test('parseYouTubeUrl: SSRF targets are rejected before yt-dlp sees them', () => {
  assert.equal(parseYouTubeUrl('http://169.254.169.254/latest/meta-data/'), null);
  assert.equal(parseYouTubeUrl('http://127.0.0.1:4000/api/admin/backups'), null);
  assert.equal(parseYouTubeUrl('http://[::1]:5432/'), null);
  assert.equal(parseYouTubeUrl('file:///etc/passwd'), null);
  assert.equal(parseYouTubeUrl('https://evil.example.com/video.mp4'), null);
  assert.equal(parseYouTubeUrl('https://tiktok.com/@someone/video/123'), null);
  assert.equal(parseYouTubeUrl('not a url'), null);
  assert.equal(parseYouTubeUrl(''), null);
});

// ── options validation (would have caught CS-07) ──────────────────────────

test('validateImportOptions: min_duration >= max_duration is rejected', () => {
  assert.throws(() => validateImportOptions({ min_duration: 60, max_duration: 30 }), /smaller/);
  assert.throws(() => validateImportOptions({ minDuration: 45, maxDuration: 45 }), /smaller/);
});

test('validateImportOptions: out-of-range values are rejected, not silently clamped', () => {
  assert.throws(() => validateImportOptions({ count: 500 }), /between 1 and 10/);
  assert.throws(() => validateImportOptions({ count: 0 }), /between 1 and 10/);
  assert.throws(() => validateImportOptions({ min_duration: -5 }), /between 5 and 120/);
  assert.throws(() => validateImportOptions({ max_duration: 500 }), /between 10 and 180/);
  assert.throws(() => validateImportOptions({ count: 'abc' }), /must be a number/);
});

test('validateImportOptions: missing values take the documented defaults', () => {
  const opts = validateImportOptions({});
  assert.deepEqual(opts, {
    count: 5, minDuration: 15, maxDuration: 60, variant: 'source', burnCaptions: true
  });
  assert.deepEqual(validateImportOptions({ variant: 'vertical' }).variant, 'vertical');
  assert.deepEqual(validateImportOptions({ min_duration: 20, max_duration: 40 }), {
    count: 5, minDuration: 20, maxDuration: 40, variant: 'source', burnCaptions: true
  });
});

// ── word timing + sentence building (NF-03) ────────────────────────────────

const CUES = [
  { start: 0, end: 6, text: 'Welcome back to the show everyone.' },            // intro
  { start: 6, end: 12, text: 'Today we are talking about pricing.' },          // housekeeping
  { start: 12, end: 24, text: 'Here is why most founders get pricing wrong: they price on cost.' },
  { start: 24, end: 36, text: 'The fix is to price on willingness to pay. That single change moved us from 2k to 40k MRR.' },
  { start: 36, end: 48, text: 'So how do you find willingness to pay? You ask, in three specific ways.' },
  { start: 48, end: 60, text: 'Now, a word from our sponsor.' },                // ad
  { start: 60, end: 72, text: 'Thanks for watching, see you next time' }       // sign-off
];

test('buildSentences: punctuation splits real sentences, never 220-char blobs', () => {
  const s = buildSentences(CUES);
  assert.ok(s.length >= 6, `expected several sentences, got ${s.length}`);
  assert.ok(s.every(x => x.text.length < 200), 'splitting must respect sentence boundaries');
  assert.ok(s[0].text.startsWith('Welcome back'));
  // every segment carries word timings for caption burning
  assert.ok(s.every(x => Array.isArray(x.words) && x.words.length > 0));
});

test('wordsFromCues: words distributed across the cue duration', () => {
  const words = wordsFromCues([{ start: 0, end: 4, text: 'one two three four' }]);
  assert.equal(words.length, 4);
  assert.equal(words[0].word, 'one');
  assert.ok(words[3].end <= 4.01);
  assert.ok(words[1].start >= words[0].end - 0.01, 'word times are monotonic');
});

test('parseVtt: strips tags, keeps timing, skips cue-only noise', () => {
  const cues = parseVtt('WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nhello <00:00:01.500>world\n\n00:00:03.000 --> 00:00:05.000\n[Music]\n');
  assert.equal(cues.length, 1);
  assert.equal(cues[0].text, 'hello world');
  assert.equal(cues[0].start, 1);
  assert.equal(cues[0].end, 3);
});

// ── selection quality (would have caught the §1.5 defects) ─────────────────

test('the intro is never selected — absolute seconds and pattern', () => {
  const windows = pickClipWindows({ sentences: buildSentences(CUES), totalDuration: 600, count: 3, minDuration: 10, maxDuration: 30 });
  assert.ok(windows.length > 0);
  assert.ok(windows.every(w => w.start >= 20), 'intro windows must be excluded');
  assert.ok(!windows.some(w => w.text.includes('Welcome back')), 'the intro sentence must not appear');
});

test('the sponsor read and sign-off are excluded', () => {
  const windows = pickClipWindows({ sentences: buildSentences(CUES), totalDuration: 72, count: 3, minDuration: 10, maxDuration: 30 });
  assert.ok(!windows.some(w => /sponsor/i.test(w.text)), 'sponsor segment must not be selected');
  assert.ok(!windows.some(w => /thanks for watching/i.test(w.text)), 'sign-off must not be selected');
});

test('windows end on a sentence boundary — never mid-word', () => {
  const sentences = buildSentences(CUES);
  const windows = pickClipWindows({ sentences, totalDuration: 72, count: 3, minDuration: 10, maxDuration: 30 });
  for (const w of windows) {
    const ends = sentences.filter(s => Math.abs(s.end - w.end) < 0.001);
    assert.equal(ends.length, 1, `window ending at ${w.end} is not a sentence end`);
  }
});

test('the count is satisfied when enough material exists — or the shortfall is reported', () => {
  // a long, dense source has material for five
  const long = [];
  for (let i = 0; i < 40; i++) {
    long.push({ start: 25 + i * 12, end: 25 + i * 12 + 12, text: `Point ${i}: nobody tells you the ${i === 0 ? 'secret' : 'truth'} about money. It is a problem? ${i} percent say yes.` });
  }
  const picked = pickClipWindowsWithMeta({ sentences: long, totalDuration: 25 + 41 * 12, count: 5, minDuration: 15, maxDuration: 60 });
  assert.equal(picked.delivered, 5, 'must return the requested count when material exists');

  // a short source cannot, and must say so instead of silently under-delivering
  const short = pickClipWindowsWithMeta({ sentences: buildSentences(CUES.slice(0, 3)), totalDuration: 24, count: 5, minDuration: 10, maxDuration: 30 });
  assert.ok(short.delivered < 5);
  assert.ok(short.shortfallReason, 'a shortfall must carry a reason');
});

test('diversity: picks spread across the timeline, not one dense patch', () => {
  const long = [];
  for (let i = 0; i < 40; i++) {
    long.push({ start: 25 + i * 12, end: 25 + i * 12 + 12, text: `Point ${i} about pricing: the truth is nobody prices on value.` });
  }
  const windows = pickClipWindows({ sentences: long, totalDuration: 25 + 41 * 12, count: 4, minDuration: 15, maxDuration: 45 });
  assert.equal(windows.length, 4);
  const span = Math.max(...windows.map(w => w.start)) - Math.min(...windows.map(w => w.start));
  assert.ok(span > 60, `four picks span ${span}s — they are clustered in one patch`);
});

test('scoreSentence: content hooks score, why/how/what do not', () => {
  const hooks = scoreSentence({ text: 'The secret nobody tells you cost me a million.', start: 0, end: 5 });
  const plain = scoreSentence({ text: 'Why do we do what we do when we go there', start: 0, end: 5 });
  assert.ok(hooks.total > plain.total + 0.5, 'content-word hooks must outrank function words');
  assert.ok(hooks.hooks > 0);
  assert.equal(plain.hooks, 0, 'why/how/what are not hook words anymore');
  // question and figures terms still fire
  assert.ok(scoreSentence({ text: 'Is it 40 percent?', start: 0, end: 3 }).question > 0);
  assert.ok(scoreSentence({ text: 'It is 40 percent.', start: 0, end: 3 }).figures > 0);
});

test('every picked window carries a score breakdown (NF-01 auditability)', () => {
  const windows = pickClipWindows({ sentences: buildSentences(CUES), totalDuration: 72, count: 2, minDuration: 10, maxDuration: 30 });
  for (const w of windows) {
    assert.ok(w.breakdown, 'window must carry a breakdown');
    assert.ok(Number.isFinite(w.breakdown.density));
    assert.ok(Number.isFinite(w.breakdown.length_penalty));
  }
});
