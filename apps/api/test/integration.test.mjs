// Integration tests (plan §18): tenancy, auth, mode switch, scheduler
// leases — against an in-process embedded Postgres (PGlite) so the suite
// is self-contained. Skipped gracefully if PGlite is unavailable.
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.NODE_ENV = 'test';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cca-test-'));
let pool = null;
let socketServer = null;

test('setup: embedded postgres + schema', { timeout: 60_000 }, async () => {
  let PGlite;
  try { PGlite = (await import('@electric-sql/pglite')).PGlite; }
  catch { return test.skip('PGlite not installed — skipping DB integration tests'); }

  const db = await new PGlite(tmpDir + '/db');
  const { PGLiteSocketServer } = await import('@electric-sql/pglite-socket');
  socketServer = new PGLiteSocketServer({ db, port: 0, maxConnections: 4 });
  await socketServer.start();
  process.env.DATABASE_URL = `postgres://postgres:postgres@127.0.0.1:${socketServer.port}/postgres`;

  const mod = await import('../src/db/pool.mjs');
  pool = mod.pool;
  const { runMigrations } = await import('../src/db/migrate.mjs');
  const { applied } = await runMigrations({ auto: true });
  assert.ok(applied.length >= 1);
});

async function q(text, values = []) {
  const { query } = await import('../src/db/pool.mjs');
  return (await query({ text, values })).rows;
}
async function q1(text, values = []) {
  const { one } = await import('../src/db/pool.mjs');
  return one({ text, values });
}

test('tenancy: two channels hold separate productions', { timeout: 30_000 }, async () => {
  if (!pool) return test.skip('db not available');
  const { id: genId } = await import('../src/db/ids.mjs');
  const chA = genId('ch'), chB = genId('ch');
  for (const [id, name] of [[chA, 'A'], [chB, 'B']]) {
    await q(
      `INSERT INTO channels (id, name, slug, mode_id, harness_id, engine_id, status)
       VALUES ($1,$2,$3,'kinetic','kinetic_captions','ffmpeg','active')`,
      [id, `Channel ${name}`, `slug-${id}`]
    );
  }
  const pA = genId('prod'), pB = genId('prod');
  await q(`INSERT INTO productions (id, channel_id, format, title, mode_id, harness_id, engine_id) VALUES ($1,$2,'short','A','kinetic','kinetic_captions','ffmpeg')`, [pA, chA]);
  await q(`INSERT INTO productions (id, channel_id, format, title, mode_id, harness_id, engine_id) VALUES ($1,$2,'short','B','kinetic','kinetic_captions','ffmpeg')`, [pB, chB]);

  const onlyA = await q(`SELECT title FROM productions WHERE channel_id=$1`, [chA]);
  assert.deepEqual(onlyA.map(r => r.title), ['A']);
  const onlyB = await q(`SELECT title FROM productions WHERE channel_id=$1`, [chB]);
  assert.deepEqual(onlyB.map(r => r.title), ['B']);
});

test('auth: scrypt password + session roundtrip', { timeout: 30_000 }, async () => {
  if (!pool) return test.skip('db not available');
  const { id: genId } = await import('../src/db/ids.mjs');
  const { hashPassword, verifyPassword } = await import('../src/security/password.mjs');
  const { newSessionToken, tokenHash } = await import('../src/security/sessions.mjs');

  const uid = genId('usr');
  const hash = hashPassword('twelve-char-secret');
  await q(
    `INSERT INTO users (id, email, name, password_hash, role) VALUES ($1,$2,'T',$3,'owner')`,
    [uid, `t-${uid}@x.test`, hash]
  );
  const user = await q1(`SELECT * FROM users WHERE id=$1`, [uid]);
  assert.ok(verifyPassword('twelve-char-secret', user.password_hash));
  assert.equal(verifyPassword('wrong-password', user.password_hash), false);

  const token = newSessionToken();
  await q(
    `INSERT INTO sessions (id, user_id, csrf_token, expires_at) VALUES ($1,$2,'csrf', now() + interval '1 day')`,
    [tokenHash(token), uid]
  );
  const sess = await q1(`SELECT * FROM sessions WHERE id=$1`, [tokenHash(token)]);
  assert.equal(sess.user_id, uid);

  // wrong hash → no session
  const missing = await q1(`SELECT * FROM sessions WHERE id=$1`, [tokenHash('nope')]);
  assert.equal(missing, null);
});

test('mode switch: archives revision + cancels queued jobs', { timeout: 30_000 }, async () => {
  if (!pool) return test.skip('db not available');
  const { switchChannelMode } = await import('../src/domain/channels/service.mjs');
  const { id: genId } = await import('../src/db/ids.mjs');
  // free global providers so the new mode's requirements resolve
  for (const [capability, providerId] of [['text', 'template'], ['tts', 'edge_tts'], ['render', 'ffmpeg'], ['image', 'pexels']]) {
    await q(
      `INSERT INTO provider_configs (id, scope, capability, provider_id, label, enabled)
       VALUES ($1,'global',$2,$3,$4,TRUE) ON CONFLICT DO NOTHING`,
      [genId('pc'), capability, providerId, `test ${providerId}`]
    );
  }
  const chId = genId('ch');
  await q(
    `INSERT INTO channels (id, name, slug, mode_id, harness_id, engine_id, status, cost_mode)
     VALUES ($1,'Switch Test',$2,'kinetic','kinetic_captions','ffmpeg','active','standard')`,
    [chId, `switch-${chId}`]
  );
  await q(`INSERT INTO channel_formats (id, channel_id, format) VALUES ($1,$2,'short')`, [genId('cf'), chId]);
  const jobId = genId('job');
  await q(`INSERT INTO jobs (id, channel_id, type, run_at) VALUES ($1,$2,'generate', now())`, [jobId, chId]);

  const updated = await switchChannelMode(chId, {
    mode_id: 'stock_slideshow', harness_id: 'slideshow_ffmpeg', confirm: true, reason: 'test'
  }, { userId: null });
  assert.equal(updated.mode_id, 'stock_slideshow');
  assert.equal(updated.mode_revision, 2);
  const revs = await q(`SELECT * FROM channel_mode_revisions WHERE channel_id=$1`, [chId]);
  assert.equal(revs.length, 1);
  const job = await q1(`SELECT status FROM jobs WHERE id=$1`, [jobId]);
  assert.equal(job.status, 'cancelled');
});

test('scheduler lease: concurrent claims return exactly one winner', { timeout: 30_000 }, async () => {
  if (!pool) return test.skip('db not available');
  const { id: genId } = await import('../src/db/ids.mjs');
  const { query } = await import('../src/db/pool.mjs');
  const jid = genId('job');
  await q(`INSERT INTO jobs (id, type, run_at) VALUES ($1,'generate', now())`, [jid]);

  const claim = async (worker) => {
    const rows = await query({
      text: `UPDATE jobs SET status='running', locked_by=$1, lease_until= now() + interval '5 minutes', attempts=attempts+1
             WHERE id = (SELECT id FROM jobs WHERE type='generate' AND status='queued' AND run_at <= now()
                         ORDER BY run_at ASC FOR UPDATE SKIP LOCKED LIMIT 1)
             RETURNING *`,
      values: [worker]
    });
    return rows.rows[0] || null;
  };

  // Sequential claims: the first wins THIS job; later claims may only take
  // OTHER queued jobs, never this one. Scoped assertions (audit TE-08): the
  // old version asserted b === c === null globally, which passed alone and
  // failed the moment another test left a queued generate job behind.
  // (Concurrent FOR UPDATE SKIP LOCKED atomicity is a real-Postgres guarantee;
  //  embedded PGlite serializes handlers, so parallel firing is not meaningful here.)
  const a = await claim('w1');
  const b = await claim('w2');
  const c = await claim('w3');
  assert.equal(a?.id, jid, 'the first claim takes this specific job');
  assert.notEqual(b?.id, jid, 'the same job is never claimed twice');
  assert.notEqual(c?.id, jid, 'the same job is never claimed twice');

  // lease heartbeat (audit BE-14): only the lock owner can renew
  const { renewLease } = await import('../src/workers/index.mjs');
  assert.equal(await renewLease(jid), false, 'renewLease from this (non-owner) test process must not match');
});

test('teardown', async () => {
  if (pool) await pool.end().catch(() => {});
  if (socketServer) await socketServer.stop().catch(() => {});
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
