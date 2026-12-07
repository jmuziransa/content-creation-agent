// Migration 002 — plan §20 additions: webhooks (10), prompt registry +
// golden samples (6), data retention settings (9). Feature flags table
// itself landed in 001; 002 only adds the runtime tables these features need.

export const name = 'webhooks + prompt registry + retention';

export async function up({ sql }) {
  // ── Webhooks (plan §20.10) ────────────────────────────────────────────
  await sql`
  CREATE TABLE webhooks (
    id TEXT PRIMARY KEY,
    channel_id TEXT REFERENCES channels(id) ON DELETE CASCADE,
    url TEXT NOT NULL,
    secret TEXT NOT NULL,
    events TEXT[] NOT NULL DEFAULT '{}',
    active BOOLEAN NOT NULL DEFAULT TRUE,
    description TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  await sql`
  CREATE TABLE webhook_deliveries (
    id TEXT PRIMARY KEY,
    webhook_id TEXT NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
    event TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'queued',
    attempts INT NOT NULL DEFAULT 0,
    max_attempts INT NOT NULL DEFAULT 5,
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_error TEXT NOT NULL DEFAULT '',
    response_status INT,
    delivered_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;

  // ── Prompt registry + golden samples (plan §20.6) ─────────────────────
  await sql`
  CREATE TABLE prompt_templates (
    id TEXT PRIMARY KEY,
    mode_id TEXT NOT NULL,
    stage TEXT NOT NULL,
    name TEXT NOT NULL,
    template TEXT NOT NULL,
    version INT NOT NULL DEFAULT 1,
    is_active BOOLEAN NOT NULL DEFAULT FALSE,
    notes TEXT NOT NULL DEFAULT '',
    created_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  await sql`
  CREATE TABLE golden_samples (
    id TEXT PRIMARY KEY,
    mode_id TEXT NOT NULL,
    stage TEXT NOT NULL,
    name TEXT NOT NULL,
    input JSONB NOT NULL DEFAULT '{}',
    expected TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;

  await sql`CREATE INDEX idx_webhook_deliveries_due ON webhook_deliveries(status, next_attempt_at)`;
  await sql`CREATE INDEX idx_webhooks_channel ON webhooks(channel_id, active)`;
  await sql`CREATE UNIQUE INDEX idx_prompt_active ON prompt_templates(mode_id, stage) WHERE is_active = TRUE`;
  await sql`CREATE INDEX idx_prompts_mode_stage ON prompt_templates(mode_id, stage, version DESC)`;

  // ── Retention policy defaults (plan §20.9) ────────────────────────────
  const defaults = [
    ['retention.notifications_days', '30', 'Notifications older than this many days are pruned.'],
    ['retention.audit_days', '180', 'Audit log rows older than this many days are pruned.'],
    ['retention.webhook_deliveries_days', '14', 'Delivered webhook deliveries older than this many days are pruned.'],
    ['retention.jobs_days', '30', 'Done/dead jobs rows older than this many days are pruned.'],
    ['retention.intermediate_artifacts_days', '14', 'Intermediate render artifacts (scene clips, temp muxes) older than this many days are deleted from disk. Final videos are never auto-deleted.']
  ];
  for (const [key, value, description] of defaults) {
    await sql`
    INSERT INTO app_settings (key, value, description)
    VALUES (${key}, ${value}, ${description})
    ON CONFLICT (key) DO NOTHING`;
  }
}
