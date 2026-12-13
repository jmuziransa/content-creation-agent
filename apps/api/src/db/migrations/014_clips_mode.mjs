export const name = 'clips_mode_production_link';

// Clips mode (user call, 11 Dec 2026): a channel locked in the 'clips'
// mode promotes every cut to a reviewable production. The production row
// is the publishable artifact; this column is the back-link from the raw
// source_clips record to the production that published it (the forward
// link lives in productions.packaging.source_clip_id either way).

export async function up({ sql }) {
  await sql`ALTER TABLE source_clips ADD COLUMN IF NOT EXISTS production_id TEXT REFERENCES productions(id) ON DELETE SET NULL`;
  await sql`CREATE INDEX IF NOT EXISTS source_clips_production_idx ON source_clips (production_id)`;
}

export async function down({ sql }) {
  await sql`DROP INDEX IF EXISTS source_clips_production_idx`;
  await sql`ALTER TABLE source_clips DROP COLUMN IF EXISTS production_id`;
}
