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
  // The claim below orders by `run_at ASC`, so "the first claim takes THIS
  // job" is only true when this job is the oldest due one. Inserting at
  // `now()` made the assertion order-dependent: any earlier test that left a
  // queued generate job behind (they all run in the same database) won the
  // claim instead, and the test failed or passed depending on how long the
  // file had been running. Pin the job strictly ahead of every queued job
  // instead of relaxing the assertion.
  await q(
    `INSERT INTO jobs (id, type, run_at)
     SELECT $1, 'generate',
            coalesce((SELECT min(run_at) FROM jobs WHERE type='generate' AND status='queued'), now())
              - interval '1 minute'`,
    [jid]
  );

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

test('sessions: rotation, last seen, and revoke-everywhere (SEC-21)', { timeout: 60_000 }, async () => {
  if (!pool) return test.skip('db not available');
  const { id: genId } = await import('../src/db/ids.mjs');
  const { hashPassword } = await import('../src/security/password.mjs');
  const { tokenHash } = await import('../src/security/sessions.mjs');
  const {
    createSession, listSessions, revokeOtherSessions, revokeSession, rotateSession,
    sessionDueForRotation, sessionIsCurrent, touchSession: touch
  } = await import('../src/domain/auth/sessions.mjs');

  const uid = genId('usr');
  await q(`INSERT INTO users (id, email, name, password_hash, role) VALUES ($1,$2,'Rot',$3,'editor')`,
    [uid, `rot-${uid}@x.test`, hashPassword('twelve-char-secret')]);

  const s1 = await createSession(uid, { ip: '10.0.0.1', headers: { 'user-agent': 'test/1' } });
  const s2 = await createSession(uid, { ip: '10.0.0.2', headers: { 'user-agent': 'test/2' } });
  const id1 = tokenHash(s1.token);
  const id2 = tokenHash(s2.token);
  const row1 = await q1(`SELECT * FROM sessions WHERE id=$1`, [id1]);
  assert.equal(row1.user_id, uid);
  assert.ok(row1.last_seen_at, 'last_seen_at is populated on create');

  // a fresh session is not due for rotation
  assert.equal(sessionDueForRotation(row1), false);
  assert.equal(sessionIsCurrent(row1), true);

  // age it past the interval, then rotate: the id changes, the deadline does not
  await q(`UPDATE sessions SET last_rotated_at = now() - interval '2 days' WHERE id=$1`, [id1]);
  const aged = await q1(`SELECT * FROM sessions WHERE id=$1`, [id1]);
  assert.equal(sessionDueForRotation(aged), true);
  const rotated = await rotateSession(aged);
  assert.ok(rotated?.token, 'rotation returns a new token');
  assert.notEqual(rotated.id, id1);
  const newRow = await q1(`SELECT * FROM sessions WHERE id=$1`, [rotated.id]);
  assert.equal(newRow.user_id, uid);
  assert.equal(newRow.csrf_token, row1.csrf_token, 'csrf binding survives rotation');
  assert.equal(
    new Date(newRow.expires_at).toISOString(),
    new Date(row1.expires_at).toISOString(),
    'rotation must not extend the absolute expiry'
  );
  // losing the race is a no-op, not a second live token
  assert.equal(await rotateSession(aged), null);
  // the retired id keeps working only inside the grace window
  const retired = await q1(`SELECT * FROM sessions WHERE id=$1`, [id1]);
  assert.equal(retired.rotated_to, rotated.id);
  assert.equal(sessionIsCurrent(retired), true);
  assert.equal(sessionIsCurrent({ ...retired, last_rotated_at: new Date(Date.now() - 3600_000).toISOString() }), false);

  // listing + revocation are scoped to the owner
  const listed = await listSessions(uid);
  assert.equal(listed.length, 3, 'two logins plus the rotated replacement');
  assert.equal(await revokeSession(genId('usr'), rotated.id), false, 'another user cannot revoke it');
  const revoked = await revokeOtherSessions(uid, rotated.id);
  assert.equal(revoked, 2);
  const left = await listSessions(uid);
  assert.deepEqual(left.map(r => r.id), [rotated.id]);
  // s2's cookie is now dead
  assert.equal(await q1(`SELECT * FROM sessions WHERE id=$1`, [id2]), null);

  // touchSession only writes when the row is older than the throttle —
  // the interval arithmetic here is exactly what a silently-caught SQL
  // error would hide
  await q(`UPDATE sessions SET last_seen_at = now() - interval '2 hours' WHERE id=$1`, [rotated.id]);
  await touch({ id: rotated.id, user_id: uid });
  const touched = await q1(`SELECT * FROM sessions WHERE id=$1`, [rotated.id]);
  assert.ok(Date.now() - new Date(touched.last_seen_at).getTime() < 60_000, 'touch refreshes last_seen_at');
  // and it never crosses a user boundary, even with a correct session id
  await q(`UPDATE sessions SET last_seen_at = now() - interval '2 hours' WHERE id=$1`, [rotated.id]);
  await touch({ id: rotated.id, user_id: genId('usr') });
  const untouched = await q1(`SELECT * FROM sessions WHERE id=$1`, [rotated.id]);
  assert.ok(Date.now() - new Date(untouched.last_seen_at).getTime() > 3_600_000, 'another user cannot touch it');
});

test('sessions: a failed rotation leaves the existing session usable (SEC-21)', { timeout: 60_000 }, async () => {
  if (!pool) return test.skip('db not available');
  const { id: genId } = await import('../src/db/ids.mjs');
  const { hashPassword } = await import('../src/security/password.mjs');
  const { tokenHash } = await import('../src/security/sessions.mjs');
  const { createSession, rotateSession } = await import('../src/domain/auth/sessions.mjs');
  const { authenticate } = await import('../src/http/middleware.mjs');

  const uid = genId('usr');
  await q(`INSERT INTO users (id, email, name, password_hash, role) VALUES ($1,$2,'Roll',$3,'editor')`,
    [uid, `roll-${uid}@x.test`, hashPassword('twelve-char-secret')]);
  const s = await createSession(uid, { ip: '10.0.0.9', headers: { 'user-agent': 'roll/1' } });
  const sid = tokenHash(s.token);
  const row = await q1(`SELECT * FROM sessions WHERE id=$1`, [sid]);

  // Make the replacement INSERT fail while the claim UPDATE still
  // succeeds. A trigger is the only way to fail exactly one statement:
  // the claim is an UPDATE, the replacement is an INSERT.
  await q(`CREATE OR REPLACE FUNCTION test_block_session_insert() RETURNS trigger AS $fn$
             BEGIN RAISE EXCEPTION 'forced insert failure'; END; $fn$ LANGUAGE plpgsql`);
  await q(`CREATE TRIGGER test_block_session_insert BEFORE INSERT ON sessions
             FOR EACH ROW EXECUTE FUNCTION test_block_session_insert()`);

  try {
    const rotated = await rotateSession(row);
    assert.equal(rotated, null, 'a failed rotation reports "no replacement session"');

    const after = await q1(`SELECT rotated_to, last_rotated_at, last_seen_at FROM sessions WHERE id=$1`, [sid]);
    assert.equal(after.rotated_to, null, 'the claim is rolled back — the session is not retired');
    assert.equal(
      new Date(after.last_rotated_at).toISOString(),
      new Date(row.last_rotated_at).toISOString(),
      'the rotation timestamp is rolled back — a failed attempt must not postpone the next one'
    );
    assert.equal(
      new Date(after.last_seen_at).toISOString(),
      new Date(row.last_seen_at).toISOString(),
      'the failed attempt leaves the session exactly as it was'
    );

    // and the cookie still authenticates — a failed rotation must not log
    // the user out
    const auth = await authenticate({ headers: { cookie: `sid=${s.token}` } });
    assert.ok(auth?.session, 'the existing session still authenticates');
    assert.equal(auth.user.id, uid);
  } finally {
    await q(`DROP TRIGGER IF EXISTS test_block_session_insert ON sessions`);
    await q(`DROP FUNCTION IF EXISTS test_block_session_insert()`);
  }

  // with the trigger gone, rotation works again
  const ok = await rotateSession(row);
  assert.ok(ok?.token, 'rotation succeeds once the database is healthy again');
});

test('publish: a target is claimed by exactly one executor', { timeout: 30_000 }, async () => {
  if (!pool) return test.skip('db not available');
  const { id: genId } = await import('../src/db/ids.mjs');
  const { claimPublishTarget } = await import('../src/domain/publishing/planner.mjs');

  const chId = genId('ch');
  await q(`INSERT INTO channels (id, name, slug, mode_id, harness_id, engine_id, status)
           VALUES ($1,'Pub',$2,'kinetic','kinetic_captions','ffmpeg','active')`, [chId, `pub-${chId}`]);
  const prodId = genId('prod');
  await q(`INSERT INTO productions (id, channel_id, format, title, mode_id, harness_id, engine_id)
           VALUES ($1,$2,'short','P','kinetic','kinetic_captions','ffmpeg')`, [prodId, chId]);
  const targetId = genId('pt');
  await q(`INSERT INTO publish_targets (id, channel_id, production_id, platform, format, status, idempotency_key)
           VALUES ($1,$2,$3,'tiktok','short','queued',$4)`, [targetId, chId, prodId, genId('idem')]);

  // The platform call happens outside the database, so the row status is
  // the only thing that stops two workers from uploading the same video:
  // a job lease that expired mid-publish, or a second API process, used
  // to read status='queued' and both published.
  const first = await claimPublishTarget(targetId);
  const second = await claimPublishTarget(targetId);
  assert.ok(first, 'the first executor claims the target');
  assert.equal(second, null, 'the second executor gets nothing — no duplicate upload');

  const row = await q1(`SELECT status, attempt FROM publish_targets WHERE id=$1`, [targetId]);
  assert.equal(row.status, 'uploading');
  assert.equal(row.attempt, 1, 'the attempt is counted once, not once per caller');
});

test('publish: concurrent executors produce one upload', { timeout: 30_000 }, async () => {
  if (!pool) return test.skip('db not available');
  const { id: genId } = await import('../src/db/ids.mjs');
  const { claimPublishTarget } = await import('../src/domain/publishing/planner.mjs');

  const chId = genId('ch');
  await q(`INSERT INTO channels (id, name, slug, mode_id, harness_id, engine_id, status)
           VALUES ($1,'Pub2',$2,'kinetic','kinetic_captions','ffmpeg','active')`, [chId, `pub2-${chId}`]);
  const prodId = genId('prod');
  await q(`INSERT INTO productions (id, channel_id, format, title, mode_id, harness_id, engine_id)
           VALUES ($1,$2,'short','P','kinetic','kinetic_captions','ffmpeg')`, [prodId, chId]);
  const targetId = genId('pt');
  await q(`INSERT INTO publish_targets (id, channel_id, production_id, platform, format, status, idempotency_key)
           VALUES ($1,$2,$3,'tiktok','short','queued',$4)`, [targetId, chId, prodId, genId('idem')]);

  const results = await Promise.all([
    claimPublishTarget(targetId),
    claimPublishTarget(targetId),
    claimPublishTarget(targetId)
  ]);
  const winners = results.filter(Boolean);
  assert.equal(winners.length, 1, `exactly one executor wins (got ${winners.length})`);
  const row = await q1(`SELECT status, attempt FROM publish_targets WHERE id=$1`, [targetId]);
  assert.equal(row.status, 'uploading');
  assert.equal(row.attempt, 1);
});

test('publish: the claim is one atomic statement', { timeout: 30_000 }, async () => {
  if (!pool) return test.skip('db not available');
  const { id: genId } = await import('../src/db/ids.mjs');
  const { claimPublishTarget } = await import('../src/domain/publishing/planner.mjs');

  const chId = genId('ch');
  await q(`INSERT INTO channels (id, name, slug, mode_id, harness_id, engine_id, status)
           VALUES ($1,'Pub3',$2,'kinetic','kinetic_captions','ffmpeg','active')`, [chId, `pub3-${chId}`]);
  const prodId = genId('prod');
  await q(`INSERT INTO productions (id, channel_id, format, title, mode_id, harness_id, engine_id)
           VALUES ($1,$2,'short','P','kinetic','kinetic_captions','ffmpeg')`, [prodId, chId]);
  const targetId = genId('pt');
  await q(`INSERT INTO publish_targets (id, channel_id, production_id, platform, format, status, idempotency_key)
           VALUES ($1,$2,$3,'tiktok','short','queued',$4)`, [targetId, chId, prodId, genId('idem')]);

  // The claim must be one statement. A read-then-write is a check-then-act
  // race: the status is read, a second executor claims the target, and the
  // write lands anyway. One conditional statement cannot observe a stale
  // status. (The pool does not emit a 'query' event, so the calls are
  // counted by wrapping pool.query for the duration of the claim.)
  const seen = [];
  const originalQuery = pool.query;
  const hadOwnQuery = Object.prototype.hasOwnProperty.call(pool, 'query');
  pool.query = function patched(text, values) {
    seen.push(String(text));
    return originalQuery.call(this, text, values);
  };
  try {
    await claimPublishTarget(targetId);
  } finally {
    if (hadOwnQuery) pool.query = originalQuery;
    else delete pool.query;
  }
  const claims = seen.filter(t => /publish_targets/.test(t));
  assert.equal(claims.length, 1, `the claim is a single statement (got ${claims.length}: ${claims.join(' | ')})`);
  assert.match(claims[0], /RETURNING/i, 'the claim returns the row it won');
  assert.match(claims[0], /status\s+IN\s*\(\s*'queued'\s*,\s*'scheduled'\s*\)/i,
    'the claim is conditional on the target still being claimable');
});

test('http: session endpoints, rotation on request, password revokes others (SEC-21)', { timeout: 60_000 }, async () => {
  if (!pool) return test.skip('db not available');
  const { createApp } = await import('../src/app.mjs');
  const { id: genId } = await import('../src/db/ids.mjs');
  const { hashPassword } = await import('../src/security/password.mjs');

  const app = await createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const email = `http-${genId('u')}@x.test`;
  const uid = genId('usr');
  await q(`INSERT INTO users (id, email, name, password_hash, role) VALUES ($1,$2,'Http',$3,'admin')`,
    [uid, email, hashPassword('twelve-char-secret')]);

  const sidOf = res => String(res.headers.getSetCookie?.()[0] || '').split(';')[0];
  const json = (path, init = {}, cookie = '') => fetch(base + path, {
    ...init,
    headers: {
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(cookie ? { cookie } : {}),
      ...(init.headers || {})
    }
  });

  try {
    const login = await json('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password: 'twelve-char-secret' })
    });
    assert.equal(login.status, 200, await login.clone().text());
    const cookie1 = sidOf(login);
    const { csrfToken } = await login.json();
    assert.match(cookie1, /^sid=/);

    // the account can see its own sign-ins
    let list = await json('/api/sessions', {}, cookie1);
    assert.equal(list.status, 200);
    let body = await list.json();
    assert.equal(body.sessions.length, 1);
    assert.equal(body.sessions[0].current, true);
    assert.equal(body.sessions[0].ip, '127.0.0.1');

    // age the session past the rotation interval and make one request: the
    // response must carry a fresh cookie and the list must report it current
    await q(`UPDATE sessions SET last_rotated_at = now() - interval '2 days' WHERE user_id=$1`, [uid]);
    const rotated = await json('/api/sessions', {}, cookie1);
    const cookie2 = sidOf(rotated);
    assert.match(cookie2, /^sid=/);
    assert.notEqual(cookie2, cookie1, 'the session id was replaced');
    const rotatedBody = await rotated.json();
    assert.equal(rotatedBody.sessions.length, 2, 'retired row + replacement inside the grace window');
    assert.equal(rotatedBody.sessions.filter(s => s.current).length, 1);

    // a second login = another live session; "sign out everywhere else"
    // keeps only the caller's
    const login2 = await json('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password: 'twelve-char-secret' })
    });
    const cookie3 = sidOf(login2);
    const { csrfToken: csrf3 } = await login2.json();
    const revokeOthers = await json('/api/sessions', {
      method: 'DELETE',
      headers: { 'x-csrf-token': csrf3 }
    }, cookie3);
    assert.equal(revokeOthers.status, 200);
    const after = await (await json('/api/sessions', {}, cookie3)).json();
    assert.equal(after.sessions.length, 1);
    assert.equal(after.sessions[0].current, true);

    // a mutation without the CSRF header is refused even though the route
    // lives under /api/auth (it mounts before requireAuth)
    const noCsrf = await json('/api/auth/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword: 'twelve-char-secret', newPassword: 'another-long-secret' })
    }, cookie3);
    assert.equal(noCsrf.status, 403);

    // a second tab, then a password change from the first: the other tab dies
    const login4 = await json('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password: 'twelve-char-secret' })
    });
    const cookie4 = sidOf(login4);
    await login4.json();
    const changed = await json('/api/auth/password', {
      method: 'POST',
      headers: { 'x-csrf-token': csrf3 },
      body: JSON.stringify({ currentPassword: 'twelve-char-secret', newPassword: 'another-long-secret' })
    }, cookie3);
    assert.equal(changed.status, 200, await changed.clone().text());
    assert.equal((await changed.json()).revokedOtherSessions, 1);
    assert.equal((await json('/api/sessions', {}, cookie4)).status, 401, 'the other tab is signed out');
    assert.equal((await json('/api/sessions', {}, cookie3)).status, 200, 'the caller stays signed in');

    // and the new password is the one that works
    const relogin = await json('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password: 'twelve-char-secret' })
    });
    assert.equal(relogin.status, 401, 'old password rejected');
    const relogin2 = await json('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password: 'another-long-secret' })
    });
    assert.equal(relogin2.status, 200);
  } finally {
    await new Promise(r => server.close(r));
  }
});

test('http: the channel\'s formats are checked before a job is queued', { timeout: 60_000 }, async () => {
  if (!pool) return test.skip('db not available');
  const { createApp } = await import('../src/app.mjs');
  const { id: genId } = await import('../src/db/ids.mjs');
  const { hashPassword } = await import('../src/security/password.mjs');

  const app = await createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const email = `fmt-${genId('u')}@x.test`;
  const uid = genId('usr');
  await q(`INSERT INTO users (id, email, name, password_hash, role) VALUES ($1,$2,'Fmt',$3,'admin')`,
    [uid, email, hashPassword('twelve-char-secret')]);

  const ch = genId('ch');
  await q(`INSERT INTO channels (id, name, slug, mode_id, harness_id, engine_id, status)
           VALUES ($1,'Fmt',$2,'kinetic','kinetic_captions','ffmpeg','active')`, [ch, `fmt-${ch}`]);
  await q(`INSERT INTO channel_formats (id, channel_id, format, publish_windows, videos_per_week, enabled)
           VALUES ($1,$2,'short','["09:00"]',3,TRUE)`, [genId('cf'), ch]);
  await q(`INSERT INTO channel_formats (id, channel_id, format, publish_windows, videos_per_week, enabled)
           VALUES ($1,$2,'long','["10:00"]',3,TRUE)`, [genId('cf'), ch]);

  const sidOf = res => String(res.headers.getSetCookie?.()[0] || '').split(';')[0];
  const json = (path, init = {}, cookie = '') => fetch(base + path, {
    ...init,
    headers: {
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(cookie ? { cookie } : {}),
      ...(init.headers || {})
    }
  });

  try {
    const login = await json('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password: 'twelve-char-secret' })
    });
    assert.equal(login.status, 200, await login.clone().text());
    const cookie = sidOf(login);
    const { csrfToken } = await login.json();

    const makeIdea = (title, format) => json(`/api/channels/${ch}/ideas`, {
      method: 'POST', headers: { 'x-csrf-token': csrfToken },
      body: JSON.stringify({ title, format })
    }, cookie);

    // an idea for a format the channel does not publish is refused
    const badIdea = await makeIdea('A medium idea', 'medium');
    assert.equal(badIdea.status, 422, await badIdea.clone().text());

    // both enabled formats are accepted
    const shortIdea = await makeIdea('A short idea', 'short');
    assert.equal(shortIdea.status, 201, await shortIdea.clone().text());
    const longIdea = await makeIdea('A long idea', 'long');
    assert.equal(longIdea.status, 201, await longIdea.clone().text());
    const { id: longIdeaId } = await longIdea.json();

    // generating from an idea without naming a format uses the IDEA's
    // format — the old default was always "short", so a long idea came
    // out as a short
    const gen = await json(`/api/channels/${ch}/generate`, {
      method: 'POST', headers: { 'x-csrf-token': csrfToken },
      body: JSON.stringify({ ideaId: longIdeaId })
    }, cookie);
    assert.equal(gen.status, 202, await gen.clone().text());
    const { generationJobId } = await gen.json();
    const gj = (await q(`SELECT format FROM generation_jobs WHERE id=$1`, [generationJobId]))[0];
    assert.equal(gj.format, 'long', 'the job follows the idea\'s format');

    // a format the channel does not publish is refused at the door
    // instead of being accepted and failing later in the worker
    const badGen = await json(`/api/channels/${ch}/generate`, {
      method: 'POST', headers: { 'x-csrf-token': csrfToken },
      body: JSON.stringify({ topic: 'anything', format: 'medium' })
    }, cookie);
    assert.equal(badGen.status, 422, await badGen.clone().text());
  } finally {
    await new Promise(r => server.close(r));
  }
});

test('http: the settings API only accepts keys the app reads', { timeout: 60_000 }, async () => {
  if (!pool) return test.skip('db not available');
  const { createApp } = await import('../src/app.mjs');
  const { id: genId } = await import('../src/db/ids.mjs');
  const { hashPassword } = await import('../src/security/password.mjs');

  const app = await createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const email = `set-${genId('u')}@x.test`;
  const uid = genId('usr');
  await q(`INSERT INTO users (id, email, name, password_hash, role) VALUES ($1,$2,'Set',$3,'admin')`,
    [uid, email, hashPassword('twelve-char-secret')]);

  const sidOf = res => String(res.headers.getSetCookie?.()[0] || '').split(';')[0];
  const json = (path, init = {}, cookie = '') => fetch(base + path, {
    ...init,
    headers: {
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(cookie ? { cookie } : {}),
      ...(init.headers || {})
    }
  });

  try {
    const login = await json('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password: 'twelve-char-secret' })
    });
    assert.equal(login.status, 200, await login.clone().text());
    const cookie = sidOf(login);
    const { csrfToken } = await login.json();
    const put = (body) => json('/api/settings', {
      method: 'PUT', headers: { 'x-csrf-token': csrfToken },
      body: JSON.stringify(body)
    }, cookie);

    // the key the retention worker actually reads is writable
    const ok = await put({ 'retention.notifications_days': 7 });
    assert.equal(ok.status, 200, await ok.clone().text());

    // a key nothing reads is refused — it used to be accepted and did
    // nothing at all, which is a silent no-op dressed as configuration
    const phantom = await put({ 'retention.days': 7 });
    assert.equal(phantom.status, 400, await phantom.clone().text());

    // a retention window that is not a number is refused: the worker
    // would ignore it and fall back to the built-in default
    const bad = await put({ 'retention.audit_days': 'abc' });
    assert.equal(bad.status, 400, await bad.clone().text());

    const read = await (await json('/api/settings', {}, cookie)).json();
    assert.equal(read.settings['retention.notifications_days'].value, '7');
    assert.equal(read.settings['retention.days'], undefined);

    // restore
    await put({ 'retention.notifications_days': 30 });
  } finally {
    await new Promise(r => server.close(r));
  }
});

test('http: the format platform set is readable and replaceable', { timeout: 60_000 }, async () => {
  if (!pool) return test.skip('db not available');
  const { createApp } = await import('../src/app.mjs');
  const { id: genId } = await import('../src/db/ids.mjs');
  const { hashPassword } = await import('../src/security/password.mjs');

  const app = await createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const email = `tg-${genId('u')}@x.test`;
  const uid = genId('usr');
  await q(`INSERT INTO users (id, email, name, password_hash, role) VALUES ($1,$2,'Tg',$3,'admin')`,
    [uid, email, hashPassword('twelve-char-secret')]);

  const ch = genId('ch');
  await q(`INSERT INTO channels (id, name, slug, mode_id, harness_id, engine_id, status)
           VALUES ($1,'Tg',$2,'kinetic','kinetic_captions','ffmpeg','active')`, [ch, `tg-${ch}`]);
  await q(`INSERT INTO channel_formats (id, channel_id, format, publish_windows, videos_per_week, enabled)
           VALUES ($1,$2,'short','["09:00"]',3,TRUE)`, [genId('cf'), ch]);
  await q(`INSERT INTO channel_format_targets (channel_id, format, platform, enabled) VALUES ($1,'short','youtube',TRUE)`, [ch]);

  const sidOf = res => String(res.headers.getSetCookie?.()[0] || '').split(';')[0];
  const json = (path, init = {}, cookie = '') => fetch(base + path, {
    ...init,
    headers: {
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(cookie ? { cookie } : {}),
      ...(init.headers || {})
    }
  });

  try {
    const login = await json('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password: 'twelve-char-secret' })
    });
    assert.equal(login.status, 200, await login.clone().text());
    const cookie = sidOf(login);
    const { csrfToken } = await login.json();
    const put = (body) => json(`/api/channels/${ch}/formats`, {
      method: 'PUT', headers: { 'x-csrf-token': csrfToken },
      body: JSON.stringify(body)
    }, cookie);

    // the read carries the platform set — it used to return only the
    // format row, so the settings screen could not show it
    const read = await (await json(`/api/channels/${ch}/formats`, {}, cookie)).json();
    assert.deepEqual(read.formats[0].targets, ['youtube']);

    // replacing the set drops the platform that was removed: the old
    // route only ever INSERTed, so "youtube" stayed enabled forever and
    // kept receiving published videos
    const saved = await put({ formats: [{ format: 'short', targets: ['tiktok'], enabled: true }] });
    assert.equal(saved.status, 200, await saved.clone().text());
    const rows = await q(`SELECT platform, enabled FROM channel_format_targets WHERE channel_id=$1 AND format='short' ORDER BY platform`, [ch]);
    assert.deepEqual(rows.map(r => r.platform), ['tiktok'], 'the removed platform is gone');
    assert.equal(rows[0].enabled, true);

    // a platform nobody publishes to is refused
    const unknown = await put({ formats: [{ format: 'short', targets: ['myspace'] }] });
    assert.equal(unknown.status, 422, await unknown.clone().text());

    // a cadence the scheduler cannot use is refused
    const badCadence = await put({ formats: [{ format: 'short', videos_per_week: 0 }] });
    assert.equal(badCadence.status, 400, await badCadence.clone().text());

    // an empty set is a valid answer: publish nowhere
    const none = await put({ formats: [{ format: 'short', targets: [] }] });
    assert.equal(none.status, 200, await none.clone().text());
    assert.equal((await q(`SELECT platform FROM channel_format_targets WHERE channel_id=$1`, [ch])).length, 0);
  } finally {
    await new Promise(r => server.close(r));
  }
});

test('http: the calendar and the proof render follow the channel formats', { timeout: 60_000 }, async () => {
  if (!pool) return test.skip('db not available');
  const { createApp } = await import('../src/app.mjs');
  const { id: genId } = await import('../src/db/ids.mjs');
  const { hashPassword } = await import('../src/security/password.mjs');

  const app = await createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const email = `cal-${genId('u')}@x.test`;
  const uid = genId('usr');
  await q(`INSERT INTO users (id, email, name, password_hash, role) VALUES ($1,$2,'Cal',$3,'admin')`,
    [uid, email, hashPassword('twelve-char-secret')]);

  const ch = genId('ch');
  await q(`INSERT INTO channels (id, name, slug, mode_id, harness_id, engine_id, status)
           VALUES ($1,'Cal',$2,'kinetic','kinetic_captions','ffmpeg','active')`, [ch, `cal-${ch}`]);
  await q(`INSERT INTO channel_formats (id, channel_id, format, publish_windows, videos_per_week, enabled)
           VALUES ($1,$2,'short','["23:30"]',1,TRUE)`, [genId('cf'), ch]);
  await q(`INSERT INTO channel_formats (id, channel_id, format, publish_windows, videos_per_week, enabled)
           VALUES ($1,$2,'long','["07:15"]',3,TRUE)`, [genId('cf'), ch]);
  const shortIdea = genId('idea');
  const longIdea = genId('idea');
  await q(`INSERT INTO content_ideas (id, channel_id, title, format) VALUES ($1,$2,'Short plan','short')`, [shortIdea, ch]);
  await q(`INSERT INTO content_ideas (id, channel_id, title, format) VALUES ($1,$2,'Long plan','long')`, [longIdea, ch]);

  const sidOf = res => String(res.headers.getSetCookie?.()[0] || '').split(';')[0];
  const json = (path, init = {}, cookie = '') => fetch(base + path, {
    ...init,
    headers: {
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(cookie ? { cookie } : {}),
      ...(init.headers || {})
    }
  });

  try {
    const login = await json('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password: 'twelve-char-secret' })
    });
    assert.equal(login.status, 200, await login.clone().text());
    const cookie = sidOf(login);
    const { csrfToken } = await login.json();

    // Each idea is planned in its OWN format's window. The projection used
    // to take the first enabled format's publish_windows for every idea,
    // so the long idea was shown at 23:30 with the short cadence.
    const cal = await (await json(`/api/channels/${ch}/calendar`, {}, cookie)).json();
    const planned = cal.events.planned;
    assert.equal(planned.length, 2);
    const shortPlan = planned.find(p => p.id === `plan_${shortIdea}`);
    const longPlan = planned.find(p => p.id === `plan_${longIdea}`);
    assert.equal(shortPlan.format, 'short');
    assert.equal(longPlan.format, 'long');
    assert.equal(new Date(shortPlan.scheduled_for).getUTCHours(), 23, 'the short idea uses the short window');
    assert.equal(new Date(shortPlan.scheduled_for).getUTCMinutes(), 30);
    assert.equal(new Date(longPlan.scheduled_for).getUTCHours(), 7, 'the long idea uses the long window');
    assert.equal(new Date(longPlan.scheduled_for).getUTCMinutes(), 15);

    // the proof render uses a format the channel actually publishes
    const proof = await json(`/api/channels/${ch}/test-render`, {
      method: 'POST', headers: { 'x-csrf-token': csrfToken }, body: JSON.stringify({})
    }, cookie);
    assert.equal(proof.status, 202, await proof.clone().text());
    const { generationJobId } = await proof.json();
    const gj = (await q(`SELECT format FROM generation_jobs WHERE id=$1`, [generationJobId]))[0];
    assert.ok(['short', 'long'].includes(gj.format));
  } finally {
    await new Promise(r => server.close(r));
  }
});

test('tokens: a channel-bound token cannot mint its way to the whole instance', { timeout: 60_000 }, async () => {
  if (!pool) return test.skip('db not available');
  const { createApp } = await import('../src/app.mjs');
  const { id: genId, sha256 } = await import('../src/db/ids.mjs');
  const { hashPassword } = await import('../src/security/password.mjs');

  const app = await createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  const uid = genId('usr'), chA = genId('ch'), chB = genId('ch');
  await q(`INSERT INTO users (id, email, name, password_hash, role) VALUES ($1,$2,'T',$3,'admin')`,
    [uid, `tok-${uid}@x.test`, hashPassword('twelve-char-secret')]);
  for (const [id, n] of [[chA, 'A'], [chB, 'B']]) {
    await q(`INSERT INTO channels (id, name, slug, mode_id, harness_id, engine_id, status)
             VALUES ($1,$2,$3,'kinetic','kinetic_captions','ffmpeg','active')`, [id, `Ch ${n}`, `slug-${id}`]);
  }
  // the parent: a write token bound to channel A only
  const rawParent = `cca_${await (async () => (await import('node:crypto')).randomBytes(24).toString('base64url'))()}`;
  await q(`INSERT INTO api_tokens (id, user_id, name, token_hash, token_hint, scopes, channel_ids, expires_at)
           VALUES ($1,$2,'bound',$3,'hint',$4,$5, now() + interval '1 day')`,
    [genId('tkn'), uid, sha256(rawParent), JSON.stringify(['read', 'write']), JSON.stringify([chA])]);

  const json = (p, init = {}) => fetch(base + p, {
    ...init,
    headers: { ...(init.body ? { 'content-type': 'application/json' } : {}), authorization: `Bearer ${rawParent}` }
  });

  try {
    // the escalation the old route allowed: no channelIds → an unbound token
    const unbound = await json('/api/tokens', {
      method: 'POST', body: JSON.stringify({ name: 'escalate', scopes: ['read', 'write'], channelIds: [] })
    });
    assert.equal(unbound.status, 403, await unbound.clone().text());
    // another channel's id is refused too
    const outside = await json('/api/tokens', {
      method: 'POST', body: JSON.stringify({ scopes: ['read'], channelIds: [chB] })
    });
    assert.equal(outside.status, 403);
    // and it cannot mint a scope it does not hold
    const publishy = await json('/api/tokens', {
      method: 'POST', body: JSON.stringify({ scopes: ['read', 'publish'], channelIds: [chA] })
    });
    assert.equal(publishy.status, 403);
    // minting inside the binding works
    const ok = await json('/api/tokens', {
      method: 'POST', body: JSON.stringify({ scopes: ['read'], channelIds: [chA] })
    });
    assert.equal(ok.status, 201, await ok.clone().text());
    const { id: childId } = await ok.json();
    await q(`DELETE FROM api_tokens WHERE id=$1`, [childId]);

    // the instance-wide surfaces stay closed to a bound token with no
    // channel context
    for (const p of ['/api/notifications', '/api/sessions', '/api/tokens/all']) {
      const res = await json(p);
      assert.equal(res.status, 403, `${p} must refuse a bound token (got ${res.status})`);
    }
    // a bound token's own token list is fine
    assert.equal((await json('/api/tokens')).status, 200);
  } finally {
    await new Promise(r => server.close(r));
    await q(`DELETE FROM channels WHERE id IN ($1,$2)`, [chA, chB]);
    await q(`DELETE FROM users WHERE id=$1`, [uid]);
  }
});

test('notifications: broadcast read-state is operator-only and bound tokens see one channel', { timeout: 60_000 }, async () => {
  if (!pool) return test.skip('db not available');
  const { listNotifications, markRead } = await import('../src/domain/notifications/service.mjs');
  const { id: genId } = await import('../src/db/ids.mjs');

  const chA = genId('ch'), chB = genId('ch'), viewerId = genId('usr');
  for (const [id, n] of [[chA, 'A'], [chB, 'B']]) {
    await q(`INSERT INTO channels (id, name, slug, mode_id, harness_id, engine_id, status)
             VALUES ($1,$2,$3,'kinetic','kinetic_captions','ffmpeg','active')`, [id, `Ch ${n}`, `slug-${id}`]);
  }
  await q(`INSERT INTO users (id, email, name, password_hash, role) VALUES ($1,$2,'V','x','viewer')`,
    [viewerId, `nb-${viewerId}@x.test`]);
  const broadcastId = genId('ntf');
  await q(`INSERT INTO notifications (id, channel_id, user_id, type, level, title, status)
           VALUES ($1,NULL,NULL,'info','warn','Publish blocked','unread')`, [broadcastId]);
  const aId = genId('ntf'), bId = genId('ntf');
  await q(`INSERT INTO notifications (id, channel_id, user_id, type, level, title, status) VALUES ($1,$2,NULL,'info','info','A event','unread')`, [aId, chA]);
  await q(`INSERT INTO notifications (id, channel_id, user_id, type, level, title, status) VALUES ($1,$2,NULL,'info','info','B event','unread')`, [bId, chB]);

  // a viewer cannot dismiss a broadcast for every operator
  await markRead(broadcastId, viewerId, { canDismissBroadcast: false });
  assert.equal((await q1(`SELECT status FROM notifications WHERE id=$1`, [broadcastId])).status, 'unread');
  await markRead(broadcastId, viewerId, { canDismissBroadcast: true });
  assert.equal((await q1(`SELECT status FROM notifications WHERE id=$1`, [broadcastId])).status, 'read');

  // a channel-bound reader sees only its channel's rows
  const bound = await listNotifications({ userId: viewerId, channelIds: [chA] });
  const titles = bound.filter(r => r.user_id === null).map(r => r.title);
  assert.deepEqual(titles.sort(), ['A event'], `bound reader must see only channel A rows (got ${JSON.stringify(titles)})`);
  const unbound = await listNotifications({ userId: viewerId });
  assert.ok(unbound.some(r => r.title === 'B event'), 'an unbound reader sees everything');

  await q(`DELETE FROM channels WHERE id IN ($1,$2)`, [chA, chB]);
  await q(`DELETE FROM notifications WHERE id IN ($1,$2,$3)`, [broadcastId, aId, bId]);
  await q(`DELETE FROM users WHERE id=$1`, [viewerId]);
});

test('restore: a dump with no owner account is refused before anything is truncated', { timeout: 60_000 }, async () => {
  if (!pool) return test.skip('db not available');
  const { dumpDatabase, restoreDatabase } = await import('../src/domain/backup/service.mjs');
  const dump = await dumpDatabase();
  const ownerless = structuredClone(dump);
  ownerless.tables.users = (ownerless.tables.users || []).map(u => ({ ...u, role: 'admin' }));
  if (!ownerless.tables.users.length) return test.skip('no users in dump');
  await assert.rejects(() => restoreDatabase({ dump: ownerless, snapshot: false }), /no owner account/);
  // and the users table is untouched (the refusal happens before TRUNCATE)
  const still = await q(`SELECT COUNT(*)::int AS n FROM users`);
  assert.ok(still[0].n >= 1);
});

test('prompts: activation is transactional — the stage never ends with zero active templates', { timeout: 60_000 }, async () => {
  if (!pool) return test.skip('db not available');
  const { savePrompt, getActivePrompt, activatePrompt } = await import('../src/domain/prompts/service.mjs');
  const created = [];
  try {
    const a = await savePrompt({ modeId: 'kinetic', stage: 'packaging', name: 'a', template: 'template A {{topic}}', activate: true }, { userId: null, ip: null });
    created.push(a.id);
    const b = await savePrompt({ modeId: 'kinetic', stage: 'packaging', name: 'b', template: 'template B {{topic}}', activate: false }, { userId: null, ip: null });
    created.push(b.id);
    assert.equal((await getActivePrompt('kinetic', 'packaging')).id, a.id, 'a is active after save');
    await activatePrompt(b.id, { userId: null, ip: null });
    assert.equal((await getActivePrompt('kinetic', 'packaging')).id, b.id, 'b is active after activation');
    const actives = await q(`SELECT COUNT(*)::int AS n FROM prompt_templates WHERE mode_id='kinetic' AND stage='packaging' AND is_active`);
    assert.equal(actives[0].n, 1, 'exactly one active template per (mode, stage)');
  } finally {
    await q(`DELETE FROM prompt_templates WHERE id = ANY($1)`, [created]);
  }
});

test('teardown', async () => {
  const { stopNotificationListener } = await import('../src/domain/notifications/service.mjs');
  await stopNotificationListener().catch(() => {});
  if (pool) await pool.end().catch(() => {});
  if (socketServer) await socketServer.stop().catch(() => {});
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
