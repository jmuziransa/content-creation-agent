// Migration 001 — Content Creation Agent v3 core schema (Postgres)
// Implements the Multi-Channel Studio Plan v3 data model:
// tenancy (channels + formats + targets + settings + revisions), identity
// (users/sessions/api tokens), secrets (provider configs + bindings +
// health), pipeline (ideas/jobs/checkpoints/productions/scenes/reviews),
// publishing (platform accounts + publish targets), analytics (daily
// metrics), experiments, engagement, jobs/notifications/audit.

export const name = '001_v3_core';

export async function up({ sql }) {
  await sql`
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'owner',        -- owner | admin | editor | viewer
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;

  await sql`
  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,                       -- sha256(token)
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    csrf_token TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    ip TEXT,
    user_agent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;

  await sql`
  CREATE TABLE api_tokens (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL DEFAULT 'token',
    token_hash TEXT NOT NULL UNIQUE,           -- sha256
    token_hint TEXT NOT NULL DEFAULT '',       -- last 4 chars for UI
    scopes TEXT NOT NULL DEFAULT '["read"]',   -- ["read","write","publish"]
    channel_ids TEXT NOT NULL DEFAULT '[]',    -- [] = all
    last_used_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;

  await sql`
  CREATE TABLE audit_log (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    channel_id TEXT,
    action TEXT NOT NULL,
    target_type TEXT,
    target_id TEXT,
    detail JSONB NOT NULL DEFAULT '{}',
    ip TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;

  await sql`
  CREATE TABLE niches (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    default_mode TEXT NOT NULL DEFAULT 'hybrid',
    default_pillars JSONB NOT NULL DEFAULT '[]',
    example_topics JSONB NOT NULL DEFAULT '[]'
  )`;

  await sql`
  CREATE TABLE channels (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    niche_id TEXT REFERENCES niches(id) ON DELETE SET NULL,
    niche_custom TEXT,
    description TEXT NOT NULL DEFAULT '',
    language TEXT NOT NULL DEFAULT 'en',
    timezone TEXT NOT NULL DEFAULT 'UTC',
    mode_id TEXT NOT NULL,
    harness_id TEXT NOT NULL,
    engine_id TEXT NOT NULL,
    mode_locked BOOLEAN NOT NULL DEFAULT TRUE,
    mode_revision INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'draft',
    cost_mode TEXT NOT NULL DEFAULT 'standard',
    brand JSONB NOT NULL DEFAULT '{}',
    gates JSONB NOT NULL DEFAULT '{}',
    monthly_budget_cap NUMERIC(12,2) DEFAULT NULL,
    per_video_cap NUMERIC(12,2) DEFAULT NULL,
    dry_run BOOLEAN NOT NULL DEFAULT FALSE,
    created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;

  await sql`
  CREATE TABLE channel_formats (
    id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    format TEXT NOT NULL,
    max_duration_seconds INTEGER NOT NULL DEFAULT 60,
    aspect_ratio TEXT NOT NULL DEFAULT '9:16',
    caption_style TEXT NOT NULL DEFAULT 'kinetic-pop',
    videos_per_week INTEGER NOT NULL DEFAULT 3,
    publish_windows JSONB NOT NULL DEFAULT '[]',
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (channel_id, format)
  )`;

  await sql`
  CREATE TABLE channel_format_targets (
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    format TEXT NOT NULL,
    platform TEXT NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    PRIMARY KEY (channel_id, format, platform)
  )`;

  await sql`
  CREATE TABLE channel_settings (
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (channel_id, key)
  )`;

  await sql`
  CREATE TABLE channel_mode_revisions (
    id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    mode_id TEXT NOT NULL,
    harness_id TEXT NOT NULL,
    engine_id TEXT NOT NULL,
    config_snapshot JSONB NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    created_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;

  await sql`
  CREATE TABLE channel_feature_flags (
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    flag TEXT NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (channel_id, flag)
  )`;

  await sql`
  CREATE TABLE provider_configs (
    id TEXT PRIMARY KEY,
    scope TEXT NOT NULL,
    channel_id TEXT REFERENCES channels(id) ON DELETE CASCADE,
    capability TEXT NOT NULL,
    provider_id TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    model TEXT,
    base_url TEXT,
    secret_encrypted TEXT,
    secret_hint TEXT,
    extra JSONB NOT NULL DEFAULT '{}',
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    priority INTEGER NOT NULL DEFAULT 100,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;

  await sql`
  CREATE TABLE channel_provider_bindings (
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    capability TEXT NOT NULL,
    provider_config_id TEXT NOT NULL REFERENCES provider_configs(id) ON DELETE CASCADE,
    priority INTEGER NOT NULL DEFAULT 100,
    required BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (channel_id, capability, provider_config_id)
  )`;

  await sql`
  CREATE TABLE provider_health (
    provider_config_id TEXT PRIMARY KEY REFERENCES provider_configs(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'unconfigured',
    consecutive_failures INTEGER NOT NULL DEFAULT 0,
    last_checked_at TIMESTAMPTZ,
    last_error TEXT,
    latency_ms INTEGER
  )`;

  await sql`
  CREATE TABLE platform_accounts (
    id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    platform TEXT NOT NULL,
    external_id TEXT,
    display_name TEXT NOT NULL DEFAULT '',
    access_token_encrypted TEXT,
    refresh_token_encrypted TEXT,
    token_expires_at TIMESTAMPTZ,
    scopes TEXT,
    status TEXT NOT NULL DEFAULT 'connected',
    metadata JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (channel_id, platform, external_id)
  )`;

  await sql`
  CREATE TABLE content_ideas (
    id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    angle TEXT NOT NULL DEFAULT '',
    format TEXT NOT NULL DEFAULT 'short',
    source TEXT NOT NULL DEFAULT 'manual',
    source_url TEXT,
    status TEXT NOT NULL DEFAULT 'new',
    score JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;

  await sql`
  CREATE TABLE generation_jobs (
    id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    idea_id TEXT REFERENCES content_ideas(id) ON DELETE SET NULL,
    format TEXT NOT NULL,
    topic TEXT NOT NULL DEFAULT '',
    mode_snapshot JSONB NOT NULL DEFAULT '{}',
    harness_snapshot JSONB NOT NULL DEFAULT '{}',
    engine_snapshot JSONB NOT NULL DEFAULT '{}',
    provider_binding_snapshot JSONB NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'queued',
    stage TEXT NOT NULL DEFAULT 'plan',
    progress INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    production_id TEXT,
    idempotency_key TEXT UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ
  )`;

  await sql`
  CREATE TABLE generation_checkpoints (
    id TEXT PRIMARY KEY,
    job_id TEXT NOT NULL REFERENCES generation_jobs(id) ON DELETE CASCADE,
    stage TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'done',
    data JSONB NOT NULL DEFAULT '{}',
    attempts INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;

  await sql`
  CREATE TABLE productions (
    id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    job_id TEXT REFERENCES generation_jobs(id) ON DELETE SET NULL,
    format TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    script JSONB NOT NULL DEFAULT '{}',
    packaging JSONB NOT NULL DEFAULT '{}',
    mode_id TEXT NOT NULL,
    harness_id TEXT NOT NULL,
    engine_id TEXT NOT NULL,
    duration_seconds NUMERIC(10,2) DEFAULT 0,
    aspect_ratio TEXT NOT NULL DEFAULT '9:16',
    video_path TEXT,
    thumbnail_path TEXT,
    caption_path TEXT,
    audio_path TEXT,
    simulated BOOLEAN NOT NULL DEFAULT FALSE,
    status TEXT NOT NULL DEFAULT 'needs_review',
    review_status TEXT NOT NULL DEFAULT 'pending',
    quality JSONB NOT NULL DEFAULT '{}',
    provenance JSONB NOT NULL DEFAULT '{}',
    disclosure JSONB NOT NULL DEFAULT '{}',
    cost NUMERIC(12,4) NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    approved_at TIMESTAMPTZ,
    approved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    published_at TIMESTAMPTZ
  )`;

  await sql`
  CREATE TABLE production_scenes (
    id TEXT PRIMARY KEY,
    production_id TEXT NOT NULL REFERENCES productions(id) ON DELETE CASCADE,
    idx INTEGER NOT NULL,
    kind TEXT NOT NULL DEFAULT 'scene',
    narration TEXT NOT NULL DEFAULT '',
    on_screen TEXT NOT NULL DEFAULT '',
    duration_seconds NUMERIC(10,2) NOT NULL DEFAULT 4,
    visual JSONB NOT NULL DEFAULT '{}',
    data JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;

  await sql`
  CREATE TABLE content_reviews (
    id TEXT PRIMARY KEY,
    production_id TEXT NOT NULL REFERENCES productions(id) ON DELETE CASCADE,
    reviewer_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    decision TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;

  await sql`
  CREATE TABLE artifacts (
    id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    production_id TEXT REFERENCES productions(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    path TEXT NOT NULL,
    mime TEXT NOT NULL DEFAULT '',
    bytes BIGINT NOT NULL DEFAULT 0,
    sha256 TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;

  await sql`
  CREATE TABLE cost_journal (
    id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    production_id TEXT REFERENCES productions(id) ON DELETE CASCADE,
    provider_config_id TEXT,
    capability TEXT NOT NULL,
    units NUMERIC(12,4) NOT NULL DEFAULT 0,
    amount NUMERIC(12,4) NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'USD',
    note TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;

  await sql`
  CREATE TABLE cost_budgets (
    id TEXT PRIMARY KEY,
    channel_id TEXT REFERENCES channels(id) ON DELETE CASCADE,
    category TEXT NOT NULL,
    period TEXT NOT NULL DEFAULT 'monthly',
    cap_amount NUMERIC(12,2) NOT NULL,
    currency TEXT NOT NULL DEFAULT 'USD',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (channel_id, category, period)
  )`;

  await sql`
  CREATE TABLE publish_targets (
    id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    production_id TEXT NOT NULL REFERENCES productions(id) ON DELETE CASCADE,
    platform TEXT NOT NULL,
    platform_account_id TEXT REFERENCES platform_accounts(id) ON DELETE SET NULL,
    format TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued',
    scheduled_for TIMESTAMPTZ,
    published_at TIMESTAMPTZ,
    external_video_id TEXT,
    external_url TEXT,
    idempotency_key TEXT UNIQUE,
    attempt INTEGER NOT NULL DEFAULT 0,
    error_message TEXT,
    metadata JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;

  await sql`
  CREATE TABLE platform_metrics_daily (
    id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    platform TEXT NOT NULL,
    external_video_id TEXT,
    date TEXT NOT NULL,
    views INTEGER NOT NULL DEFAULT 0,
    impressions INTEGER NOT NULL DEFAULT 0,
    ctr REAL,
    watch_time_seconds INTEGER NOT NULL DEFAULT 0,
    avg_view_duration_seconds REAL,
    likes INTEGER NOT NULL DEFAULT 0,
    comments INTEGER NOT NULL DEFAULT 0,
    shares INTEGER NOT NULL DEFAULT 0,
    followers_delta INTEGER NOT NULL DEFAULT 0,
    revenue NUMERIC(12,2) NOT NULL DEFAULT 0,
    raw JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (channel_id, platform, external_video_id, date)
  )`;

  await sql`
  CREATE TABLE packaging_experiments (
    id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    production_id TEXT NOT NULL REFERENCES productions(id) ON DELETE CASCADE,
    platform TEXT NOT NULL,
    metric TEXT NOT NULL DEFAULT 'ctr',
    status TEXT NOT NULL DEFAULT 'running',
    winner_variant TEXT,
    confidence REAL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    concluded_at TIMESTAMPTZ
  )`;

  await sql`
  CREATE TABLE packaging_variants (
    id TEXT PRIMARY KEY,
    experiment_id TEXT NOT NULL REFERENCES packaging_experiments(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    thumbnail_path TEXT,
    caption TEXT NOT NULL DEFAULT '',
    hashtags TEXT NOT NULL DEFAULT '',
    exposures INTEGER NOT NULL DEFAULT 0,
    clicks INTEGER NOT NULL DEFAULT 0,
    views INTEGER NOT NULL DEFAULT 0,
    watch_time_seconds INTEGER NOT NULL DEFAULT 0
  )`;

  await sql`
  CREATE TABLE audience_comments (
    id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    platform TEXT NOT NULL,
    external_id TEXT NOT NULL,
    production_id TEXT REFERENCES productions(id) ON DELETE SET NULL,
    author TEXT NOT NULL DEFAULT '',
    text TEXT NOT NULL DEFAULT '',
    likes INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'new',
    reply_draft TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (channel_id, platform, external_id)
  )`;

  await sql`
  CREATE TABLE jobs (
    id TEXT PRIMARY KEY,
    channel_id TEXT REFERENCES channels(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'queued',
    run_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 3,
    lease_until TIMESTAMPTZ,
    locked_by TEXT,
    last_error TEXT,
    result JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;

  await sql`
  CREATE TABLE notifications (
    id TEXT PRIMARY KEY,
    channel_id TEXT,
    user_id TEXT,
    type TEXT NOT NULL,
    level TEXT NOT NULL DEFAULT 'info',
    title TEXT NOT NULL,
    message TEXT NOT NULL DEFAULT '',
    data JSONB NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'unread',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;

  await sql`
  CREATE TABLE readiness_runs (
    id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending',
    checks JSONB NOT NULL DEFAULT '[]',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;

  await sql`
  CREATE TABLE app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;

  await sql`CREATE INDEX idx_productions_channel ON productions(channel_id, status)`;
  await sql`CREATE INDEX idx_generation_jobs_channel ON generation_jobs(channel_id, status)`;
  await sql`CREATE INDEX idx_jobs_due ON jobs(status, run_at)`;
  await sql`CREATE INDEX idx_publish_targets_due ON publish_targets(status, scheduled_for)`;
  await sql`CREATE INDEX idx_metrics_channel_date ON platform_metrics_daily(channel_id, date)`;
  await sql`CREATE INDEX idx_notifications_user ON notifications(user_id, status)`;
  await sql`CREATE INDEX idx_audit_created ON audit_log(created_at DESC)`;
  await sql`CREATE INDEX idx_cost_journal_channel ON cost_journal(channel_id, created_at)`;
}
