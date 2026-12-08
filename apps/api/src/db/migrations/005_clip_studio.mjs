export const name = 'clip_studio_source_import';

// Clip Studio (user call): paste a YouTube (or other) link → yt-dlp downloads
// the video + subtitles → the transcript is analyzed → multiple clip windows
// are cut with FFmpeg (source aspect or 9:16). Rows track the import job and
// each produced clip so the UI can poll progress and preview the results.

export async function up({ sql }) {
  await sql`
    CREATE TABLE IF NOT EXISTS source_imports (
      id TEXT PRIMARY KEY,
      source_url TEXT NOT NULL,
      video_id TEXT,
      title TEXT,
      channel_name TEXT,
      duration_seconds NUMERIC,
      status TEXT NOT NULL DEFAULT 'processing',
      error TEXT,
      options JSONB NOT NULL DEFAULT '{}',
      transcript_lang TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      completed_at TIMESTAMPTZ
    )`;

  await sql`
    CREATE TABLE IF NOT EXISTS source_clips (
      id TEXT PRIMARY KEY,
      import_id TEXT NOT NULL REFERENCES source_imports(id) ON DELETE CASCADE,
      start_seconds NUMERIC NOT NULL,
      end_seconds NUMERIC NOT NULL,
      duration_seconds NUMERIC NOT NULL,
      score NUMERIC NOT NULL DEFAULT 0,
      hook_reason TEXT,
      transcript_text TEXT,
      variant TEXT NOT NULL DEFAULT 'source',
      video_path TEXT,
      thumbnail_path TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;

  await sql`CREATE INDEX IF NOT EXISTS idx_source_clips_import ON source_clips(import_id)`;
}

export async function down({ sql }) {
  await sql`DROP TABLE IF EXISTS source_clips`;
  await sql`DROP TABLE IF EXISTS source_imports`;
}
