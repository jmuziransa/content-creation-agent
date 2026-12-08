export const name = 'inspiration_channel_research';

// Inspiration (user call): study booming channels — extract the FORMULA (upload
// cadence, duration profile, title patterns, topic clusters) from public
// metadata, then generate briefs that follow the same structure re-targeted to
// the user's niche. Structure and cadence are ideas, not expression: briefs
// never reuse titles or phrasing, so the output is copyright-safe.

export async function up({ sql }) {
  await sql`
    CREATE TABLE IF NOT EXISTS inspiration_targets (
      id TEXT PRIMARY KEY,
      source_url TEXT NOT NULL,
      channel_kind TEXT,
      channel_ref TEXT,
      channel_name TEXT,
      niche TEXT,
      status TEXT NOT NULL DEFAULT 'analyzing',
      error TEXT,
      formula JSONB,
      video_count INT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      completed_at TIMESTAMPTZ
    )`;

  await sql`
    CREATE TABLE IF NOT EXISTS inspiration_briefs (
      id TEXT PRIMARY KEY,
      target_id TEXT NOT NULL REFERENCES inspiration_targets(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      hook TEXT,
      structure JSONB,
      format_recommendation JSONB,
      rationale TEXT,
      generator TEXT NOT NULL DEFAULT 'heuristic',
      status TEXT NOT NULL DEFAULT 'draft',
      adopted_channel_id TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;

  await sql`CREATE INDEX IF NOT EXISTS inspiration_briefs_target_idx ON inspiration_briefs (target_id)`;
}
