// Contract tests (plan §18): crypto, password, mode lock, harness contract,
// publish routing, analytics normalization. Pure logic — no live DB needed
// except where an embedded PGlite is spun up in-process.
import test from 'node:test';
import assert from 'node:assert';

process.env.NODE_ENV = 'test';
// dev encryption fallback is allowed in test (non-prod)

const { encrypt, decrypt } = await import('../src/security/crypto.mjs');
const { hashPassword, verifyPassword } = await import('../src/security/password.mjs');
const { capabilityAllowed, requiredCapabilities, getMode, getHarness, MODE_MANIFESTS } = await import('../src/domain/modes/manifests.mjs');
const { getHarnessClass, listHarnessesForMode } = await import('../src/harness/registry.mjs');
const { engineStatus } = await import('../src/engines/registry.mjs');
const { publishIdempotencyKey, getPublishAdapter } = await import('../src/domain/publishing/adapters.mjs');
const { normalizeMetrics } = await import('../src/domain/analytics/service.mjs');
const { writeKineticAss } = await import('../src/engines/captions.mjs');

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

test('mode manifest: 8 modes with valid harnesses', () => {
  assert.equal(MODE_MANIFESTS.length, 8);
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
      assert.equal(plan[0], 'plan');
      assert.equal(plan[plan.length - 1], 'qa');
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
