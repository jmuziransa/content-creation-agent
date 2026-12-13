export const name = 'session_rotation_and_seen';

// Audit SEC-21 (11 Dec 2026 verification round):
//   • Sessions were created with a fixed expiry and never refreshed or
//     rotated, so a stolen cookie stayed valid until it aged out with
//     nothing anywhere able to notice it. `last_seen_at` gives the user
//     (and an admin) a real "where am I signed in" view, and it is the
//     column the rotation decision reads.
//   • `last_rotated_at` is separate from `created_at`: rotation preserves
//     the absolute expiry set at login (a session cannot be extended by
//     rotating forever), so the pair is (absolute deadline, last new id).
//   • `user_id` had no index. Listing or revoking every session for a
//     user — the "sign out everywhere" path — was a sequential scan on a
//     table that grows by one row per login.
//   • `expires_at` had no index either; the sweeper below deletes by it.

export async function up({ sql }) {
  await sql`ALTER TABLE sessions ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()`;
  await sql`ALTER TABLE sessions ADD COLUMN IF NOT EXISTS last_rotated_at TIMESTAMPTZ NOT NULL DEFAULT now()`;
  // rotated_to is the grace window: the id this session was replaced by.
  // Two requests that carry the same cookie race on rotation; the loser
  // still authenticates for a couple of minutes against the row it holds
  // instead of being logged out mid-navigation.
  await sql`ALTER TABLE sessions ADD COLUMN IF NOT EXISTS rotated_to TEXT`;

  // Existing rows predate the columns; treat "created" as "last rotated"
  // so nothing is forced to rotate on the first request after upgrade.
  await sql`UPDATE sessions SET last_rotated_at = created_at WHERE last_rotated_at > created_at`;

  await sql`CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions (user_id)`;
  await sql`CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions (expires_at)`;
}
