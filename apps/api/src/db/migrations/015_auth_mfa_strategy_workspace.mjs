export const name = 'auth_mfa_strategy_workspace';

// Closes every "no backend for this" gap the ported frontend surfaced:
// 1. channels.strategy/audience/success_metric — the AI-operator page's
//    strategy card (previously localStorage-only) plus operatorPaused.
// 2. mfa_factors — TOTP enrollment and sign-in challenges (the /mfa page and
//    the register flow's factor step).
// 3. password_resets — the forgot/reset-password flow (hashed single-use
//    tokens; delivery is a stub the operator wires to real email).
// 4. workspace_settings — the /settings page (workspace name, timezone, review
//    defaults, retention), key → JSONB rows merged into one object.
// 5. radar_snapshots — the Outlier-radar page: competitor videos far above
//    their channel's median, items stored in the frontend's outlier shape.
// 6. users.mfa_required — challenge MFA once any factor is confirmed.

export async function up({ sql }) {
  await sql`ALTER TABLE channels
    ADD COLUMN IF NOT EXISTS strategy JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS audience TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS success_metric TEXT NOT NULL DEFAULT 'Views'`;

  await sql`ALTER TABLE users
    ADD COLUMN IF NOT EXISTS mfa_required BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS password_updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`;

  // TOTP factors: one row per enrolled authenticator app. secret is base32;
  // confirmed_at separates "started enrollment" from "usable". last_used_step
  // is the TOTP counter, not a timestamp — the replay guard compares steps.
  await sql`CREATE TABLE IF NOT EXISTS mfa_factors (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    method TEXT NOT NULL DEFAULT 'totp',
    secret TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT 'Authenticator',
    confirmed_at TIMESTAMPTZ,
    last_used_step BIGINT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, method)
  )`;

  // One-time reset tokens: hashed at rest (the raw token only ever exists
  // in the reset link), single-use, 30-minute validity.
  await sql`CREATE TABLE IF NOT EXISTS password_resets (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;

  await sql`CREATE TABLE IF NOT EXISTS workspace_settings (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL,
    updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;

  await sql`CREATE TABLE IF NOT EXISTS radar_snapshots (
    id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    scope TEXT NOT NULL DEFAULT 'competitors',
    items JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;

  // Seed the workspace defaults with the exact shape the settings page
  // expects, so the first GET /api/settings returns real values.
  await sql`INSERT INTO workspace_settings (key, value)
    VALUES ('workspace', '{"workspaceName":"Content Studio","timezone":"UTC","defaultReview":true,"autoPublish":false,"notifications":{"reviewReady":true,"publishFailed":true,"weeklyDigest":false},"retention":{"auditDays":90,"jobsDays":30,"keepFinalVideos":true}}'::jsonb)
    ON CONFLICT (key) DO NOTHING`;
}

export async function down({ sql }) {
  await sql`DROP TABLE IF EXISTS radar_snapshots`;
  await sql`DROP TABLE IF EXISTS workspace_settings`;
  await sql`DROP TABLE IF EXISTS password_resets`;
  await sql`DROP TABLE IF EXISTS mfa_factors`;
  await sql`ALTER TABLE users DROP COLUMN IF EXISTS mfa_required, DROP COLUMN IF EXISTS password_updated_at`;
  await sql`ALTER TABLE channels DROP COLUMN IF EXISTS strategy, DROP COLUMN IF EXISTS audience, DROP COLUMN IF EXISTS success_metric`;
}
