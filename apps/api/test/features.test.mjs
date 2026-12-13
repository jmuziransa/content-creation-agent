// Feature tests (plan §20 additions): webhooks (10), prompt registry +
// golden samples (6), channel config export/import (7), retention (9),
// feature flags (5). Against the same embedded PGlite as the integration
// suite, so the whole thing is self-contained.
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import path from 'node:path';

process.env.NODE_ENV = 'test';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cca-feat-'));
// keep retention/backup file effects inside the test sandbox
process.env.DATA_DIR = path.join(tmpDir, 'data');
let pool = null;
let socketServer = null;

test('setup: embedded postgres + schema', { timeout: 60_000 }, async () => {
  let PGlite;
  try { PGlite = (await import('@electric-sql/pglite')).PGlite; }
  catch { return test.skip('PGlite not installed — skipping feature tests'); }

  const db = await new PGlite(tmpDir + '/db');
  const { PGLiteSocketServer } = await import('@electric-sql/pglite-socket');
  socketServer = new PGLiteSocketServer({ db, port: 0, maxConnections: 4 });
  await socketServer.start();
  process.env.DATABASE_URL = `postgres://postgres:postgres@127.0.0.1:${socketServer.port}/postgres`;

  const mod = await import('../src/db/pool.mjs');
  pool = mod.pool;
  const { runMigrations } = await import('../src/db/migrate.mjs');
  const { applied } = await runMigrations({ auto: true });
  assert.ok(applied.length >= 2, 'migrations 001+002 applied');

  // free global providers so createChannel's mode-requirement gate passes
  const { id: genId } = await import('../src/db/ids.mjs');
  for (const [providerId, capability, label] of [
    ['template', 'text', 'Local Script Templates'],
    ['edge_tts', 'tts', 'Edge-TTS'],
    ['local_procedural', 'music', 'Local procedural music'],
    ['ffmpeg', 'render', 'FFmpeg (built-in)']
  ]) {
    await q(
      `INSERT INTO provider_configs (id, scope, capability, provider_id, label, enabled, priority)
       VALUES ($1,'global',$2,$3,$4,TRUE,10)`,
      [genId('pc'), capability, providerId, label]
    );
  }
});

async function q(text, values = []) {
  const { query } = await import('../src/db/pool.mjs');
  return (await query({ text, values })).rows;
}

let channelA, channelB;

// ── pipeline integrity (no DB needed for the pure parts) ────────────────

test('pipeline: every QA check the mode manifests declare is implemented', async () => {
  const { MODE_MANIFESTS } = await import('../src/domain/modes/manifests.mjs');
  const { MODE_QA_IMPLEMENTED } = await import('../src/pipeline/stages.mjs');
  // the manifests are the source of truth for the QA gate; a declared name
  // with no implementation used to be silently dropped, so a mode that
  // required audio_sync never actually checked it
  for (const mode of MODE_MANIFESTS) {
    for (const name of mode.qa || []) {
      assert.ok(MODE_QA_IMPLEMENTED.has(name), `${mode.id} declares qa check "${name}" with no implementation`);
    }
  }
});

test('pipeline: malformed script claims are normalized, not deferred to QA', async () => {
  const { parseScript } = await import('../src/pipeline/stages.mjs');
  // "claims": {} used to reach stageQA's .map after the render and crash it
  const withObject = parseScript(JSON.stringify({
    title: 't', claims: {},
    scenes: [{ idx: 0, narration: 'hello', on_screen: 'hi', duration_seconds: 3 }]
  }));
  assert.deepEqual(withObject.claims, []);
  // a null entry used to throw on `c.claim`
  const withNull = parseScript(JSON.stringify({
    scenes: [{ narration: 'x', duration_seconds: 3 }],
    claims: [null, 'nope', { claim: 'real claim', type: 'fact', source: 'https://example.test/a' }, {}]
  }));
  assert.equal(withNull.claims.length, 1);
  assert.equal(withNull.claims[0].claim, 'real claim');
  assert.equal(withNull.claims[0].type, 'fact');
  // an unknown type falls back to interpretation instead of passing junk on
  const withOddType = parseScript(JSON.stringify({ scenes: [{ narration: 'x' }], claims: [{ claim: 'c', type: 'shout' }] }));
  assert.equal(withOddType.claims[0].type, 'interpretation');
});

test('pipeline: captions that would render outside the safe area are caught', async () => {
  const { captionsWithinSafeArea, writeKineticAss } = await import('../src/media/captions.mjs');
  // WrapStyle: 2 means libass never wraps — a long line is clipped at the
  // frame edge, and nothing used to look
  const bad = [
    '[Script Info]',
    'PlayResX: 1080',
    'PlayResY: 1920',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: Base,DejaVu Sans,52,&H00FFFFFF,&H00000000,&H00000000,&H00000000,1,0,0,0,100,100,0,0,1,3,1,2,60,60,60,1',
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    `Dialogue: 0,0:00:00.00,0:00:02.00,Base,,0,0,0,,${'word '.repeat(40)}`
  ].join('\n');
  const failed = captionsWithinSafeArea(bad, { width: 1080 });
  assert.equal(failed.ok, false, 'a 40-word line does not fit the usable width');
  assert.match(failed.reason, /safe area/);
  // the margins come from the right style fields: an 8-char line fits
  // inside the Base style's 60px margins with room to spare
  const short = bad.replace('word '.repeat(40), 'hi there');
  assert.equal(captionsWithinSafeArea(short, { width: 1080 }).ok, true, 'a short line fits');

  const good = writeKineticAss({
    events: [{ start: 0, end: 0.4, word: 'alpha' }, { start: 0.4, end: 0.9, word: 'beta' }],
    width: 1080, height: 1920, style: 'hardswap'
  });
  assert.equal(captionsWithinSafeArea(good, { width: 1080 }).ok, true, 'word-chunked captions fit');
});

test('pipeline: the per-video budget cap refuses the call before it is spent', async () => {
  const { assertWithinBudget } = await import('../src/pipeline/stages.mjs');
  const ctx = {
    channel: { id: 'ch_x', per_video_cap: 0.5, monthly_budget_cap: null },
    cost: [{ capability: 'text', amount: 0.3 }, { capability: 'tts', amount: 0.1 }]
  };
  // 0.40 committed + 0.20 estimated > 0.50 cap — refused before the call
  await assert.rejects(
    () => assertWithinBudget(ctx, { capability: 'image', estimatedCost: 0.2 }),
    /per-video budget cap exceeded/
  );
  // 0.40 + 0.05 fits
  await assertWithinBudget(ctx, { capability: 'image', estimatedCost: 0.05 });
  // no caps configured → always allowed
  await assertWithinBudget({ channel: { id: 'ch_y', per_video_cap: null, monthly_budget_cap: null }, cost: [] }, { capability: 'image', estimatedCost: 999 });
});

test('providers: a private base_url is refused on save and before use', async () => {
  if (!pool) return test.skip('db not available');
  const { assertSafeProviderUrl, resolveProvider } = await import('../src/domain/providers/registry.mjs');
  const { id: genId } = await import('../src/db/ids.mjs');
  const { config } = await import('../src/config.mjs');

  // the save-side gate: https and a public host
  await assert.rejects(() => assertSafeProviderUrl('http://api.example.com/v1'), /https/);
  for (const bad of [
    'https://127.0.0.1/v1',
    'https://169.254.169.254/latest/meta-data/',
    'https://10.0.0.5/v1',
    'https://192.168.1.10/v1',
    'https://[::1]/v1'
  ]) {
    await assert.rejects(() => assertSafeProviderUrl(bad), /public host/);
  }
  // a normal public URL passes
  assert.equal(await assertSafeProviderUrl('https://api.example.com/v1'), 'https://api.example.com/v1');

  // the use-side gate: a row whose base_url became private (edited outside
  // the API, or a DNS change) must not resolve — the decrypted secret
  // would otherwise be posted to the server's own network
  const pcId = genId('pc');
  await q(
    `INSERT INTO provider_configs (id, scope, capability, provider_id, label, base_url, enabled, priority)
     VALUES ($1,'global','text','openai','Private base','https://169.254.169.254/v1',TRUE,1)`,
    [pcId]
  );
  const resolved = await resolveProvider({ capability: 'text' });
  assert.notEqual(resolved?.configId, pcId, 'the private-base_url provider is skipped');
  assert.ok(resolved, 'a usable provider is still resolved');

  // the explicit opt-in lets a self-hosted setup use its own network
  const wasAllowed = config.allowPrivateProviderUrls;
  config.allowPrivateProviderUrls = true;
  try {
    assert.equal(await assertSafeProviderUrl('http://127.0.0.1:11434/v1'), 'http://127.0.0.1:11434/v1');
    const local = await resolveProvider({ capability: 'text' });
    assert.equal(local?.configId, pcId, 'with the opt-in the local provider resolves');
  } finally {
    config.allowPrivateProviderUrls = wasAllowed;
  }
  await q(`DELETE FROM provider_configs WHERE id=$1`, [pcId]);
});

test('webhooks: CRUD + validation', async () => {
  if (!pool) return test.skip('db not available');
  const svc = await import('../src/domain/webhooks/service.mjs');
  const { id: genId } = await import('../src/db/ids.mjs');
  channelA = genId('ch');
  await q(`INSERT INTO channels (id, name, slug, mode_id, harness_id, engine_id, status)
           VALUES ($1,'Alpha','alpha-ch','kinetic','kinetic_captions','ffmpeg','active')`, [channelA]);
  const id = await svc.createWebhook(
    { channelId: channelA, url: 'https://example.test/hook', events: ['publish.succeeded', 'review.required'], secret: 'secret-16-chars-min', description: 'test hook' },
    { userId: null, ip: '127.0.0.1' }
  );
  const hooks = await svc.listWebhooks({ channelId: channelA });
  assert.equal(hooks.length, 1);
  assert.deepEqual(hooks[0].events, ['publish.succeeded', 'review.required']);

  // bad url / bad events / short secret all rejected
  await assert.rejects(() => svc.createWebhook({ channelId: channelA, url: 'ftp://nope', events: ['ping'], secret: 'secret-16-chars-min' }), /url/);
  await assert.rejects(() => svc.createWebhook({ channelId: channelA, url: 'https://x.test', events: ['made.up.event'], secret: 'secret-16-chars-min' }), /events/);
  await assert.rejects(() => svc.createWebhook({ channelId: channelA, url: 'https://x.test', events: ['ping'], secret: 'short' }), /secret/);

  await svc.updateWebhook(id, { active: false }, {});
  assert.equal((await svc.listWebhooks({ channelId: channelA }))[0].active, false);
  await svc.updateWebhook(id, { active: true }, {});
  assert.equal((await svc.listWebhooks({ channelId: channelA }))[0].active, true);
});

test('webhooks: emitEvent queues only for subscribed active hooks', async () => {
  if (!pool) return test.skip('db not available');
  const svc = await import('../src/domain/webhooks/service.mjs');
  const n = await svc.emitEvent({ channelId: channelA, event: 'publish.succeeded', payload: { hi: 1 } });
  assert.equal(n, 1);
  const deliveries = await q(`SELECT * FROM webhook_deliveries`);
  assert.equal(deliveries.length, 1);
  assert.equal(deliveries[0].event, 'publish.succeeded');

  // unsubscribed event → no delivery
  assert.equal(await svc.emitEvent({ channelId: channelA, event: 'ping', payload: {} }), 0);
  // unknown event → no delivery
  assert.equal(await svc.emitEvent({ channelId: channelA, event: 'not.an.event', payload: {} }), 0);
});

test('webhooks: a receiver on the server\'s own network is refused', async () => {
  if (!pool) return test.skip('db not available');
  const svc = await import('../src/domain/webhooks/service.mjs');
  const secret = 'secret-16-chars-min';
  // The delivery worker fetches this URL from the server itself, so a
  // target on the server's own network (loopback, the private ranges, the
  // cloud metadata address) is an SSRF probe. It used to be accepted.
  for (const url of [
    'http://127.0.0.1:8080/hook',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.1.2.3/hook',
    'http://[::1]:8080/hook'
  ]) {
    await assert.rejects(
      () => svc.createWebhook({ channelId: channelA, url, events: ['ping'], secret }, { userId: null, ip: '127.0.0.1' }),
      /public address/
    );
  }
  // a normal public URL is accepted
  const id = await svc.createWebhook(
    { channelId: channelA, url: 'https://hooks.example.com/cca', events: ['ping'], secret },
    { userId: null, ip: '127.0.0.1' }
  );
  await svc.deleteWebhook(id, { userId: null, ip: '127.0.0.1' });
});

test('webhooks: delivery with HMAC signature + retry on failure', async () => {
  if (!pool) return test.skip('db not available');
  const svc = await import('../src/domain/webhooks/service.mjs');
  const { one } = await import('../src/db/pool.mjs');
  const { config } = await import('../src/config.mjs');
  // isolate from deliveries queued by the emit test
  await q(`DELETE FROM webhook_deliveries`);

  const received = [];
  const fail = http.createServer((req, res) => { res.writeHead(500); res.end('boom'); });
  await new Promise(r => fail.listen(0, '127.0.0.1', r));
  const failPort = fail.address().port;
  const ok = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => { received.push({ headers: req.headers, body }); res.writeHead(200); res.end('ok'); });
  });
  await new Promise(r => ok.listen(0, '127.0.0.1', r));
  const okPort = ok.address().port;

  const secret = 'secret-16-chars-min';
  // the receivers here run on loopback: the opt-in that a self-hosted
  // setup would set in the environment
  const allowPrivate = config.allowPrivateWebhookTargets;
  config.allowPrivateWebhookTargets = true;
  try {
    // failing hook → queued again with backoff, error recorded
    const failId = await svc.createWebhook(
      { channelId: channelA, url: `http://127.0.0.1:${failPort}/hook`, events: ['ping'], secret },
      { userId: null, ip: '127.0.0.1' }
    );
    assert.equal(await svc.emitEvent({ channelId: channelA, event: 'ping', payload: { a: 1 } }), 1);
    const r1 = await svc.webhookTick();
    assert.equal(r1.failed, 1);
    const row1 = await one({ text: `SELECT * FROM webhook_deliveries WHERE webhook_id=$1`, values: [failId] });
    assert.equal(row1.status, 'queued');
    assert.match(row1.last_error, /HTTP 500/);
    assert.ok(row1.next_attempt_at > new Date());

    // ok hook → delivered, HMAC signature verifies
    const okId = await svc.createWebhook(
      { channelId: channelA, url: `http://127.0.0.1:${okPort}/hook`, events: ['review.required'], secret },
      { userId: null, ip: '127.0.0.1' }
    );
    await svc.emitEvent({ channelId: channelA, event: 'review.required', payload: { production_id: 'p1' } });
    const r2 = await svc.webhookTick();
    assert.equal(r2.delivered, 1);
    const row2 = await one({ text: `SELECT * FROM webhook_deliveries WHERE webhook_id=$1`, values: [okId] });
    assert.equal(row2.status, 'delivered');
    assert.equal(received.length, 1);
    assert.equal(received[0].headers['x-cca-event'], 'review.required');
    const sig = received[0].headers['x-cca-signature'];
    const ts = received[0].headers['x-cca-timestamp'];
    const expected = svc.signPayload(secret, received[0].body, ts);
    assert.equal(sig, `sha256=${expected}`);
    const payload = JSON.parse(received[0].body);
    assert.equal(payload.data.production_id, 'p1');
    assert.equal(payload.channel_id, channelA);
  } finally {
    config.allowPrivateWebhookTargets = allowPrivate;
    await new Promise(r => fail.close(r));
    await new Promise(r => ok.close(r));
  }
});

test('prompt registry: versioning + activation is exclusive', async () => {
  if (!pool) return test.skip('db not available');
  const svc = await import('../src/domain/prompts/service.mjs');

  const v1 = await svc.savePrompt({ modeId: 'kinetic', stage: 'script', template: 'write about {{topic}}', activate: true }, { userId: null, ip: 't' });
  assert.equal(v1.version, 1);
  const v2 = await svc.savePrompt({ modeId: 'kinetic', stage: 'script', template: 'write about {{topic}} better', activate: true }, { userId: null, ip: 't' });
  assert.equal(v2.version, 2);

  const rows = await q(`SELECT version, is_active FROM prompt_templates WHERE mode_id='kinetic' AND stage='script' ORDER BY version`);
  assert.deepEqual(rows.map(r => [r.version, r.is_active]), [[1, false], [2, true]]);

  await svc.activatePrompt(v1.id, {});
  const after = await q(`SELECT version, is_active FROM prompt_templates WHERE mode_id='kinetic' AND stage='script' ORDER BY version`);
  assert.deepEqual(after.map(r => [r.version, r.is_active]), [[1, true], [2, false]]);

  // getActivePrompt returns the registry version
  const active = await svc.getActivePrompt('kinetic', 'script');
  assert.equal(active.source, 'registry');
  assert.equal(active.version, 1);

  // unknown mode/stage rejected
  await assert.rejects(() => svc.savePrompt({ modeId: 'nope', stage: 'script', template: 'x'.repeat(20) }), /unknown mode/);
  await assert.rejects(() => svc.savePrompt({ modeId: 'kinetic', stage: 'nonsense', template: 'x'.repeat(20) }), /stage/);
});

test('prompt registry: renderPrompt substitution + defaults', async () => {
  if (!pool) return test.skip('db not available');
  const svc = await import('../src/domain/prompts/service.mjs');
  const out = svc.renderPrompt('topic: {{topic}}, mode: {{mode}}', { topic: 'sky', mode: 'kinetic' });
  assert.equal(out, 'topic: sky, mode: kinetic');
  // unresolved stays visible
  assert.equal(svc.renderPrompt('{{a}} {{b}}', { a: 1 }), '1 {{b}}');

  // mode without registry rows falls back to the bundled default
  const fb = await svc.getActivePrompt('stock_slideshow', 'qa');
  assert.equal(fb.source, 'default');
  assert.ok(fb.user.length > 0);
});

test('golden samples: deterministic run catches regressions', async () => {
  if (!pool) return test.skip('db not available');
  const svc = await import('../src/domain/prompts/service.mjs');
  await svc.createGoldenSample({
    modeId: 'kinetic', stage: 'script', name: 'g1',
    input: { topic: 'the ocean', format: 'short', durationSeconds: 60, channelName: 'Ch', niche: 'science' },
    expected: svc.renderPrompt('write about {{topic}}', { topic: 'the ocean', format: 'short', durationSeconds: 60, channelName: 'Ch', niche: 'science' })
  }, { userId: null, ip: 't' });

  // active v1 renders the same → pass
  const okRun = await svc.runGoldenSamples({ modeId: 'kinetic', stage: 'script' });
  assert.equal(okRun.passed, 1);
  assert.equal(okRun.failed, 0);

  // activate a different template → regression caught
  await svc.savePrompt({ modeId: 'kinetic', stage: 'script', template: 'completely different {{topic}}', activate: true }, { userId: null, ip: 't' });
  const badRun = await svc.runGoldenSamples({ modeId: 'kinetic', stage: 'script' });
  assert.equal(badRun.failed, 1);
  assert.equal(badRun.passed, 0);
});

test('channel flags: put / list / delete', async () => {
  if (!pool) return test.skip('db not available');
  await q(`INSERT INTO channel_feature_flags (channel_id, flag, enabled) VALUES ($1,'new_thumbnails_v2',TRUE) ON CONFLICT DO NOTHING`, [channelA]);
  const rows = await q(`SELECT flag, enabled FROM channel_feature_flags WHERE channel_id=$1`, [channelA]);
  assert.deepEqual(rows, [{ flag: 'new_thumbnails_v2', enabled: true }]);
  await q(`UPDATE channel_feature_flags SET enabled=FALSE WHERE channel_id=$1 AND flag='new_thumbnails_v2'`, [channelA]);
  assert.equal((await q(`SELECT enabled FROM channel_feature_flags WHERE channel_id=$1`, [channelA]))[0].enabled, false);
});

test('channel export/import: bundle roundtrip creates a clone', async () => {
  if (!pool) return test.skip('db not available');
  const svc = await import('../src/domain/channels/service.mjs');
  const { one } = await import('../src/db/pool.mjs');

  // give channel A a format + target + flag + setting
  await q(`INSERT INTO channel_formats (id, channel_id, format, max_duration_seconds, aspect_ratio, caption_style, videos_per_week, publish_windows, enabled)
           VALUES ('cf1',$1,'short',45,'9:16','kinetic-pop',2,'["09:00"]',TRUE)
           ON CONFLICT (channel_id, format) DO UPDATE SET max_duration_seconds=45, videos_per_week=2`, [channelA]);
  await q(`INSERT INTO channel_format_targets (channel_id, format, platform, enabled) VALUES ($1,'short','youtube',TRUE) ON CONFLICT DO NOTHING`, [channelA]);
  await q(`INSERT INTO channel_settings (channel_id, key, value) VALUES ($1,'tone','calm') ON CONFLICT (channel_id, key) DO UPDATE SET value='calm'`, [channelA]);

  const ch = await svc.getChannel(channelA);
  const bundle = {
    format: 'cca-channel-config', version: 1,
    channel: { name: ch.name, mode_id: ch.mode_id, harness_id: ch.harness_id, engine_id: ch.engine_id, timezone: ch.timezone, dry_run: false },
    formats: await q(`SELECT format, max_duration_seconds, aspect_ratio, caption_style, videos_per_week, publish_windows, enabled FROM channel_formats WHERE channel_id=$1`, [channelA]),
    format_targets: await q(`SELECT format, platform, enabled FROM channel_format_targets WHERE channel_id=$1`, [channelA]),
    settings: await q(`SELECT key, value FROM channel_settings WHERE channel_id=$1`, [channelA]),
    feature_flags: await q(`SELECT flag, enabled FROM channel_feature_flags WHERE channel_id=$1`, [channelA]),
    provider_bindings: []
  };

  const clone = await svc.createChannel({
    name: `${bundle.channel.name} clone`,
    mode_id: bundle.channel.mode_id,
    harness_id: bundle.channel.harness_id,
    engine_id: bundle.channel.engine_id,
    formats: bundle.formats.map(f => ({ ...f, targets: bundle.format_targets.filter(t => t.format === f.format).map(t => t.platform) })),
    settings: Object.fromEntries(bundle.settings.map(s => [s.key, s.value]))
  }, { userId: null, ip: 't' });

  const cloneFormat = await one({ text: `SELECT * FROM channel_formats WHERE channel_id=$1 AND format='short'`, values: [clone.id] });
  assert.equal(cloneFormat.max_duration_seconds, 45);
  assert.equal(cloneFormat.videos_per_week, 2);
  const cloneTargets = await q(`SELECT platform FROM channel_format_targets WHERE channel_id=$1`, [clone.id]);
  assert.deepEqual(cloneTargets.map(t => t.platform), ['youtube']);
  const cloneSetting = await one({ text: `SELECT value FROM channel_settings WHERE channel_id=$1 AND key='tone'`, values: [clone.id] });
  assert.equal(cloneSetting.value, 'calm');
});

test('retention: prunes by policy settings, keeps finals', async () => {
  if (!pool) return test.skip('db not available');
  const { id: genId } = await import('../src/db/ids.mjs');
  const { query } = await import('../src/db/pool.mjs');
  const workers = await import('../src/workers/index.mjs');

  // tighten policy to 1 day for the test
  await query({ text: `UPDATE app_settings SET value='1' WHERE key='retention.notifications_days'` });
  // seed old + fresh notifications
  await q(`INSERT INTO notifications (id, type, level, title, message) VALUES ($1,'info','info','old','x')`, [genId('ntf')]);
  await q(`INSERT INTO notifications (id, type, level, title, message) VALUES ($1,'info','info','fresh','x')`, [genId('ntf')]);
  await q(`UPDATE notifications SET created_at = now() - interval '10 days' WHERE title='old'`);

  // old + fresh artifacts (final video must survive)
  const prod = genId('prod');
  await q(`INSERT INTO productions (id, channel_id, format, title, mode_id, harness_id, engine_id) VALUES ($1,$2,'short','T','kinetic','kinetic_captions','ffmpeg')`, [prod, channelA]);
  await q(`INSERT INTO artifacts (id, channel_id, production_id, kind, path, mime) VALUES ($1,$2,$3,'srt','media/x/s.srt','text/plain')`, [genId('art'), channelA, prod]);
  await q(`INSERT INTO artifacts (id, channel_id, production_id, kind, path, mime) VALUES ($1,$2,$3,'video','media/x/v.mp4','video/mp4')`, [genId('art'), channelA, prod]);
  await q(`UPDATE artifacts SET created_at = now() - interval '30 days'`);

  const before = await q(`SELECT COUNT(*)::int AS n FROM notifications`);
  const pruned = await workers.retentionTick({ logger: { log: () => {} } });
  const after = await q(`SELECT COUNT(*)::int AS n FROM notifications`);
  assert.equal(before[0].n, after[0].n + 1);
  assert.equal(pruned.notifications, 1);
  assert.ok(pruned.intermediate_artifacts >= 1, 'srt artifact pruned');
  const kinds = await q(`SELECT kind FROM artifacts ORDER BY kind`);
  assert.deepEqual(kinds.map(k => k.kind), ['video'], 'final video kept');
  // last-run bookkeeping
  const lr = await q(`SELECT value FROM app_settings WHERE key='retention.last_run'`);
  assert.equal(lr.length, 1);
});

test('retention: never deletes a file outside DATA_DIR', async () => {
  if (!pool) return test.skip('db not available');
  const { id: genId } = await import('../src/db/ids.mjs');
  const { config } = await import('../src/config.mjs');
  const workers = await import('../src/workers/index.mjs');

  // A file that lives OUTSIDE the data directory, reached by an artifact
  // row whose stored path climbs out of it. The old sweep joined the
  // stored path onto DATA_DIR and deleted whatever came out — the same
  // class of bug as CS-02, in the one place that runs unattended.
  const precious = path.join(tmpDir, 'precious.txt');
  fs.writeFileSync(precious, 'not an artifact');
  const escaping = path.relative(config.dataDir, precious);
  assert.ok(escaping.startsWith('..'), 'the test path really does escape DATA_DIR');

  const prod = genId('prod');
  await q(`INSERT INTO productions (id, channel_id, format, title, mode_id, harness_id, engine_id) VALUES ($1,$2,'short','T','kinetic','kinetic_captions','ffmpeg')`, [prod, channelA]);
  const artId = genId('art');
  await q(`INSERT INTO artifacts (id, channel_id, production_id, kind, path, mime) VALUES ($1,$2,$3,'srt',$4,'text/plain')`, [artId, channelA, prod, escaping]);
  await q(`UPDATE artifacts SET created_at = now() - interval '30 days' WHERE id=$1`, [artId]);

  const pruned = await workers.retentionTick({ logger: { log: () => {}, warn: () => {} } });

  assert.ok(fs.existsSync(precious), 'a file outside DATA_DIR must survive the retention sweep');
  const rows = await q(`SELECT id FROM artifacts WHERE id=$1`, [artId]);
  assert.equal(rows.length, 1, 'the row is kept, so the bad path stays visible');
  assert.equal(pruned.skipped_artifacts, 1);

  fs.rmSync(precious, { force: true });
  await q(`DELETE FROM artifacts WHERE id=$1`, [artId]);
});

test('pipeline: the hook-short rule reads the channel_formats table', async () => {
  if (!pool) return test.skip('db not available');
  const { id: genId } = await import('../src/db/ids.mjs');
  const { hookShortEnabled } = await import('../src/pipeline/runner.mjs');

  // The channels row has no `formats` property — only the service-layer
  // getChannel() attaches one. The hook check used to read `channel.formats`
  // from the raw row, which was always undefined, so a long channel with
  // shorts_hook turned on silently produced no companion short.
  const ch = genId('ch');
  await q(`INSERT INTO channels (id, name, slug, mode_id, harness_id, engine_id, status)
           VALUES ($1,'Hook',$2,'kinetic','kinetic_captions','ffmpeg','active')`, [ch, `hook-${ch}`]);
  await q(`INSERT INTO channel_formats (id, channel_id, format, shorts_hook, enabled)
           VALUES ($1,$2,'long',TRUE,TRUE)`, [genId('cf'), ch]);
  await q(`INSERT INTO channel_formats (id, channel_id, format, shorts_hook, enabled)
           VALUES ($1,$2,'short',FALSE,TRUE)`, [genId('cf'), ch]);

  assert.equal(await hookShortEnabled(ch, { format: 'long', simulated: false }), true,
    'a long channel with shorts_hook and an enabled short format gets a companion short');
  assert.equal(await hookShortEnabled(ch, { format: 'short', simulated: false }), false,
    'a short production never gets a hook short');
  assert.equal(await hookShortEnabled(ch, { format: 'long', simulated: true }), false,
    'a simulated production never gets a hook short');

  // the long format without the hook flag → no companion short
  await q(`UPDATE channel_formats SET shorts_hook=FALSE WHERE channel_id=$1 AND format='long'`, [ch]);
  assert.equal(await hookShortEnabled(ch, { format: 'long', simulated: false }), false,
    'the hook flag is what turns the companion short on');

  // the hook flag on, but no short format on the channel → no companion short
  await q(`UPDATE channel_formats SET shorts_hook=TRUE WHERE channel_id=$1 AND format='long'`, [ch]);
  await q(`UPDATE channel_formats SET enabled=FALSE WHERE channel_id=$1 AND format='short'`, [ch]);
  assert.equal(await hookShortEnabled(ch, { format: 'long', simulated: false }), false,
    'a disabled short format means no companion short');

  // another channel's settings never leak into this one
  const other = genId('ch');
  await q(`INSERT INTO channels (id, name, slug, mode_id, harness_id, engine_id, status)
           VALUES ($1,'Other',$2,'kinetic','kinetic_captions','ffmpeg','active')`, [other, `other-${other}`]);
  assert.equal(await hookShortEnabled(other, { format: 'long', simulated: false }), false);
});

test('publish windows: malformed values are rejected and never move the slot', async () => {
  if (!pool) return test.skip('db not available');
  const { validPublishWindows, isValidPublishWindow, validateChannelDraft } = await import('../src/domain/channels/service.mjs');
  const { nextSlot } = await import('../src/domain/publishing/planner.mjs');

  assert.equal(isValidPublishWindow('09:00'), true);
  assert.equal(isValidPublishWindow('9:00'), true);
  assert.equal(isValidPublishWindow('23:59'), true);
  assert.equal(isValidPublishWindow('24:00'), false);
  assert.equal(isValidPublishWindow('09:60'), false);
  assert.equal(isValidPublishWindow('nine'), false);
  assert.deepEqual(validPublishWindows(['09:00', '99:00', 'x', '18:30']), ['09:00', '18:30']);

  // the scheduler: setUTCHours(99) rolls forward four days, so one bad
  // window moved the publish slot clean out of the week
  const from = new Date('2026-03-02T00:00:00.000Z');
  assert.equal(nextSlot({ windows: ['09:00'], from }).toISOString(), '2026-03-02T09:00:00.000Z');
  const badSlot = nextSlot({ windows: ['99:00'], from });
  assert.equal(badSlot.toISOString(), new Date(from.getTime() + 3600_000).toISOString(),
    'a malformed window is ignored — the default slot applies, not a day four away');

  // and the API refuses to store one in the first place
  const v = await validateChannelDraft({
    name: 'Windows', mode_id: 'kinetic',
    formats: [{ format: 'short', aspect_ratio: '9:16', max_duration_seconds: 60, publish_windows: ['99:00'] }]
  });
  assert.ok(v.errors.some(e => /99:00/.test(e)), 'an unusable publish window is a validation error');
});

test('scheduler: the channel\'s own format settings drive the queue', async () => {
  if (!pool) return test.skip('db not available');
  const { id: genId } = await import('../src/db/ids.mjs');
  const { schedulerTick } = await import('../src/workers/index.mjs');

  const ch = genId('ch');
  await q(`INSERT INTO channels (id, name, slug, mode_id, harness_id, engine_id, status)
           VALUES ($1,'Sched',$2,'kinetic','kinetic_captions','ffmpeg','active')`, [ch, `sched-${ch}`]);
  // one video a week, at 23:30 for shorts and 07:15 for longs — the
  // scheduler used to hardcode "09:00"/"18:00"/"10:00" and ignore both
  // publish_windows and videos_per_week, so every configured schedule
  // was decorative and every video landed in the same slot.
  await q(`INSERT INTO channel_formats (id, channel_id, format, publish_windows, videos_per_week, enabled)
           VALUES ($1,$2,'short','["23:30"]',1,TRUE)`, [genId('cf'), ch]);
  await q(`INSERT INTO channel_formats (id, channel_id, format, publish_windows, videos_per_week, enabled)
           VALUES ($1,$2,'long','["07:15"]',1,TRUE)`, [genId('cf'), ch]);

  const longIdea = genId('idea');
  const shortOne = genId('idea');
  const shortTwo = genId('idea');
  await q(`INSERT INTO content_ideas (id, channel_id, title, format) VALUES ($1,$2,'Long one','long')`, [longIdea, ch]);
  await q(`INSERT INTO content_ideas (id, channel_id, title, format) VALUES ($1,$2,'Short one','short')`, [shortOne, ch]);
  await q(`INSERT INTO content_ideas (id, channel_id, title, format) VALUES ($1,$2,'Short two','short')`, [shortTwo, ch]);

  await schedulerTick(); // one idea per enabled format
  await schedulerTick(); // the second short

  const rows = await q(`SELECT gj.idea_id, gj.format, i.format AS idea_format, j.run_at
                        FROM generation_jobs gj
                        JOIN content_ideas i ON i.id = gj.idea_id
                        JOIN jobs j ON j.payload->>'generationJobId' = gj.id
                        WHERE gj.channel_id=$1`, [ch]);
  assert.equal(rows.length, 3, 'every new idea was queued');
  for (const r of rows) {
    assert.equal(r.format, r.idea_format, 'the job uses the idea\'s own format, not the channel row\'s');
  }

  const longJob = rows.find(r => r.idea_id === longIdea);
  assert.equal(longJob.format, 'long');
  assert.equal(new Date(longJob.run_at).getUTCHours(), 7, 'the long job runs in the channel\'s 07:15 window');
  assert.equal(new Date(longJob.run_at).getUTCMinutes(), 15);

  const shorts = rows.filter(r => r.format === 'short').map(r => new Date(r.run_at)).sort((a, b) => a - b);
  assert.equal(shorts.length, 2);
  for (const s of shorts) {
    assert.equal(s.getUTCHours(), 23, 'the short jobs run in the channel\'s 23:30 window');
    assert.equal(s.getUTCMinutes(), 30);
  }
  // one video a week → the two shorts are a week apart, not in one slot
  assert.equal(Math.round((shorts[1] - shorts[0]) / 86400_000), 7, 'videos_per_week spreads the queue');
});

test('backup/restore: full roundtrip restores deleted rows', async () => {
  if (!pool) return test.skip('db not available');
  const { dumpDatabase, restoreDatabase } = await import('../src/domain/backup/service.mjs');

  // a real database always holds exactly one owner (migration 011), so a
  // real dump always satisfies the restore guard — this environment has to
  // create one to look like reality
  const { id: genId } = await import('../src/db/ids.mjs');
  const ownerRow = { id: genId('usr') };
  await q(`INSERT INTO users (id, email, name, password_hash, role) VALUES ($1,$2,'Owner','x','owner')`,
    [ownerRow.id, `owner-${ownerRow.id}@x.test`]);

  // channelA and its rows exist from earlier tests — snapshot them
  const dump = await dumpDatabase();
  assert.equal(dump.format, 'cca-backup');
  assert.ok(Object.keys(dump.tables).length >= 37, 'all tables covered');
  assert.equal(dump.tableCounts.channels, dump.tables.channels.length, 'header counts match the arrays');
  const channelsBefore = dump.tables.channels.length;
  assert.ok(channelsBefore >= 2, 'snapshot contains the channels created by earlier tests');

  // destroy: wipe channels cascade
  await q(`DELETE FROM channels`);
  assert.equal((await q(`SELECT COUNT(*)::int AS n FROM channels`))[0].n, 0);

  // a tampered/truncated dump is refused before any TRUNCATE runs
  const tampered = structuredClone(dump);
  tampered.tableCounts.channels = 999;
  await assert.rejects(() => restoreDatabase({ dump: tampered, snapshot: false }), /integrity check failed/);

  // restore from the in-memory dump and verify
  const restored = await restoreDatabase({ dump, snapshot: false });
  assert.equal(restored.channels, channelsBefore);
  const after = await q(`SELECT id FROM channels WHERE id=$1`, [channelA]);
  assert.equal(after.length, 1, 'channelA restored');
  const formats = await q(`SELECT format FROM channel_formats WHERE channel_id=$1`, [channelA]);
  assert.equal(formats.length, 1);

  // dump → restore roundtrips array columns too (webhooks.events)
  const hooks = await q(`SELECT events FROM webhooks WHERE channel_id=$1`, [channelA]);
  assert.ok(hooks.length >= 1);
  assert.ok(Array.isArray(hooks[0].events));

  await q(`DELETE FROM users WHERE id=$1`, [ownerRow.id]);
});

test('pipeline: a job can hold exactly one production, one row per scene, one artifact per kind', async () => {
  if (!pool) return test.skip('db not available');
  const { id: genId } = await import('../src/db/ids.mjs');
  const chId = genId('ch');
  await q(`INSERT INTO channels (id, name, slug, mode_id, harness_id, engine_id, status)
           VALUES ($1,'Integrity','integrity-ch','kinetic','kinetic_captions','ffmpeg','active')`, [chId]);
  const jobId = genId('gj');
  await q(`INSERT INTO generation_jobs (id, channel_id, format, topic) VALUES ($1,$2,'short','t')`, [jobId, chId]);
  const prodId = genId('prod');
  await q(`INSERT INTO productions (id, channel_id, job_id, format, title, mode_id, harness_id, engine_id)
           VALUES ($1,$2,$3,'short','A','kinetic','kinetic_captions','ffmpeg')`, [prodId, chId, jobId]);
  // the resumed run's second INSERT for the same job used to succeed and
  // leave two productions on one job — the runner then picked either
  await assert.rejects(
    () => q(`INSERT INTO productions (id, channel_id, job_id, format, title, mode_id, harness_id, engine_id)
             VALUES ($1,$2,$3,'short','B','kinetic','kinetic_captions','ffmpeg')`, [genId('prod'), chId, jobId]),
    /duplicate key|unique constraint/
  );
  // the same scene position twice used to duplicate every scene on a resume
  await q(`INSERT INTO production_scenes (id, production_id, idx, narration) VALUES ($1,$2,0,'a')`, [genId('scn'), prodId]);
  await assert.rejects(
    () => q(`INSERT INTO production_scenes (id, production_id, idx, narration) VALUES ($1,$2,0,'b')`, [genId('scn'), prodId]),
    /duplicate key|unique constraint/
  );
  // and stageQA re-running used to append a second copy of every artifact
  await q(`INSERT INTO artifacts (id, channel_id, production_id, kind, path) VALUES ($1,$2,$3,'video','m/v')`, [genId('art'), chId, prodId]);
  await assert.rejects(
    () => q(`INSERT INTO artifacts (id, channel_id, production_id, kind, path) VALUES ($1,$2,$3,'video','m/v2')`, [genId('art'), chId, prodId]),
    /duplicate key|unique constraint/
  );
  await q(`DELETE FROM channels WHERE id=$1`, [chId]);
});

test('media: a symlink inside DATA_DIR cannot point the route outside it', async () => {
  if (!pool) return test.skip('db not available');
  const express = (await import('express')).default;
  const { registerMediaRoute, mediaUrl } = await import('../src/media/storage.mjs');
  const { config } = await import('../src/config.mjs');

  // a secret outside the media tree, and a symlink to it inside it
  const secretPath = path.join(tmpDir, 'secret.txt');
  fs.writeFileSync(secretPath, 'top secret');
  const linkPath = path.join(config.dataDir, 'media', 'leak.bin');
  fs.mkdirSync(path.dirname(linkPath), { recursive: true });
  try { fs.symlinkSync(secretPath, linkPath); } catch { /* re-run: already there */ }

  const app = express();
  registerMediaRoute(app);
  const server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  try {
    // a real token for the symlinked path (the token's HMAC is valid; the
    // symlink is the attack)
    const url = mediaUrl(path.relative(config.dataDir, linkPath));
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`);
    assert.equal(res.status, 403, `a symlink out of DATA_DIR must be refused (got ${res.status})`);
    assert.equal(await res.text(), JSON.stringify({ error: 'forbidden' }));

    // a normal file inside the tree still serves
    const realPath = path.join(config.dataDir, 'media', 'ok.bin');
    fs.writeFileSync(realPath, 'video bytes');
    const ok = await fetch(`http://127.0.0.1:${server.address().port}${mediaUrl(path.relative(config.dataDir, realPath))}`);
    assert.equal(ok.status, 200);
    assert.equal(await ok.text(), 'video bytes');

    // traversal is still refused
    const escaped = await fetch(`http://127.0.0.1:${server.address().port}${mediaUrl('../secret.txt')}`);
    assert.equal(escaped.status, 403);
  } finally {
    await new Promise(r => server.close(r));
    fs.rmSync(linkPath, { force: true });
  }
});

test('review: the fact-review gate records the reviewer as the claim verifier', async () => {
  if (!pool) return test.skip('db not available');
  const { approveProduction } = await import('../src/domain/publishing/planner.mjs');
  const { id: genId } = await import('../src/db/ids.mjs');
  const chId = genId('ch'), prodId = genId('prod'), userId = genId('usr');
  await q(`INSERT INTO users (id, email, name, password_hash, role) VALUES ($1,$2,'R','x','admin')`, [userId, `rv-${userId}@x.test`]);
  // gates.factReview on: claims must be resolved by the reviewer's approval
  await q(`INSERT INTO channels (id, name, slug, mode_id, harness_id, engine_id, status, gates)
           VALUES ($1,'Facts','facts-ch','kinetic','kinetic_captions','ffmpeg','active','{"factReview":true}')`, [chId]);
  const video = path.join(tmpDir, 'data', 'media', chId, prodId);
  fs.mkdirSync(video, { recursive: true });
  const videoPath = path.join(video, 'video.mp4');
  fs.writeFileSync(videoPath, 'x');
  await q(`INSERT INTO productions (id, channel_id, format, title, mode_id, harness_id, engine_id, status, simulated, video_path, provenance)
           VALUES ($1,$2,'short','Claims video','kinetic','kinetic_captions','ffmpeg','needs_review',FALSE,$3,$4)`,
    [prodId, chId, videoPath, JSON.stringify({ claims: [{ claim: 'the sky is blue', type: 'fact', verified: false, source: null }], visuals: [] })]);

  await approveProduction(prodId, { userId, ip: '127.0.0.1' });
  const row = (await q(`SELECT provenance, status FROM productions WHERE id=$1`, [prodId]))[0];
  assert.equal(row.status, 'approved');
  assert.equal(row.provenance.claims.length, 1);
  assert.equal(row.provenance.claims[0].verified, true, 'the approval is the verification event');
  assert.equal(row.provenance.claims[0].verified_by, userId);
  await q(`DELETE FROM channels WHERE id=$1`, [chId]);
});

// ── settings honesty round (11 Dec 2026 user call) ──────────────────────

test('settings: updateChannel validates timezone, gates, caps and brand keys', { timeout: 30_000 }, async () => {
  if (!pool) return test.skip('db not available');
  const { updateChannel, createChannel } = await import('../src/domain/channels/service.mjs');
  const { id: genId } = await import('../src/db/ids.mjs');
  const ch = await createChannel({
    name: 'Honesty', mode_id: 'clips',
    formats: [{ format: 'short', aspect_ratio: '9:16', max_duration_seconds: 60, targets: [] }]
  }, { userId: null, ip: '127.0.0.1' });
  const chId = ch.id;

  // a typo'd IANA zone is refused — it used to be stored and silently
  // ignored by the scheduler's unread _timezone parameter
  await assert.rejects(() => updateChannel(chId, { timezone: 'Europe/Berln' }, {}), /valid IANA zone/);
  await assert.rejects(() => updateChannel(chId, { language: 'not a code!' }, {}), /BCP-47/);
  await assert.rejects(() => updateChannel(chId, { cost_mode: 'cheap' }, {}), /cost_mode/);
  await assert.rejects(() => updateChannel(chId, { monthly_budget_cap: -5 }, {}), /positive number/);
  await assert.rejects(() => updateChannel(chId, { gates: { nonsense: true } }, {}), /unknown gate/);
  await assert.rejects(() => updateChannel(chId, { gates: { factReview: 'maybe' } }, {}), /true or false/);
  await assert.rejects(() => updateChannel(chId, { brand: { inject: 'x' } }, {}), /unknown brand key/);

  // the good path persists
  const updated = await updateChannel(chId, {
    timezone: 'Europe/Berlin', language: 'de',
    monthly_budget_cap: 20, dry_run: true,
    gates: { approvalRequired: false, factReview: true },
    brand: { cta: 'Follow for more', bannedTopics: 'politics, crypto' }
  }, {});
  assert.equal(updated.timezone, 'Europe/Berlin');
  assert.equal(updated.language, 'de');
  assert.equal(Number(updated.monthly_budget_cap), 20);
  assert.equal(updated.dry_run, true);
  assert.equal(updated.gates.approvalRequired, false);
  assert.equal(updated.brand.bannedTopics, 'politics, crypto');
  await q(`DELETE FROM channels WHERE id=$1`, [chId]);
});

test('clips mode: every cut becomes a reviewable production with real QA', { timeout: 30_000 }, async () => {
  if (!pool) return test.skip('db not available');
  const { createChannel } = await import('../src/domain/channels/service.mjs');
  const { createClipProductions } = await import('../src/domain/clips/clips-mode.mjs');
  const { id: genId } = await import('../src/db/ids.mjs');
  const ch = await createChannel({
    name: 'Clipper', mode_id: 'clips',
    formats: [{ format: 'short', aspect_ratio: '9:16', max_duration_seconds: 60, targets: [] }]
  }, { userId: null, ip: '127.0.0.1' });

  const importId = genId('imp');
  await q(
    `INSERT INTO source_imports (id, channel_id, source_url, video_id, status, stage)
     VALUES ($1,$2,'https://youtu.be/test','test','ready','done')`,
    [importId, ch.id]
  );
  const clipId = genId('clip');
  await q(
    `INSERT INTO source_clips (id, import_id, start_seconds, end_seconds, duration_seconds, score, video_path)
     VALUES ($1,$2,10,40,30,7.5,'media/sources/x/${clipId}.mp4')`,
    [clipId, importId]
  );

  const created = await createClipProductions({
    channelId: ch.id, importId,
    clips: [{ id: clipId, title: 'the hook moment', hook: 'you will not believe', score: 7.5, reason: 'question hook', captionError: null, duration: 30, text: 'the transcript' }],
    sourceTitle: 'source video', sourceUrl: 'https://youtu.be/test'
  });
  assert.equal(created.length, 1);

  const prod = (await q(`SELECT * FROM productions WHERE id=$1`, [created[0].id]))[0];
  assert.ok(prod, 'the production row exists');
  assert.equal(prod.mode_id, 'clips');
  assert.equal(prod.status, 'needs_review');
  assert.equal(prod.review_status, 'pending');
  assert.equal(prod.title, 'the hook moment');
  assert.equal(Number(prod.duration_seconds), 30);
  assert.equal(prod.video_path, `media/sources/x/${clipId}.mp4`);
  assert.equal(prod.provenance.visuals[0].source, 'https://youtu.be/test');
  // QA is real: file_rendered + duration_within_bounds + captions_burned
  assert.equal(prod.quality.checks.length, 3);
  assert.equal(prod.quality.passed, true);
  // the back-link column from migration 012
  const clip = (await q(`SELECT production_id FROM source_clips WHERE id=$1`, [clipId]))[0];
  assert.equal(clip.production_id, prod.id);
  // and the review inbox knows about it
  const notif = (await q(`SELECT type FROM notifications WHERE channel_id=$1 AND data->>'import_id'=$2`, [ch.id, importId]))[0];
  assert.equal(notif?.type, 'review_required');
  await q(`DELETE FROM channels WHERE id=$1`, [ch.id]);
});

test('clips mode: a caption failure flags the production instead of passing silently', { timeout: 30_000 }, async () => {
  if (!pool) return test.skip('db not available');
  const { createChannel } = await import('../src/domain/channels/service.mjs');
  const { createClipProductions } = await import('../src/domain/clips/clips-mode.mjs');
  const { id: genId } = await import('../src/db/ids.mjs');
  const ch = await createChannel({
    name: 'ClipperFlags', mode_id: 'clips',
    formats: [{ format: 'short', aspect_ratio: '9:16', max_duration_seconds: 60, targets: [] }]
  }, { userId: null, ip: '127.0.0.1' });
  const importId = genId('imp');
  await q(
    `INSERT INTO source_imports (id, channel_id, source_url, video_id, status, stage)
     VALUES ($1,$2,'https://youtu.be/test2','test2','ready','done')`,
    [importId, ch.id]
  );
  const clipId = genId('clip');
  await q(
    `INSERT INTO source_clips (id, import_id, start_seconds, end_seconds, duration_seconds, score, video_path, score_breakdown)
     VALUES ($1,$2,0,90,90,5.1,'media/sources/y/${clipId}.mp4', jsonb_build_object('captionError','ffmpeg died'))`,
    [clipId, importId]
  );
  const created = await createClipProductions({
    channelId: ch.id, importId,
    clips: [{ id: clipId, title: 'too long', hook: '', score: 5.1, reason: '', captionError: 'ffmpeg died', duration: 90, text: '' }],
    sourceTitle: 'source', sourceUrl: 'https://youtu.be/test2'
  });
  const prod = (await q(`SELECT * FROM productions WHERE id=$1`, [created[0].id]))[0];
  // failed QA → needs_attention, never approvable — the caption failure and
  // the 90s-over-60s-bound both surface as failed checks
  assert.equal(prod.status, 'needs_attention');
  assert.equal(prod.simulated, true);
  const failed = prod.quality.checks.filter(c => !c.ok).map(c => c.name);
  assert.ok(failed.includes('captions_burned'), `captions_burned in failed checks: ${failed.join(',')}`);
  assert.ok(failed.includes('duration_within_bounds'), `duration_within_bounds in failed checks: ${failed.join(',')}`);
  // and the clip row itself records the caption error (score_breakdown)
  const clip = (await q(`SELECT score_breakdown FROM source_clips WHERE id=$1`, [clipId]))[0];
  assert.equal(clip.score_breakdown.captionError, 'ffmpeg died');
  await q(`DELETE FROM channels WHERE id=$1`, [ch.id]);
});

test('clips mode: approvalRequired OFF auto-approves QA-passed cuts (wizard promise kept)', { timeout: 30_000 }, async () => {
  if (!pool) return test.skip('db not available');
  const { createChannel, updateChannel } = await import('../src/domain/channels/service.mjs');
  const { createClipProductions } = await import('../src/domain/clips/clips-mode.mjs');
  const { id: genId } = await import('../src/db/ids.mjs');
  const ch = await createChannel({
    name: 'ClipperAuto', mode_id: 'clips',
    formats: [{ format: 'short', aspect_ratio: '9:16', max_duration_seconds: 60, targets: [] }],
    gates: { approvalRequired: false }
  }, { userId: null, ip: '127.0.0.1' });
  const importId = genId('imp');
  await q(
    `INSERT INTO source_imports (id, channel_id, source_url, video_id, status, stage)
     VALUES ($1,$2,'https://youtu.be/test3','test3','ready','done')`,
    [importId, ch.id]
  );
  const clipId = genId('clip');
  await q(
    `INSERT INTO source_clips (id, import_id, start_seconds, end_seconds, duration_seconds, score, video_path)
     VALUES ($1,$2,5,35,30,8.2,'media/sources/z/${clipId}.mp4')`,
    [clipId, importId]
  );
  const created = await createClipProductions({
    channelId: ch.id, importId,
    clips: [{ id: clipId, title: 'clean cut', hook: '', score: 8.2, reason: 'payoff line', captionError: null, duration: 30, text: '' }],
    sourceTitle: 'source', sourceUrl: 'https://youtu.be/test3'
  });
  assert.equal(created.length, 1);
  assert.equal(created[0].autoApproved, true, 'QA-passed cut on a gate-off channel is auto-approved');
  const prod = (await q(`SELECT status, review_status FROM productions WHERE id=$1`, [created[0].id]))[0];
  assert.equal(prod.status, 'approved');
  assert.equal(prod.review_status, 'approved');
  // the auto-approve notification is the publish-queued one, not review_required
  const notif = (await q(`SELECT type FROM notifications WHERE channel_id=$1 AND data->>'import_id'=$2`, [ch.id, importId]))[0];
  assert.equal(notif?.type, 'publish_queued');
  await q(`DELETE FROM channels WHERE id=$1`, [ch.id]);
});

test('channel settings: PATCH persists channel_settings KV (stickman variant) with validation', { timeout: 30_000 }, async () => {
  if (!pool) return test.skip('db not available');
  const { createChannel, updateChannel } = await import('../src/domain/channels/service.mjs');
  const ch = await createChannel({
    name: 'StickSettings', mode_id: 'stickman',
    formats: [{ format: 'short', aspect_ratio: '9:16', max_duration_seconds: 60, targets: [] }],
    settings: { stickman_variant: '2d' }
  }, { userId: null, ip: '127.0.0.1' });

  // the wizard's one-time pick is now PATCHable — and validated
  await assert.rejects(() => updateChannel(ch.id, { settings: { stickman_variant: '4d' } }, {}), /2d.*3d|stickman_variant/);
  await assert.rejects(() => updateChannel(ch.id, { settings: { nonsense: true } }, {}), /unknown channel setting/);

  const updated = await updateChannel(ch.id, { settings: { stickman_variant: '3d' } }, {});
  assert.equal(updated.settings.stickman_variant, '3d', 'the variant change is visible through getChannel');
  await q(`DELETE FROM channels WHERE id=$1`, [ch.id]);
});

test('teardown', async () => {
  const { pool } = await import('../src/db/pool.mjs');
  const { stopNotificationListener } = await import('../src/domain/notifications/service.mjs');
  await stopNotificationListener().catch(() => {});
  await pool.end().catch(() => {});
  if (socketServer) await socketServer.stop().catch(() => {});
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
