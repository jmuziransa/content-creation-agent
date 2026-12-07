export const name = 'generation_brief_visibility_openverse';

// 1. generation_jobs.brief — the description/brief given alongside the
//    topic (title only → the writer invents; description → used & improved).
// 2. publish_targets.visibility — public / unlisted / private, chosen at
//    approval and passed to the platform adapter on upload.
// 3. A global, keyless Openverse stock-image provider so stock modes search
//    real internet photos out of the box (idempotent seed).

export async function up({ sql }) {
  await sql`ALTER TABLE generation_jobs ADD COLUMN IF NOT EXISTS brief TEXT`;
  await sql`ALTER TABLE publish_targets ADD COLUMN IF NOT EXISTS visibility TEXT NOT NULL DEFAULT 'public'`;

  const existing = await sql`SELECT id FROM provider_configs WHERE provider_id = 'openverse' AND capability = 'image' AND scope = 'global'`;
  if (!existing.rows?.length) {
    await sql`
      INSERT INTO provider_configs (id, scope, channel_id, capability, provider_id, label, secret_hint, extra, enabled, priority)
      VALUES ('pc_openverse_global', 'global', NULL, 'image', 'openverse', 'Openverse (free stock, keyless)', 'none — no key required', '{}', TRUE, 40)
    `;
  }
}
