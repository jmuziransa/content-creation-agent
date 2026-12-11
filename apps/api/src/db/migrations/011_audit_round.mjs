export const name = 'owner_invariant_invite_expiry_hot_indexes';

// Audit fixes (11 Dec 2026 config/infra round):
//   • /api/auth/setup TOCTOU — two concurrent first-boot POSTs both read
//     COUNT(*)=0 and both INSERT an owner. The invariant "exactly one
//     owner" now lives in the database as a partial unique index; the
//     loser gets 23505 which the error envelope already maps to 409.
//   • invite tokens never expired — a leaked invite link stayed
//     redeemable forever. invite_expires_at (7 days) is checked on both
//     the lookup and the redeem; existing pending invites get a fresh
//     7-day window so nothing is invalidated outright.
//   • hot per-production queries had no backing index (channel detail,
//     content library, analytics joins) — sequential scans once the
//     tables grow.
//   • webhook deliveries claimed into 'delivering' were orphaned forever
//     by a crash — claimed_at is the lease the recovery sweep requeues.

export async function up({ sql }) {
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS users_one_owner ON users ((role)) WHERE role = 'owner'`;

  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS invite_expires_at TIMESTAMPTZ`;
  await sql`UPDATE users SET invite_expires_at = now() + interval '7 days'
             WHERE invite_token IS NOT NULL AND invite_expires_at IS NULL`;

  await sql`CREATE INDEX IF NOT EXISTS production_scenes_production_idx ON production_scenes (production_id, idx)`;
  await sql`CREATE INDEX IF NOT EXISTS publish_targets_production_idx ON publish_targets (production_id)`;
  await sql`CREATE INDEX IF NOT EXISTS publish_targets_external_video_idx ON publish_targets (external_video_id)`;
  await sql`CREATE INDEX IF NOT EXISTS generation_checkpoints_job_idx ON generation_checkpoints (job_id)`;

  await sql`ALTER TABLE webhook_deliveries ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ`;
}

export async function down({ sql }) {
  await sql`DROP INDEX IF EXISTS users_one_owner`;
  await sql`ALTER TABLE users DROP COLUMN IF EXISTS invite_expires_at`;
  await sql`DROP INDEX IF EXISTS production_scenes_production_idx`;
  await sql`DROP INDEX IF EXISTS publish_targets_production_idx`;
  await sql`DROP INDEX IF EXISTS publish_targets_external_video_idx`;
  await sql`DROP INDEX IF EXISTS generation_checkpoints_job_idx`;
  await sql`ALTER TABLE webhook_deliveries DROP COLUMN IF EXISTS claimed_at`;
}
