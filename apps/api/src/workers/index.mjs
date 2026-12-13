import { many, one, query } from '../db/pool.mjs';
import { id as genId } from '../db/ids.mjs';
import { runGenerationJob } from '../pipeline/runner.mjs';
import { executePublishTarget } from '../domain/publishing/planner.mjs';
import { notify } from '../domain/notifications/service.mjs';
import { nextSlot } from '../domain/publishing/planner.mjs';
import { validPublishWindows } from '../domain/channels/service.mjs';
import { webhookTick } from '../domain/webhooks/service.mjs';
import { config } from '../config.mjs';

// Workers (plan §13): jobs table as the queue with atomic leases.
// All run in-process for v1 with the same DB lease shape that allows
// splitting them into separate processes without code changes.

const WORKER_ID = `worker-${process.pid}-${Math.random().toString(36).slice(2, 6)}`;

// Atomic job claim (plan §13.1): UPDATE … WHERE lease free returns rows only to the winner
async function claimJob(type) {
  const rows = await query({
    text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ jobs SET
             status='running', locked_by=$1, lease_until = now() + interval '5 minutes',
             attempts = attempts + 1
           WHERE id = (
             SELECT id FROM jobs
             WHERE type = $2 AND status = 'queued' AND run_at <= now()
             ORDER BY run_at ASC
             FOR UPDATE SKIP LOCKED
             LIMIT 1
           )
           RETURNING *`,
    values: [WORKER_ID, type]
  });
  return rows.rows[0] || null;
}

async function finishJob(job, result) {
  await query({
    text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ jobs SET status='done', result=$1, lease_until=NULL, locked_by=NULL WHERE id=$2`,
    values: [JSON.stringify(result || {}), job.id]
  });
}

async function failJob(job, err) {
  if (job.attempts >= job.max_attempts) {
    await query({
      text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ jobs SET status='dead', last_error=$1, lease_until=NULL, locked_by=NULL WHERE id=$2`,
      values: [String(err.message || err).slice(0, 400), job.id]
    });
    // a dead generate job must not leave its production in 'generating'
    // forever — fail it over to needs_attention (fail-closed: it can never
    // be approved, and the UI shows it as attention-needed, not stuck)
    if (job.type === 'generate' && job.payload?.generationJobId) {
      await query({
        text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ productions SET status='needs_attention'
               WHERE job_id=$1 AND status='generating'`,
        values: [job.payload.generationJobId]
      });
    }
    await notify({
      channelId: job.channel_id, type: 'job_dead', level: 'error',
      title: 'Job dead-lettered',
      message: `${job.type} job failed ${job.attempts} times: ${String(err.message || err).slice(0, 160)}`,
      // audit IN-06: carry the identifiers the inbox needs to deep-link
      data: { job_id: job.id, job_type: job.type, production_id: job.payload?.linked_production_id || null }
    });
  } else {
    const backoffMs = Math.min(2 ** job.attempts * 30_000, 3_600_000);
    await query({
      text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ jobs SET status='queued', last_error=$1, run_at = now() + ($2::bigint * interval '1 millisecond'), lease_until=NULL, locked_by=NULL WHERE id=$3`,
      values: [String(err.message || err).slice(0, 400), backoffMs, job.id]
    });
  }
}

async function reclaimExpiredLeases() {
  // With a heartbeat (renewLease) a lease only expires when the process is
  // genuinely gone. last_error records why the row came back.
  await query({
    text: `UPDATE /* unscoped: global work queue */ jobs SET status='queued', last_error='lease expired', lease_until=NULL, locked_by=NULL
           WHERE status='running' AND lease_until < now()`
  });
}

// Lease heartbeat (audit BE-14): rendering routinely takes longer than the
// 5-minute lease, so the reaper used to declare a live job abandoned,
// requeue it, and run the same generation twice against the same
// production. Renewed every 60s while the job is in flight.
export async function renewLease(jobId) {
  const r = await query({
    text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ jobs SET lease_until = now() + interval '5 minutes'
           WHERE id=$1 AND locked_by=$2 AND status='running'`,
    values: [jobId, WORKER_ID]
  });
  return (r.rowCount || 0) > 0;
}

function withHeartbeat(job) {
  const timer = setInterval(() => { renewLease(job.id).catch(() => {}); }, 60_000);
  timer.unref();
  return () => clearInterval(timer);
}

// ── Generation worker loop ──────────────────────────────────────────────
export async function generationTick() {
  // drain a small batch, not one job per tick: a restart backlog should not
  // be measured in hours at six jobs per minute (audit BE-14)
  for (let i = 0; i < 3; i++) {
    const job = await claimJob('generate');
    if (!job) return;
    const stopHeartbeat = withHeartbeat(job);
    try {
      // load the generation_jobs row this job refers to
      const gj = await one({ text: `SELECT /* unscoped: id-addressed from a channel-scoped read */ * FROM generation_jobs WHERE id=$1`, values: [job.payload.generationJobId] });
      if (!gj) throw new Error('generation job row missing');
      await query({ text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ generation_jobs SET status='running', started_at=now() WHERE id=$1`, values: [gj.id] });
      const result = await runGenerationJob({ job: gj });
      await query({
        text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ generation_jobs SET status='completed', completed_at=now(), production_id=$1, progress=100 WHERE id=$2`,
        values: [result.productionId, gj.id]
      });
      await finishJob(job, result);
    } catch (err) {
      const gjId = job.payload?.generationJobId;
      if (gjId) {
        await query({
          text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ generation_jobs SET status='failed', error=$1, completed_at=now() WHERE id=$2`,
          values: [String(err.message || err).slice(0, 400), gjId]
        }).catch(() => {});
      }
      await failJob(job, err);
    } finally {
      stopHeartbeat();
    }
  }
}

// ── Publish worker loop ────────────────────────────────────────────────
export async function publishTick() {
  const job = await claimJob('publish');
  if (!job) return;
  const stopHeartbeat = withHeartbeat(job);
  try {
    await executePublishTarget(job.payload.publishTargetId, {
      dryRun: job.payload.dryRun === true
    });
    await finishJob(job, { publishTargetId: job.payload.publishTargetId });
  } catch (err) {
    await failJob(job, err);
  } finally {
    stopHeartbeat();
  }
}

// ── Scheduler (plan §13.2): due slots + due publish targets ────────────
export async function schedulerTick() {
  // 1) publish targets whose scheduled_for is due → publish jobs
  const due = await many({
    text: `SELECT /* unscoped: global scheduler scan — every channel's due targets */ pt.id, pt.channel_id, c.dry_run
           FROM publish_targets pt JOIN channels c ON c.id = pt.channel_id
           WHERE pt.status IN ('queued','scheduled') AND (pt.scheduled_for IS NULL OR pt.scheduled_for <= now())`,
  });
  // Idempotent (audit BE-14): the old loop re-enqueued every due target on
  // every tick — an unbounded jobs-table leak that fought failTarget's own
  // backoff. Retry timing is owned by the scheduler alone.
  for (const t of due) {
    const existing = await one({
      text: `SELECT /* unscoped: id-addressed from a channel-scoped read */ id FROM jobs
              WHERE type='publish' AND payload->>'publishTargetId'=$1 AND status IN ('queued','running')`,
      values: [t.id]
    });
    if (existing) continue;
    await enqueue('publish', { channel_id: t.channel_id, payload: { publishTargetId: t.id, dryRun: t.dry_run } });
  }

  // 2) generation slots for active channels
  //
  // The channel's own format configuration is the source of truth here:
  // which formats are on, when they publish, and how many per week. The
  // scheduler used to hardcode the publish times ("09:00"/"18:00"/"10:00")
  // and ignore `publish_windows` and `videos_per_week` entirely, so every
  // configured schedule was decorative — every video was queued for the
  // same slot regardless of what the user set.
  const formatRows = await many({
    text: `SELECT c.id, c.timezone, c.cost_mode, cf.format, cf.publish_windows, cf.videos_per_week
           FROM channels c
           JOIN channel_formats cf ON cf.channel_id = c.id AND cf.enabled = TRUE
           WHERE c.status = 'active' AND c.mode_id != 'clips'
           ORDER BY c.id, cf.format`
  });
  for (const ch of formatRows) {
    // An idea made for this format first, a format-agnostic idea second.
    // An idea for a format this channel does not publish is left alone:
    // rendering it in another format quietly produces the wrong video.
    const idea = await one({
      text: `SELECT * FROM content_ideas
             WHERE channel_id=$1 AND status='new' AND (format=$2 OR format IS NULL OR format='')
             ORDER BY (format=$2) DESC, created_at ASC LIMIT 1`,
      values: [ch.id, ch.format]
    });
    if (!idea) continue;
    await enqueueGeneration({ channel: ch, idea });
  }

  // 3) maintenance housekeeping (fast, every tick)
  await reclaimExpiredLeases();
  await query({ text: `DELETE /* unscoped: expired-session sweep */ FROM sessions WHERE expires_at < now()` });
}

async function enqueueGeneration({ channel, idea }) {
  // idempotency: one active generation job per channel+format+idea (plan §13.1)
  //
  // The format is the idea's own: the old code took it from the joined
  // channel_formats row, so on a channel with both a short and a long
  // format a "long" idea was generated as a short — the idea's format was
  // stored, displayed and then ignored.
  const format = idea.format || channel.format;
  const idem = `${channel.id}|${format}|${idea.id}`;
  const existing = await one({
    text: `SELECT /* unscoped: idempotency key embeds the channel scope */ id FROM generation_jobs WHERE idempotency_key=$1 AND status IN ('queued','running')`,
    values: [idem]
  });
  if (existing) return existing.id;

  const gjId = genId('gj');
  await query({
    text: `INSERT INTO generation_jobs (id, channel_id, idea_id, format, topic, status, idempotency_key)
           VALUES ($1,$2,$3,$4,$5,'queued',$6)`,
    values: [gjId, channel.id, idea.id, format, idea.title, idem]
  });
  await query({ text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ content_ideas SET status='queued' WHERE id=$1`, values: [idea.id] });

  // publish windows: the channel's own, not a hardcoded default. An
  // unusable window is dropped rather than rolling the slot days away.
  const windows = validPublishWindows(channel.publish_windows);
  const usable = windows.length ? windows : (format === 'short' ? ['09:00', '18:00'] : ['10:00']);

  // cadence: videos_per_week spreads the queue across the week. Without
  // it every pending video landed in the same slot and the whole batch
  // published together, whatever the user set.
  const perWeek = Number(channel.videos_per_week) > 0 ? Number(channel.videos_per_week) : (format === 'short' ? 5 : 3);
  const stepDays = Math.max(1, Math.round(7 / perWeek));

  const pending = await one({
    text: `SELECT COUNT(*)::int AS n FROM generation_jobs
           WHERE channel_id=$1 AND format=$2 AND status IN ('queued','running')`,
    values: [channel.id, format]
  });
  // this job is already in the count, so the first one is offset by 0
  const offset = stepDays * Math.max(0, Number(pending?.n || 0) - 1);
  const runAt = addDays(nextSlot({ windows: usable, timezone: channel.timezone }), offset);

  await enqueue('generate', {
    channel_id: channel.id,
    payload: { generationJobId: gjId },
    runAt
  });
  return gjId;
}

function addDays(date, days) {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

export async function enqueue(type, { channel_id = null, payload = {}, runAt = new Date() } = {}) {
  const jid = genId('job');
  await query({
    text: `INSERT INTO jobs (id, channel_id, type, payload, run_at) VALUES ($1,$2,$3,$4,$5)`,
    values: [jid, channel_id, type, JSON.stringify(payload), runAt]
  });
  return jid;
}

// ── Analytics sync (every 15 min): pulls per connected account ──────────
export async function analyticsTick() {
  const accounts = await many({
    text: `SELECT pa.*, c.name AS channel_name FROM platform_accounts pa JOIN channels c ON c.id = pa.channel_id WHERE pa.status='connected'`
  });
  if (!accounts.length) return { synced: 0, note: 'no platform accounts connected — nothing to sync (data shows as unavailable, never as zero)' };

  // YouTube: real per-video statistics + comment threads.
  const { syncAllYouTube } = await import('../domain/analytics/youtube_sync.mjs');
  const results = await syncAllYouTube();
  const synced = results.reduce((a, r) => a + (r.metrics || 0), 0);
  return {
    synced,
    note: synced ? `youtube: ${synced} videos updated, ${results.reduce((a, r) => a + (r.comments || 0), 0)} comments pulled` : 'connected accounts synced (no new data this tick)'
  };
}

// ── Data retention (plan §20.9): policy-driven pruning, hourly ──────────
// Final videos and thumbnails are NEVER auto-deleted; only intermediate
// artifacts, old notifications/audit rows, done jobs and stale deliveries.
export async function retentionTick({ logger = console } = {}) {
  const settings = Object.fromEntries(
    (await many({ text: `SELECT key, value FROM app_settings WHERE key LIKE 'retention.%'` })).map(r => [r.key, Number(r.value)])
  );
  const days = (key, fallback) => (Number.isFinite(settings[key]) && settings[key] > 0 ? settings[key] : fallback);
  const pruned = {};

  pruned.notifications = await prune(`DELETE /* unscoped: retention sweep, all channels by design */ FROM notifications WHERE created_at < now() - ($1 || ' days')::interval`, days('retention.notifications_days', 30));
  pruned.audit = await prune(`DELETE /* unscoped: retention sweep, all channels by design */ FROM audit_log WHERE created_at < now() - ($1 || ' days')::interval`, days('retention.audit_days', 180));
  pruned.webhook_deliveries = await prune(
    `DELETE FROM webhook_deliveries WHERE status IN ('delivered','dead') AND created_at < now() - ($1 || ' days')::interval`,
    days('retention.webhook_deliveries_days', 14)
  );
  pruned.jobs = await prune(`DELETE /* unscoped: global work queue */ FROM jobs WHERE status IN ('done','dead') AND run_at < now() - ($1 || ' days')::interval`, days('retention.jobs_days', 30));

  // Intermediate artifacts (captions/srt/narration) — finals excluded
  const artifactDays = days('retention.intermediate_artifacts_days', 14);
  const stale = await many({
    text: `SELECT /* unscoped: retention sweep, all channels by design */ id, path FROM artifacts
           WHERE kind NOT IN ('video','thumbnail') AND created_at < now() - ($1 || ' days')::interval
           LIMIT 500`,
    values: [artifactDays]
  });
  let files = 0;
  const removable = [];
  for (const a of stale) {
    let abs = null;
    try {
      const path = await import('node:path');
      abs = path.resolve(config.dataDir, a.path);
      // Containment by path.relative, not a string prefix (the same guard
      // media/storage.mjs uses): a stored path that escapes DATA_DIR must
      // never be turned into a delete. A prefix check would accept
      // "/srv/data-evil" for a dataDir of "/srv/data". The row is kept, so
      // the bad path stays visible instead of being silently forgotten.
      const rel = path.relative(config.dataDir, abs);
      if (rel.startsWith('..') || path.isAbsolute(rel)) {
        logger.warn?.(`[retention] skipped an artifact path outside DATA_DIR: ${a.id}`);
        continue;
      }
    } catch { /* the path could not be resolved — treat the row as stale */ }
    removable.push(a.id);
    try {
      const fs = await import('node:fs');
      if (abs && fs.existsSync(abs)) { fs.rmSync(abs, { force: true }); files++; }
    } catch { /* file already gone */ }
  }
  if (removable.length) await query({ text: `DELETE /* unscoped: id-addressed from a channel-scoped read */ FROM artifacts WHERE id = ANY($1::text[])`, values: [removable] });
  pruned.intermediate_artifacts = removable.length;
  pruned.skipped_artifacts = stale.length - removable.length;

  // Run dirs hold scene clips and mux temps; finals are copied out to media/
  try {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const runsDir = path.join(config.dataDir, 'runs');
    if (fs.existsSync(runsDir)) {
      const cutoff = Date.now() - artifactDays * 86400_000;
      let dirs = 0;
      for (const entry of fs.readdirSync(runsDir)) {
        const dir = path.join(runsDir, entry);
        try { if (fs.statSync(dir).mtimeMs < cutoff) { fs.rmSync(dir, { recursive: true, force: true }); dirs++; } } catch { }
      }
      pruned.run_dirs = dirs;
    }
  } catch { /* runs dir missing — nothing to prune */ }

  pruned.files_deleted = files;
  if (Object.values(pruned).some(n => n > 0)) {
    logger.log?.('[retention]', JSON.stringify(pruned));
  }
  await query({
    text: `INSERT INTO app_settings (key, value, description) VALUES ('retention.last_run', to_jsonb(now())::text, 'last retention worker run (iso timestamp)')
           ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`
  }).catch(() => {});
  return pruned;
}

async function prune(text, d) {
  const res = await query({ text, values: [d] });
  return res.rowCount || 0;
}

// ── Main worker loop ───────────────────────────────────────────────────
export function startWorkers({ logger = console } = {}) {
  const runLoop = (name, fn, interval) => {
    // one loop at a time: a tick that is still running skips the next slot
    // instead of piling a second copy of the same work on top of it
    let busy = false;
    const timer = setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        await fn();
      } catch (err) {
        logger.error?.(`[worker:${name}]`, err.message);
      } finally {
        busy = false;
      }
    }, interval);
    return timer;
  };

  const timers = [
    runLoop('sch', schedulerTick, config.schedulerIntervalMs),
    runLoop('gen', generationTick, Math.max(5_000, Math.round(config.workerIntervalMs / 3))),
    runLoop('pub', publishTick, Math.max(5_000, Math.round(config.workerIntervalMs / 3))),
    runLoop('ana', analyticsTick, 15 * 60_000),
    runLoop('whk', webhookTick, 15_000),
    runLoop('ret', () => retentionTick({ logger }), 60 * 60_000)
  ];
  logger.log?.(`[workers] scheduler + generation + publish + analytics + webhooks + retention loops started (${WORKER_ID})`);
  return { stop: () => timers.forEach(t => clearInterval(t)) };
}
