import { one, many, query } from '../db/pool.mjs';
import { id as genId } from '../db/ids.mjs';
import { getHarnessClass } from '../harness/registry.mjs';
import { makeCtx } from './stages.mjs';
import { resolveProvider } from '../domain/providers/registry.mjs';
import { getMode, durationBounds } from '../domain/modes/manifests.mjs';
import { notify } from '../domain/notifications/service.mjs';

// Pipeline runner (plan §8.1): loads channel + harness + providers, runs
// the harness stage plan with per-stage checkpoints (resume on crash),
// bounded retries, then the review gate.

const MAX_STAGE_ATTEMPTS = 3;

// ctx state is JSON-safe: persisted into each checkpoint and hydrated on
// resume so a crashed run continues exactly where it stopped (plan §8.1
// "Resumable generation": every stage is checkpointed).
const CTX_KEYS = ['script', 'packaging', 'narrationEvents', 'segments', 'narrationPath',
  'bgmPath', 'finalAudioPath', 'assPath', 'srtPath', 'videoPath', 'thumbnailPath',
  'productionId', 'cost', 'warnings', 'totalDuration', 'quality', 'durationBounds', 'plan', 'licenseMusic',
  'promptVersion', 'captionStyle', 'noNarration', 'variant'];

function snapshotCtx(ctx) {
  const out = {};
  for (const k of CTX_KEYS) if (ctx[k] !== undefined) out[k] = ctx[k];
  return out;
}

function hydrateCtx(ctx, state) {
  if (!state) return;
  for (const [k, v] of Object.entries(state)) if (v !== undefined && v !== null) ctx[k] = v;
}

// Does this production get a companion hook short?
//
// The channel's formats live in their own table (`channel_formats`). The
// raw channels row has no `formats` property — only the service-layer
// `getChannel()` attaches one — so the hook check used to read
// `channel.formats`, which was always undefined, and the feature could
// never fire: a long-form channel with shorts_hook turned on silently
// produced no companion short.
export async function hookShortEnabled(channelId, { format, simulated }) {
  if (format !== 'long' || simulated) return false;
  const formats = await many({
    text: `SELECT format, enabled, shorts_hook FROM channel_formats WHERE channel_id = $1`,
    values: [channelId]
  });
  return formats.some(f => f.format === 'long' && f.shorts_hook)
    && formats.some(f => f.format === 'short' && f.enabled);
}

export async function runGenerationJob({ job }) {
  const channel = await one({
    text: `SELECT * FROM channels WHERE id = $1`,
    values: [job.channel_id]
  });
  if (!channel) throw new Error(`channel ${job.channel_id} not found`);
  if (channel.status === 'archived') throw new Error('channel is archived');

  const formatRow = await one({
    text: `SELECT * FROM channel_formats WHERE channel_id = $1 AND format = $2`,
    values: [job.channel_id, job.format]
  });
  if (!formatRow) throw new Error(`format ${job.format} not configured for channel`);

  const harnessId = job.harness_snapshot?.id || channel.harness_id;
  const engineId = job.engine_snapshot?.id || channel.engine_id;
  const HarnessClass = getHarnessClass(harnessId);
  if (!HarnessClass) throw new Error(`harness ${harnessId} not found in registry`);

  // Snapshot the mode triple onto the job once (in-flight production safety, plan §5.6)
  if (!job.harness_snapshot?.id) {
    const mode = getMode(channel.mode_id);
    await query({
      text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ generation_jobs SET mode_snapshot=$1, harness_snapshot=$2, engine_snapshot=$3 WHERE id=$4`,
      values: [
        JSON.stringify({ id: channel.mode_id, label: mode?.label, capabilities: mode?.capabilities }),
        JSON.stringify({ id: harnessId }),
        JSON.stringify({ id: engineId }),
        job.id
      ]
    });
  }

  // Resolve providers through the registry — the mode lock does its job here:
  // forbidden capabilities simply resolve to null and their stages throw
  // honest errors if reached (they never are, by stage-plan construction).
  const capabilities = ['text', 'tts', 'image', 'music'];
  const providers = {};
  for (const cap of capabilities) {
    providers[cap] = await resolveProvider({
      channelId: channel.id,
      capability: cap,
      costMode: channel.cost_mode,
      modeId: channel.mode_id,
      requireHealthy: false // degraded providers still allowed; health feeds UI
    });
  }
  providers.video = null; // video adapters wired per provider when implemented

  // The channel's chosen narration voice (wizard Brand step) rides on the
  // tts provider's extra so every adapter sees it (extra.voice).
  if (providers.tts && channel.brand?.voice) {
    providers.tts = { ...providers.tts, extra: { ...(providers.tts.extra || {}), voice: channel.brand.voice } };
  }

  const ctx = makeCtx({ job, channel, formatRow, providers, logger: console });
  // The manifest bound is the ceiling; the operator's per-format max is the
  // real limit. A short format configured for 30s used to pass QA at 45s
  // because only the manifest's 60s bound was consulted.
  const modeBounds = durationBounds(channel.mode_id, job.format) || { min: 0, max: formatRow.max_duration_seconds };
  ctx.durationBounds = {
    min: modeBounds.min || 0,
    max: Math.min(modeBounds.max || Infinity, Number(formatRow.max_duration_seconds) || Infinity)
  };

  // Resume: hydrate from the newest done checkpoint that persisted ctxState
  const doneState = await one({
    text: `SELECT data->'ctxState' AS state FROM generation_checkpoints
           WHERE job_id = $1 AND status = 'done' AND data->'ctxState' IS NOT NULL
           ORDER BY created_at DESC LIMIT 1`,
    values: [job.id]
  });
  if (doneState?.state) hydrateCtx(ctx, doneState.state);

  const stagePlanList = HarnessClass.stagePlan({ channel, format: job.format });
  const checkpoints = await loadCheckpoints(job.id);
  const done = new Set(checkpoints.map(c => c.stage));

  for (const stage of stagePlanList) {
    if (done.has(stage)) continue;
    await query({ text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ generation_jobs SET stage=$1, progress=$2 WHERE id=$3`, values: [stage, progressFor(stage, stagePlanList), job.id] });

    let lastErr = null;
    for (let attempt = 1; attempt <= MAX_STAGE_ATTEMPTS; attempt++) {
      try {
        await HarnessClass.execute(stage, ctx);
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        await query({
          text: `INSERT INTO generation_checkpoints (id, job_id, stage, status, data, attempts) VALUES ($1,$2,$3,'failed',$4,$5)`,
          values: [genId('ckp'), job.id, stage, JSON.stringify({ error: String(err.message).slice(0, 400) }), attempt]
        });
        if (attempt < MAX_STAGE_ATTEMPTS) await sleep(8000 * attempt); // ride out transient memory/CPU pressure
      }
    }
    if (lastErr) throw lastErr;

    await query({
      text: `INSERT INTO generation_checkpoints (id, job_id, stage, status, data) VALUES ($1,$2,$3,'done',$4)`,
      values: [genId('ckp'), job.id, stage, JSON.stringify({ summary: stageSummary(ctx, stage), ctxState: snapshotCtx(ctx) })]
    });
    await query({ text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ generation_jobs SET progress=$1 WHERE id=$2`, values: [progressFor(stage, stagePlanList), job.id] });
  }

  // Final state: needs_review (or needs_attention when QA failed → simulated)
  const production = await one({ text: `SELECT /* unscoped: id-addressed from a channel-scoped read */ id, status, simulated, quality FROM productions WHERE job_id=$1`, values: [job.id] });
  if (!production) throw new Error('pipeline finished without a production row');

  // ── Approval gate (finally real) ─────────────────────────────────────
  // The wizard promised: approvalRequired OFF → "the agent picks a suitable
  // publish time itself and publishes automatically". The gate used to be
  // stored and never read — every production waited for a human click
  // whatever the channel said. Auto-approve only when QA actually passed;
  // any failure in the auto path falls back to the human review queue
  // instead of silently dropping the video.
  let autoApproved = false;
  if (!production.simulated && channel.gates?.approvalRequired === false) {
    try {
      const { approveProduction } = await import('../domain/publishing/planner.mjs');
      await approveProduction(production.id, {
        userId: null,
        notes: 'auto-approved: channel has the approval gate turned off and QA passed',
        visibility: 'public',
        scheduledFor: null // the planner picks the channel's next publish window
      });
      autoApproved = true;
      await notify({
        channelId: channel.id,
        type: 'publish_queued', level: 'info',
        title: 'Video auto-approved',
        message: `"${ctx.packaging?.title || job.topic}" passed QA and was approved automatically — publish targets were created for the channel's windows.`,
        data: { production_id: production.id, job_id: job.id }
      });
    } catch (e) {
      // never lose the video: needs_review stands, the human decides
      console.warn('[runner] auto-approve failed, falling back to human review:', String(e?.message || e).slice(0, 200));
    }
  }

  if (!autoApproved) {
    await notify({
      channelId: channel.id,
      type: production.simulated ? 'job_dead' : 'review_required',
      level: production.simulated ? 'warn' : 'info',
      title: production.simulated ? 'Production failed QA' : 'Video ready for review',
      message: production.simulated
        ? `"${ctx.packaging?.title || job.topic}" finished but failed quality checks — it can never be approved.`
        : `"${ctx.packaging?.title || job.topic}" is waiting for your review and approval.`,
      // audit IN-06: the inbox links straight to this production's review row
      data: { production_id: production.id, job_id: job.id }
    });

    // Webhook events (plan §20.10): external tools react to the review gate
    const { emitEvent } = await import('../domain/webhooks/service.mjs');
    await emitEvent({
      channelId: channel.id,
      event: production.simulated ? 'job.dead' : 'review.required',
      payload: { production_id: production.id, title: ctx.packaging?.title || job.topic, format: job.format, simulated: production.simulated }
    });
  }

  // ── Hook shorts (user spec) ─────────────────────────────────────────
  // A long-form production on a channel whose long format has
  // shorts_hook = true also generates a SHORT: a suspense-summary of the
  // long video that hooks viewers over to it. The long video is made
  // first; the hook short is its companion.
  if (job.format === 'long' && !production.simulated) {
    try {
      if (await hookShortEnabled(channel.id, { format: job.format, simulated: production.simulated })) {
        const { enqueue } = await import('../workers/index.mjs');
        const hookJobId = genId('gj');
        const title = String(ctx.packaging?.title || job.topic || 'this video').slice(0, 120);
        await query({
          text: `INSERT INTO generation_jobs (id, channel_id, idea_id, format, topic, status, idempotency_key, brief)
                 VALUES ($1,$2,$3,'short',$4,'queued',$5,$6)`,
          values: [hookJobId, channel.id, job.idea_id || null,
            `Hook short: ${title}`,
            `hookshort|${production.id}`,
            'Write a 25-45 second hook short that summarizes the long video and LEAVES THE VIEWER IN SUSPENSE. Open with the scenario hook, tease the twist without revealing it, and end by pointing to the full video. It must stand alone as entertainment but make the full video irresistible.']
        });
        await enqueue('generate', { channel_id: channel.id, payload: { generationJobId: hookJobId, linked_production_id: production.id } });
        await notify({
          channelId: channel.id,
          type: 'info',
          level: 'info',
          title: 'Hook short queued',
          message: `A companion short for "${title}" was queued — it summarizes the long video and drives viewers to it.`,
          data: { production_id: production.id, generation_job_id: hookJobId, linked_production_id: production.id }
        });
      }
    } catch (e) {
      console.warn('[runner] hook-short enqueue failed:', String(e).slice(0, 200));
    }
  }

  return { productionId: production.id, status: production.status };
}

function progressFor(stage, plan) {
  const i = plan.indexOf(stage);
  return Math.min(95, Math.round(((i + 1) / plan.length) * 100));
}

function stageSummary(ctx, stage) {
  if (stage === 'script') return { title: ctx.script?.title, scenes: ctx.script?.scenes?.length };
  if (stage === 'voice') return { duration: ctx.totalDuration };
  if (stage === 'qa') return { quality: ctx.quality };
  return {};
}

async function loadCheckpoints(jobId) {
  return (await query({
    text: `SELECT stage, status FROM generation_checkpoints
           WHERE job_id = $1 AND status='done' AND id IN (SELECT MAX(id) FROM generation_checkpoints WHERE job_id=$1 GROUP BY stage)`,
    values: [jobId]
  })).rows;
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
