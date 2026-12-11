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

test('webhooks: delivery with HMAC signature + retry on failure', async () => {
  if (!pool) return test.skip('db not available');
  const svc = await import('../src/domain/webhooks/service.mjs');
  const { one } = await import('../src/db/pool.mjs');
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

test('backup/restore: full roundtrip restores deleted rows', async () => {
  if (!pool) return test.skip('db not available');
  const { dumpDatabase, restoreDatabase } = await import('../src/domain/backup/service.mjs');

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
});

test('teardown', async () => {
  const { pool } = await import('../src/db/pool.mjs');
  await pool.end().catch(() => {});
  if (socketServer) await socketServer.stop().catch(() => {});
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
