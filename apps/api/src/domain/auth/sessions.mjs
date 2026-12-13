import { many, one, query } from '../../db/pool.mjs';
import { newCsrfToken, newSessionToken, tokenHash } from '../../security/sessions.mjs';
import { config } from '../../config.mjs';

// Session lifecycle (audit SEC-21). The token itself stays the same shape:
// 32 random bytes, returned once, only sha256(token) stored. What lives
// here is everything *around* that token that the app was missing:
//
//   • last_seen_at — throttled to one write a minute per session, so the
//     user can be shown where they are signed in without a write per
//     request.
//   • rotation     — the id is replaced on a timer, while the absolute
//     expiry set at login is carried across, so a stolen cookie ages out
//     at the same deadline and the attacker's copy stops working as soon
//     as the real user makes one request after the rotation interval.
//   • revocation   — one session, all of a user's sessions, or every
//     session except the caller's.

export async function createSession(userId, req) {
  const token = newSessionToken();
  const csrfToken = newCsrfToken();
  await query({
    text: `INSERT INTO sessions (id, user_id, csrf_token, expires_at, ip, user_agent)
           VALUES ($1,$2,$3, now() + ($4::bigint * interval '1 hour'), $5, $6)`,
    values: [
      tokenHash(token),
      userId,
      csrfToken,
      config.sessionTtlHours,
      req?.ip || null,
      String(req?.headers?.['user-agent'] || '').slice(0, 200)
    ]
  });
  return { token, csrfToken };
}

// One UPDATE per minute of activity, not per request. `last_seen_at <
// now() - interval` keeps a busy tab from hammering the row while still
// leaving a usable audit trail.
//
// The row we already loaded carries `last_seen_at`, so the common case is
// decided in memory: no statement is sent at all until the minute has
// actually passed. The SQL predicate stays as the authority (two concurrent
// requests can both decide to write; the second one simply matches no row).
export async function touchSession(session) {
  const id = typeof session === 'string' ? session : session?.id;
  const userId = typeof session === 'string' ? null : session?.user_id;
  if (!id || !userId) return;
  const last = session?.last_seen_at ? new Date(session.last_seen_at).getTime() : 0;
  if (last && Date.now() - last < config.sessionTouchSeconds * 1000) return;
  await query({
    text: `UPDATE sessions SET last_seen_at = now()
           WHERE id = $1 AND user_id = $2
             AND last_seen_at < now() - make_interval(secs => $3::int)`,
    values: [id, userId, config.sessionTouchSeconds]
  }).catch(() => {});
}

// Undo a rotation claim whose replacement row never landed. Scoped to the
// exact pair, so a concurrent rotation that did succeed is never undone.
//
// Everything the claim overwrote is put back, including the rotation
// timestamp: leaving it at "now" would push the next rotation attempt a
// full interval into the future, so a session whose replacement failed
// once would silently stop rotating for a day — exactly the window the
// rotation exists to close.
async function rollbackRotation(sessionId, newId, previous, userId) {
  await query({
    text: `UPDATE sessions SET rotated_to = NULL, last_rotated_at = $3, last_seen_at = $4
            WHERE id = $1 AND user_id = $5 AND rotated_to = $2`,
    values: [sessionId, newId, previous.rotatedAt, previous.seenAt, userId]
  }).catch(() => {});
}

// Replace the token for a session that is due for rotation.
//
// Single winner by construction: the old row is claimed with a conditional
// UPDATE ... RETURNING. If another request already claimed it, this call
// returns null and the caller simply keeps using the cookie it has — no
// second live token is minted for one login.
//
// expires_at and csrf_token are copied, never extended: rotation changes
// the identifier, not the session's age or its CSRF binding.
export async function rotateSession(session) {
  if (!session?.id) return null;
  if (session.rotated_to) return null; // already replaced; grace window
  const token = newSessionToken();
  const newId = tokenHash(token);
  // what the claim is about to overwrite, so a failed rotation can put it
  // back exactly as it was
  const previous = {
    rotatedAt: session.last_rotated_at ?? null,
    seenAt: session.last_seen_at ?? null
  };
  const claimed = await one({
    text: `UPDATE sessions
              SET rotated_to = $2, last_rotated_at = now(), last_seen_at = now()
            WHERE id = $1 AND user_id = $3 AND rotated_to IS NULL
            RETURNING user_id, csrf_token, expires_at, ip, user_agent`,
    values: [session.id, newId, session.user_id]
  });
  if (!claimed) return null;
  // The claim and the replacement row must both land, or neither.
  //
  // The query helper throws on a failed statement, so the INSERT has to be
  // guarded: an unhandled failure left the old row pointing at a
  // replacement that does not exist. The old cookie would stop working
  // when the grace window closed and nothing would ever authenticate it —
  // a session bricked by a transient database error. Undo the claim so
  // the session keeps working exactly as it did before the attempt.
  let inserted = null;
  try {
    inserted = await one({
      text: `INSERT INTO sessions (id, user_id, csrf_token, expires_at, ip, user_agent, last_rotated_at)
             VALUES ($1,$2,$3,$4,$5,$6, now())
             RETURNING id`,
      values: [newId, claimed.user_id, claimed.csrf_token, claimed.expires_at, claimed.ip, claimed.user_agent]
    });
  } catch (err) {
    await rollbackRotation(session.id, newId, previous, session.user_id);
    // Rotation is opportunistic hardening, not a correctness requirement:
    // a failed rotation must not log the user out, so the error is logged
    // and swallowed here. The old session stays valid and unrotated.
    console.error('[auth] session rotation failed; keeping the existing session:', err?.message || err);
    return null;
  }
  if (!inserted) {
    await rollbackRotation(session.id, newId, previous, session.user_id);
    return null;
  }
  // the row that was just rotated out is dead weight after the grace
  // window; sweep opportunistically so the table does not collect one
  // tombstone per rotation forever
  query({
    text: `DELETE FROM sessions /* unscoped: housekeeping sweep of every rotated-out row, not a tenant read */
            WHERE rotated_to IS NOT NULL
              AND last_rotated_at < now() - make_interval(secs => $1::int)`,
    values: [config.sessionRotateGraceSeconds]
  }).catch(() => {});
  return { token, csrfToken: claimed.csrf_token, id: newId };
}

// A session that was rotated more than the grace window ago is expired,
// even if its row has not been swept yet.
export function sessionIsCurrent(row) {
  if (!row) return false;
  if (!row.rotated_to) return true;
  const rotatedAt = new Date(row.last_rotated_at || 0).getTime();
  return Date.now() - rotatedAt < config.sessionRotateGraceSeconds * 1000;
}

export function sessionDueForRotation(row) {
  if (!row || row.rotated_to) return false;
  if (!config.sessionRotateHours) return false; // 0 disables rotation
  const last = new Date(row.last_rotated_at || row.created_at || 0).getTime();
  return Date.now() - last > config.sessionRotateHours * 3600_000;
}

// The list is for the account owner. The id is the sha256 of the token —
// it identifies the row without being usable as a credential.
export async function listSessions(userId) {
  return many({
    text: `SELECT id, ip, user_agent, created_at, last_seen_at, expires_at,
                 (rotated_to IS NULL) AS current
            FROM sessions WHERE user_id = $1
           ORDER BY last_seen_at DESC`,
    values: [userId]
  });
}

export async function revokeSession(userId, sessionId) {
  const row = await one({
    text: `DELETE FROM sessions WHERE id = $1 AND user_id = $2 RETURNING id`,
    values: [String(sessionId || '').slice(0, 200), userId]
  });
  return Boolean(row);
}

// Keep the caller's own session alive ("sign out everywhere else").
export async function revokeOtherSessions(userId, keepSessionId) {
  const rows = await many({
    text: `DELETE FROM sessions WHERE user_id = $1 AND id IS DISTINCT FROM $2 RETURNING id`,
    values: [userId, keepSessionId || null]
  });
  return rows.length;
}

export async function revokeAllSessions(userId) {
  const rows = await many({
    text: `DELETE FROM sessions WHERE user_id = $1 RETURNING id`,
    values: [userId]
  });
  return rows.length;
}
