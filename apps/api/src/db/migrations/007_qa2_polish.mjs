export const name = 'qa2_polish';

// QA round 2 (9 Dec 2026 report):
//   • source_imports.stage — progress stages the UI can show while a Clip
//     Studio import runs ("reading subtitles…", "downloading video…", …)
//   • source_imports.source_type — 'url' (yt-dlp) vs 'upload' (direct file
//     fallback when YouTube bot-checks the server IP)
//   • users.invite_token — temporary invite links for Users & access: the
//     account exists but cannot log in until the link is redeemed and a
//     password is set.

export async function up({ sql }) {
  await sql`ALTER TABLE source_imports ADD COLUMN IF NOT EXISTS stage TEXT`;
  await sql`ALTER TABLE source_imports ADD COLUMN IF NOT EXISTS source_type TEXT NOT NULL DEFAULT 'url'`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS invite_token TEXT`;
}
