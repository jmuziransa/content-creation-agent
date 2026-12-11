import path from 'node:path';
import { config } from '../../config.mjs';

export const name = 'clip_tenancy_and_metadata';

// Audit fixes (10 Dec 2026 deep code audit):
//   • CS-01 — source_imports gets channel_id + created_by. Clip Studio was
//     the one feature with no ownership model: any authenticated user (a
//     viewer included) could list, read and delete every import on the
//     instance. Every clip query is now channel-scoped in the service.
//   • NF-21 (lite) — the full transcript is persisted per import (re-cut and
//     transcript search no longer need a re-download), and clips get
//     title/hook_text/score_breakdown so a clip is closer to a post than a
//     bare file.
//   • CS-09 — clip_failures: a partial import (some clips cut, one failed)
//     reports the count instead of looking complete.
//   • CS-10 — media paths stored relative to DATA_DIR so signed tokens no
//     longer leak absolute server paths (deploy user, directory layout).

export async function up({ sql }) {
  await sql`ALTER TABLE source_imports ADD COLUMN IF NOT EXISTS channel_id TEXT REFERENCES channels(id) ON DELETE CASCADE`;
  await sql`ALTER TABLE source_imports ADD COLUMN IF NOT EXISTS created_by TEXT REFERENCES users(id)`;
  await sql`ALTER TABLE source_imports ADD COLUMN IF NOT EXISTS transcript JSONB`;
  await sql`ALTER TABLE source_imports ADD COLUMN IF NOT EXISTS original_name TEXT`;
  await sql`ALTER TABLE source_imports ADD COLUMN IF NOT EXISTS clip_failures INT NOT NULL DEFAULT 0`;
  await sql`CREATE INDEX IF NOT EXISTS source_imports_channel_idx ON source_imports(channel_id, created_at DESC)`;

  // Backfill: a single-channel instance gets every import attached to that
  // channel. Multi-channel instances leave NULL (owner cleans up by hand) —
  // NULL-channel imports are invisible to channel-scoped queries.
  await sql`
    UPDATE source_imports SET channel_id = (SELECT id FROM channels ORDER BY created_at LIMIT 1)
    WHERE channel_id IS NULL AND (SELECT count(*) FROM channels) = 1`;

  await sql`ALTER TABLE source_clips ADD COLUMN IF NOT EXISTS title TEXT`;
  await sql`ALTER TABLE source_clips ADD COLUMN IF NOT EXISTS hook_text TEXT`;
  await sql`ALTER TABLE source_clips ADD COLUMN IF NOT EXISTS score_breakdown JSONB`;

  // Normalize stored media paths to DATA_DIR-relative (both clip tables and
  // productions wrote absolute paths). Tokens minted from relative paths
  // carry no username or deploy layout, and survive a DATA_DIR move.
  const prefix = config.dataDir + path.sep;
  const len = prefix.length;
  await sql`UPDATE source_clips SET video_path = substr(video_path, ${len + 1})
             WHERE left(video_path, ${len}) = ${prefix}`;
  await sql`UPDATE source_clips SET thumbnail_path = substr(thumbnail_path, ${len + 1})
             WHERE left(thumbnail_path, ${len}) = ${prefix}`;
  await sql`UPDATE productions
               SET video_path = substr(video_path, ${len + 1})
             WHERE left(video_path, ${len}) = ${prefix}`;
  await sql`UPDATE productions SET thumbnail_path = substr(thumbnail_path, ${len + 1})
             WHERE left(thumbnail_path, ${len}) = ${prefix}`;
  await sql`UPDATE productions SET caption_path = substr(caption_path, ${len + 1})
             WHERE left(caption_path, ${len}) = ${prefix}`;
}

export async function down({ sql }) {
  // NOTE: the media-path rewrite in up() is irreversible (the absolute
  // prefix was discarded) — down restores the schema only.
  await sql`DROP INDEX IF EXISTS source_imports_channel_idx`;
  await sql`ALTER TABLE source_imports DROP COLUMN IF EXISTS channel_id`;
  await sql`ALTER TABLE source_imports DROP COLUMN IF EXISTS created_by`;
  await sql`ALTER TABLE source_imports DROP COLUMN IF EXISTS transcript`;
  await sql`ALTER TABLE source_imports DROP COLUMN IF EXISTS original_name`;
  await sql`ALTER TABLE source_imports DROP COLUMN IF EXISTS clip_failures`;
  await sql`ALTER TABLE source_clips DROP COLUMN IF EXISTS title`;
  await sql`ALTER TABLE source_clips DROP COLUMN IF EXISTS hook_text`;
  await sql`ALTER TABLE source_clips DROP COLUMN IF EXISTS score_breakdown`;
}
