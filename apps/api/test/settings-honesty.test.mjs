import { test } from 'node:test';
import assert from 'node:assert/strict';

// Tests for the settings-honesty + clips-mode round (11 Dec 2026 user call).
// Pure functions only — no DB, no FFmpeg — mirroring clips.test.mjs so the
// suite stays milliseconds-fast. The DB-backed behaviours (productions from
// clips, auto-approve) are covered by features.test.mjs additions.

test('nextSlot: publish windows resolve in the channel timezone, not UTC', async () => {
  const { nextSlot } = await import('../src/domain/publishing/planner.mjs');
  const from = new Date('2026-12-13T02:00:00.000Z');

  // UTC channel: 18:00 window → 18:00 UTC
  assert.equal(nextSlot({ windows: ['18:00'], timezone: 'UTC', from }).toISOString(), '2026-12-13T18:00:00.000Z');
  // Berlin (UTC+1 in December): 18:00 wall clock → 17:00 UTC
  assert.equal(nextSlot({ windows: ['18:00'], timezone: 'Europe/Berlin', from }).toISOString(), '2026-12-13T17:00:00.000Z');
  // New York (UTC-5): 18:00 wall clock → 23:00 UTC same day
  assert.equal(nextSlot({ windows: ['18:00'], timezone: 'America/New_York', from }).toISOString(), '2026-12-13T23:00:00.000Z');
  // Tokyo (UTC+9): 18:00 wall clock → 09:00 UTC
  assert.equal(nextSlot({ windows: ['18:00'], timezone: 'Asia/Tokyo', from }).toISOString(), '2026-12-13T09:00:00.000Z');

  // DST is per-day: the same window is 16:00 UTC in Berlin's summer
  assert.equal(
    nextSlot({ windows: ['18:00'], timezone: 'Europe/Berlin', from: new Date('2026-07-13T02:00:00.000Z') }).toISOString(),
    '2026-07-13T16:00:00.000Z'
  );

  // a window already passed in-zone rolls to TOMORROW's wall clock, not +24h UTC
  assert.equal(
    nextSlot({ windows: ['18:00'], timezone: 'Europe/Berlin', from: new Date('2026-12-13T17:30:00.000Z') }).toISOString(),
    '2026-12-14T17:00:00.000Z'
  );

  // an unknown zone falls back to UTC instead of throwing
  assert.equal(nextSlot({ windows: ['18:00'], timezone: 'Not/AZone', from }).toISOString(), '2026-12-13T18:00:00.000Z');

  // the old signature (no timezone) still behaves as UTC — existing callers
  assert.equal(nextSlot({ windows: ['18:00'], from }).toISOString(), '2026-12-13T18:00:00.000Z');
});

test('clips mode: the manifest declares an ingest-first mode with optional text/tts', async () => {
  const { MODE_MANIFESTS, getMode, durationBounds, formatsFor, capabilityAllowed } = await import('../src/domain/modes/manifests.mjs');
  const mode = getMode('clips');
  assert.ok(mode, 'the clips mode exists');
  assert.deepEqual(formatsFor('clips'), ['short']);
  assert.deepEqual(durationBounds('clips', 'short'), { min: 5, max: 180 });
  // text/tts are optional (title polish only); image/music are structurally out
  assert.equal(mode.capabilities.text, 'optional');
  assert.equal(mode.capabilities.tts, 'optional');
  assert.equal(mode.capabilities.image, 'forbidden');
  assert.equal(mode.capabilities.music, 'forbidden');
  // forbidden capability bindings stay rejected in this mode too
  assert.equal(capabilityAllowed('clips', 'image', {}).allowed, false);
  // every manifest (including clips) declares only implemented QA checks
  const { MODE_QA_IMPLEMENTED } = await import('../src/pipeline/stages.mjs');
  for (const m of MODE_MANIFESTS) {
    for (const q of m.qa) assert.ok(MODE_QA_IMPLEMENTED.has(q), `mode ${m.id} declares unimplemented QA check ${q}`);
  }
  // the engine class is registered under the same id
  const { getEngineClass } = await import('../src/engines/registry.mjs');
  const Engine = getEngineClass('clips');
  assert.ok(Engine, 'clips engine is registered');
  assert.deepEqual(Engine.stagePlan(), ['ingest', 'transcribe', 'score', 'cut', 'package']);
});

test('validateImportOptions: defaults still hold after the channel-format-driven form', async () => {
  const { validateImportOptions } = await import('../src/domain/clips/service.mjs');
  // the slimmed form sends count only; duration/variant come from the channel
  const opts = validateImportOptions({ count: 3 });
  assert.equal(opts.count, 3);
  assert.equal(opts.maxDuration, 60);
  assert.equal(opts.variant, 'source');
  assert.equal(opts.burnCaptions, true);
});
