import { many, one, query } from '../db/pool.mjs';
import { id as genId } from '../db/ids.mjs';
import { runGenerationJob } from '../pipeline/runner.mjs';
import { executePublishTarget } from '../domain/publishing/planner.mjs';
import { recordDailyMetrics } from '../domain/analytics/service.mjs';
import { notify } from '../domain/notifications/service.mjs';
import { nextSlot } from '../domain/publishing/planner.mjs';
import { config } from '../config.mjs';

// Workers (plan §13): jobs table as the queue with atomic leases.
// All run in-process for v1 with the same DB lease shape that allows
// splitting them into separate processes without code changes.

const WORKER_ID = `worker-${process.pid}-${Math.random().toString(36).slice(2, 6)}`;

// Atomic job claim (plan §13.1): UPDATE … WHERE lease free returns rows only to the winner
async function claimJob(type) {
  const rows = await query({
    text: `UPDATE jobs SET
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
    text: `UPDATE jobs SET status='done', result=$1, lease_until=NULL, locked_by=NULL WHERE id=$2`,
    values: [JSON.stringify(result || {}), job.id]
  });
}

async function failJob(job, err) {
  if (job.attempts >= job.max_attempts) {
    await query({
      text: `UPDATE jobs SET status='dead', last_error=$1, lease_until=NULL, locked_by=NULL WHERE id=$2`,
      values: [String(err.message || err).slice(0, 400), job.id]
    });
    await notify({
      channelId: job.channel_id, type: 'job_dead', level: 'error',
      title: 'Job dead-lettered',
      message: `${job.type} job failed ${job.attempts} times: ${String(err.message || err).slice(0, 160)}`
    });
  } else {
    const backoffMs = Math.min(2 ** job.attempts * 30_000, 3_600_000);
    await query({
      text: `UPDATE jobs SET status='queued', last_error=$1, run_at = now() + ($2::bigint * interval '1 millisecond'), lease_until=NULL, locked_by=NULL WHERE id=$3`,
      values: [String(err.message || err).slice(0, 400), backoffMs, job.id]
    });
  }
}

async function reclaimExpiredLeases() {
  await query({
    text: `UPDATE jobs SET status='queued', lease_until=NULL, locked_by=NULL
           WHERE status='running' AND lease_until < now()`
  });
}

// ── Generation worker loop ──────────────────────────────────────────────
export async function generationTick() {
  const job = await claimJob('generate');
  if (!job) return;
  try {
    // load the generation_jobs row this job refers to
    const gj = await one({ text: `SELECT * FROM generation_jobs WHERE id=$1`, values: [job.payload.generationJobId] });
    if (!gj) throw new Error('generation job row missing');
    await query({ text: `UPDATE generation_jobs SET status='running', started_at=now() WHERE id=$1`, values: [gj.id] });
    const result = await runGenerationJob({ job: gj });
    await query({
      text: `UPDATE generation_jobs SET status='completed', completed_at=now(), production_id=$1, progress=100 WHERE id=$2`,
      values: [result.productionId, gj.id]
    });
    await finishJob(job, result);
  } catch (err) {
    const gjId = job.payload?.generationJobId;
    if (gjId) {
      await query({
        text: `UPDATE generation_jobs SET status='failed', error=$1, completed_at=now() WHERE id=$2`,
        values: [String(err.message || err).slice(0, 400), gjId]
      }).catch(() => {});
    }
    await failJob(job, err);
  }
}

// ── Publish worker loop ────────────────────────────────────────────────
export async function publishTick() {
  const job = await claimJob('publish');
  if (!job) return;
  try {
    await executePublishTarget(job.payload.publishTargetId, {
      dryRun: job.payload.dryRun === true
    });
    await finishJob(job, { publishTargetId: job.payload.publishTargetId });
  } catch (err) {
    await failJob(job, err);
  }
}

// ── Scheduler (plan §13.2): due slots + due publish targets ────────────
export async function schedulerTick() {
  // 1) publish targets whose scheduled_for is due → publish jobs
  const due = await many({
    text: `SELECT pt.id, c.dry_run
           FROM publish_targets pt JOIN channels c ON c.id = pt.channel_id
           WHERE pt.status IN ('queued','scheduled') AND (pt.scheduled_for IS NULL OR pt.scheduled_for <= now())`,
  });
  for (const t of due) {
    await enqueue('publish', { channel_id: null, payload: { publishTargetId: t.id, dryRun: t.dry_run } });
  }

  // 2) generation slots for active channels
  const channels = await many({
    text: `SELECT c.*, cf.format, cf.publish_windows, cf.videos_per_week
           FROM channels c
           JOIN channel_formats cf ON cf.channel_id = c.id AND cf.enabled = TRUE
           WHERE c.status = 'active'`
  });
  for (const ch of channels) {
    const idea = await one({
      text: `SELECT * FROM content_ideas WHERE channel_id=$1 AND status='new' ORDER BY created_at ASC LIMIT 1`,
      values: [ch.id]
    });
    if (!idea) continue;
    await enqueueGeneration({ channel: ch, idea });
  }

  // 3) maintenance housekeeping (fast, every tick)
  await reclaimExpiredLeases();
  await query({ text: `DELETE FROM notifications WHERE created_at < now() - interval '30 days'` });
  await query({ text: `DELETE FROM sessions WHERE expires_at < now()` });
}

async function enqueueGeneration({ channel, idea }) {
  // idempotency: one active generation job per channel+format+idea (plan §13.1)
  const idem = `${channel.id}|${idea.format || channel.format}|${idea.id}`;
  const existing = await one({
    text: `SELECT id FROM generation_jobs WHERE idempotency_key=$1 AND status IN ('queued','running')`,
    values: [idem]
  });
  if (existing) return existing.id;

  const gjId = genId('gj');
  await query({
    text: `INSERT INTO generation_jobs (id, channel_id, idea_id, format, topic, status, idempotency_key)
           VALUES ($1,$2,$3,$4,$5,'queued',$6)`,
    values: [gjId, channel.id, idea.id, channel.format, idea.title, idem]
  });
  await query({ text: `UPDATE content_ideas SET status='queued' WHERE id=$1`, values: [idea.id] });

  const runAt = nextSlot({ windows: idea.format === 'short' ? ['09:00', '18:00'] : ['10:00'], timezone: channel.timezone });
  await enqueue('generate', {
    channel_id: channel.id,
    payload: { generationJobId: gjId },
    runAt
  });
  return gjId;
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
  // Real adapters pull here per platform; YouTube Analytics API when tokens
  // are present. Placeholder returns honest no-op until a live adapter lands.
  return { synced: 0, note: 'live analytics adapters are per-platform opt-in; none ran this tick' };
}

// ── Main worker loop ───────────────────────────────────────────────────
export function startWorkers({ logger = console } = {}) {
  let schedulerBusy = false;
  let genBusy = false;
  let pubBusy = false;

  const runLoop = (name, fn, interval) => setInterval(async () => {
    if (name === 'gen' && genBusy) return;
    if (name === 'pub' && pubBusy) return;
    if (name === 'sch' && schedulerBusy) return;
    if (name === 'gen') genBusy = true;
    else if (name === 'pub') pubBusy = true;
    else schedulerBusy = true;
    try {
      await fn();
    } catch (err) {
      logger.error?.(`[worker:${name}]`, err.message);
    } finally {
      if (name === 'gen') genBusy = false;
      else if (name === 'pub') pubBusy = false;
      else schedulerBusy = false;
    }
  }, interval);

  const timers = [
    runLoop('sch', schedulerTick, config.schedulerIntervalMs),
    runLoop('gen', generationTick, Math.max(5_000, Math.round(config.workerIntervalMs / 3))),
    runLoop('pub', publishTick, Math.max(5_000, Math.round(config.workerIntervalMs / 3))),
    runLoop('ana', analyticsTick, 15 * 60_000)
  ];
  logger.log?.(`[workers] scheduler + generation + publish + analytics loops started (${WORKER_ID})`);
  return { stop: () => timers.forEach(t => clearInterval(t)) };
}
