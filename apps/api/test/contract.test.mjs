// Contract tests (plan §18): crypto, password, mode lock, harness contract,
// publish routing, analytics normalization. Pure logic — no live DB needed
// except where an embedded PGlite is spun up in-process.
import test from 'node:test';
import assert from 'node:assert';

process.env.NODE_ENV = 'test';
// dev encryption fallback is allowed in test (non-prod)

const { encrypt, decrypt } = await import('../src/security/crypto.mjs');
const { hashPassword, verifyPassword } = await import('../src/security/password.mjs');
const { capabilityAllowed, requiredCapabilities, getMode, getHarness, MODE_MANIFESTS, MODE_ALIASES } = await import('../src/domain/modes/manifests.mjs');
const { getHarnessClass, listHarnessesForMode } = await import('../src/harness/registry.mjs');
const { engineStatus } = await import('../src/engines/availability.mjs');
const { publishIdempotencyKey, getPublishAdapter } = await import('../src/domain/publishing/adapters.mjs');
const { normalizeMetrics } = await import('../src/domain/analytics/service.mjs');
const { writeKineticAss } = await import('../src/media/captions.mjs');
const shared = await import('@content-creation-agent/shared');

test('crypto: AES-256-GCM roundtrip', () => {
  const secret = 'sk-live-abcdef1234567890';
  const packed = encrypt(secret);
  assert.match(packed, /^v1:/);
  assert.equal(decrypt(packed), secret);
});

test('crypto: tamper detection', () => {
  const packed = encrypt('supersecret');
  const parts = packed.split(':');
  parts[3] = Buffer.from('evil').toString('base64');
  assert.equal(decrypt(parts.join(':')), null);
});

test('crypto: empty values stay null', () => {
  assert.equal(encrypt(null), null);
  assert.equal(decrypt(null), null);
});

test('password: scrypt hash/verify', () => {
  const hash = hashPassword('correct horse battery staple');
  assert.ok(hash.startsWith('scrypt$'));
  assert.ok(verifyPassword('correct horse battery staple', hash));
  assert.equal(verifyPassword('wrong password', hash), false);
});

test('mode manifest: 9 modes with valid harnesses (8 generative + Clip Studio)', () => {
  assert.equal(MODE_MANIFESTS.length, 9);
  for (const m of MODE_MANIFESTS) {
    assert.ok(m.harnesses.length >= 1, `${m.id} has harnesses`);
    for (const h of m.harnesses) {
      assert.ok(engineStatus(h.engine), `${m.id}/${h.id} engine exists`);
    }
  }
});

test('mode lock: forbidden capabilities rejected (stickman has no image/video)', () => {
  const image = capabilityAllowed('stickman_code', 'image', {});
  assert.equal(image.allowed, false);
  const video = capabilityAllowed('stickman_code', 'video', {});
  assert.equal(video.allowed, false);
  const text = capabilityAllowed('stickman_code', 'text', {});
  assert.equal(text.allowed, true);
});

test('mode lock: stock-only image gate', () => {
  assert.equal(capabilityAllowed('stock_slideshow', 'image', { stockOnly: true }).allowed, true);
  assert.equal(capabilityAllowed('stock_slideshow', 'image', { stockOnly: false }).allowed, false);
});

test('mode requirements: stickman_code needs text+tts', () => {
  const req = requiredCapabilities('stickman_code');
  assert.deepEqual([...req].sort(), ['render', 'text', 'tts']);
});

test('harness contract: every registered harness satisfies the interface', () => {
  for (const mode of MODE_MANIFESTS) {
    for (const harness of mode.harnesses) {
      const H = getHarnessClass(harness.id);
      assert.ok(H, `harness class ${harness.id} exists`);
      assert.ok(H.modeId === mode.id || (H.modeIds || []).includes(mode.id), `${harness.id} serves ${mode.id}`);
      assert.equal(H.engineId, harness.engine);
      const plan = H.stagePlan({ channel: { mode_id: mode.id }, format: 'short' });
      assert.ok(Array.isArray(plan) && plan.length > 3, `${harness.id} has a stage plan`);
      if (mode.id === 'clips') {
        // Clip Studio is ingest-first, not generative: its plan is the
        // import flow itself (see harnesses/clips/engine.mjs). It must not
        // start with 'plan'/'script' — that is exactly the trap the mode
        // exists to avoid (pushing clips through stageScript/stageVoice).
        assert.deepEqual(plan, ['ingest', 'transcribe', 'score', 'cut', 'package']);
      } else {
        assert.equal(plan[0], 'plan');
        assert.equal(plan[plan.length - 1], 'qa');
      }
      assert.ok(typeof H.requirements === 'function');
      const { ok, missing, warnings } = H.validateSetup({ providers: { text: {}, tts: {}, render: {} }, engineId: harness.engine });
      assert.ok(ok === true || missing.length > 0 || warnings.length > 0, 'validateSetup returns a shape');
    }
  }
});

test('engine registry: each mode is its own engine (one per mode)', () => {
  assert.deepEqual(listHarnessesForMode('stickman_code'), ['stickman']);
  assert.deepEqual(listHarnessesForMode('stickman'), ['stickman']);
  assert.deepEqual(listHarnessesForMode('stock_slideshow'), ['stock_slideshow']);
  // old pre-restructure harness ids resolve through the compat aliases
  assert.ok(getHarnessClass('slideshow_ffmpeg'));
  assert.equal(getHarnessClass('slideshow_ffmpeg').id, 'stock_slideshow');
  assert.ok(getHarnessClass('stickman_svg'));
});

test('publish routing: idempotency keys are stable and distinct per platform', () => {
  const k1 = publishIdempotencyKey('prod1', 'youtube', 'acct');
  const k1b = publishIdempotencyKey('prod1', 'youtube', 'acct');
  const k2 = publishIdempotencyKey('prod1', 'tiktok', 'acct');
  assert.equal(k1, k1b);
  assert.notEqual(k1, k2);
});

test('publish adapters: youtube live, others honest about requirements', async () => {
  const yt = getPublishAdapter('youtube');
  assert.equal(yt.live, true);
  for (const platform of ['tiktok', 'x', 'instagram']) {
    const a = getPublishAdapter(platform);
    assert.equal(a.live, false);
    assert.ok(a.requirement, `${platform} states its requirement`);
    await assert.rejects(() => a.publish({}), /not enabled/);
  }
});

test('analytics normalization: platform fields map to canonical metrics', () => {
  const y = normalizeMetrics('youtube', { views: 1000, impressions: 5000, likes: 40 });
  assert.equal(y.views, 1000);
  assert.equal(y.impressions, 5000);
  assert.deepEqual(y.raw, { views: 1000, impressions: 5000, likes: 40 });

  const t = normalizeMetrics('tiktok', { view_count: 80, like_count: 6, comment_count: 2 });
  assert.equal(t.views, 80);
  assert.equal(t.likes, 6);

  const x = normalizeMetrics('x', { impression_count: 900, retweet_count: 3 });
  assert.equal(x.impressions, 900);
  assert.equal(x.shares, 3);
});

test('captions: kinetic ASS generation has events and header', () => {
  const ass = writeKineticAss({
    events: [{ start: 0.1, end: 0.6, word: 'Hello' }, { start: 0.6, end: 1.1, word: 'world' }],
    width: 1080, height: 1920
  });
  assert.match(ass, /\[Script Info\]/);
  // one Dialogue line per 4-word chunk, spanning the chunk (not per word),
  // with karaoke \k timing so each word lights up in sequence inside it
  assert.match(ass, /Dialogue: 0,00:00:00\.10,00:00:01\.10/);
  assert.match(ass, /\\k\d+/);
  assert.match(ass, /Hello/);
  assert.match(ass, /world/);
});

test('getMode + getHarness lookups', () => {
  assert.equal(getMode('nope'), null);
  assert.equal(getHarness('stickman_code', 'nope'), null);
  assert.ok(getHarness('stickman_code', 'stickman_code'));
  assert.ok(getHarness('stock_slideshow', 'stock_slideshow'));
});

// Audit BE-13: packages/shared carried a stale copy of the mode list that
// nothing compared against the server. It is declared as an API dependency
// and re-exported to the CLI/MCP tooling, so a drift here would validate
// the wrong mode ids outside the server. The list must be exactly the
// canonical modes followed by every legacy alias getMode() still accepts.
test('shared package MODE_IDS matches the server manifests', () => {
  const canonical = MODE_MANIFESTS.map(m => m.id);
  const aliases = Object.keys(MODE_ALIASES);
  assert.deepEqual(shared.MODE_IDS, [...canonical, ...aliases]);
  // and every id in it really resolves on the server, not just string-equals
  for (const id of shared.MODE_IDS) assert.ok(getMode(id), `${id} should resolve`);
  // the rest of the shared surface has to stay honest too
  assert.deepEqual(shared.ROLES, ['owner', 'admin', 'editor', 'viewer']);
  assert.deepEqual(shared.PLATFORMS, ['youtube', 'tiktok', 'x', 'instagram']);
});

// Audit BE-11: the pipeline reaches out of apps/api into the repo-root
// harnesses/ tree with four-level relative imports, and nothing exercised
// those paths — a missing COPY in the Dockerfile or a moved file would
// surface as a runtime failure mid-render, not as a failing test.
test('pipeline harness imports resolve from the API process', async () => {
  const { wordsFromCues } = await import('../../../harnesses/stickman/clock.mjs');
  const { searchBroll } = await import('../../../harnesses/_shared/index.mjs');
  assert.equal(typeof wordsFromCues, 'function');
  assert.equal(typeof searchBroll, 'function');

  // every engine module the registry statically imports must also exist,
  // because a single missing file breaks the whole registry import
  const engines = await import('../src/engines/registry.mjs');
  const modes = engines.listEngineModes().map(e => e.mode);
  assert.deepEqual([...modes].sort(), MODE_MANIFESTS.map(m => m.id).sort());
  for (const mode of modes) assert.ok(engines.getEngineClass(mode), `${mode} has an engine class`);

  // and the container image has to ship the tree the imports reach into
  const { readFile } = await import('node:fs/promises');
  const dockerfile = await readFile(new URL('../../../Dockerfile.api', import.meta.url), 'utf8');
  assert.match(dockerfile, /^COPY harnesses harnesses$/m, 'Dockerfile.api must COPY harnesses/');
});
