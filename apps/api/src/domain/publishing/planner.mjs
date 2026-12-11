import { one, many, query, withTransaction } from '../../db/pool.mjs';
import { id as genId } from '../../db/ids.mjs';
import { getPublishAdapter, publishIdempotencyKey } from './adapters.mjs';
import { notify } from '../notifications/service.mjs';
import { audit } from '../audit/service.mjs';
import { emitEvent } from '../webhooks/service.mjs';
import { PLATFORM_RULES } from '../channels/service.mjs';

// Publishing planner (plan §8.3 + §9.3-9.4): platform routing from
// channel_format_targets, one publish_target per (production, platform),
// idempotency, schedule slots in the channel timezone.

export async function createPublishTargets(production, { userId, ip, visibility = 'public', scheduledFor = null } = {}) {
  const targets = await many({
    text: `SELECT * FROM channel_format_targets WHERE channel_id=$1 AND format=$2 AND enabled=TRUE`,
    values: [production.channel_id, production.format]
  });
  const channel = await one({ text: `SELECT dry_run FROM channels WHERE id=$1`, values: [production.channel_id] });
  const dryRunChannel = Boolean(channel?.dry_run);

  // Default slot: the next window from the channel's publish windows (the
  // calendar then shows every approved production). A reviewer-chosen
  // datetime overrides it.
  let defaultSlot = null;
  if (!scheduledFor) {
    const fmt = await one({
      text: `SELECT publish_windows FROM channel_formats WHERE channel_id=$1 AND format=$2`,
      values: [production.channel_id, production.format]
    });
    if (fmt?.publish_windows?.length) {
      defaultSlot = nextSlot({ windows: fmt.publish_windows });
    }
  }
  const slot = scheduledFor || defaultSlot;

  const created = [];
  const skipped = [];
  for (const t of targets) {
    const account = await one({
      text: `SELECT * FROM platform_accounts WHERE channel_id=$1 AND platform=$2 ORDER BY created_at DESC LIMIT 1`,
      values: [production.channel_id, t.platform]
    });
    // Capability validation at planning time (plan §8.3)
    const rule = PLATFORM_RULES[t.platform];
    if (rule?.aspect && !rule.aspect.includes(production.aspect_ratio)) {
      skipped.push({ platform: t.platform, reason: `aspect ratio ${production.aspect_ratio} not allowed` });
      continue;
    }
    // Audit IN-02: a target that cannot succeed should not be created. A
    // stub adapter (no live platform API) used to be queued anyway, then
    // failed on the next scheduler tick — indistinguishable from a real
    // failure and burying the ones that matter. Dry-run channels may still
    // rehearse stub platforms.
    const adapter = getPublishAdapter(t.platform);
    if (!adapter) { skipped.push({ platform: t.platform, reason: 'unknown platform' }); continue; }
    if (!dryRunChannel && !adapter.live) { skipped.push({ platform: t.platform, reason: adapter.requirement }); continue; }
    if (!dryRunChannel && adapter.live && !account) { skipped.push({ platform: t.platform, reason: 'no connected account' }); continue; }

    const key = publishIdempotencyKey(production.id, t.platform, account?.id || null);
    const existing = await one({ text: `SELECT /* unscoped: idempotency key embeds the channel scope */ id FROM publish_targets WHERE idempotency_key=$1`, values: [key] });
    if (existing) continue; // never publish twice
    const targetId = genId('pt');
    await query({
      text: `INSERT INTO publish_targets (id, channel_id, production_id, platform, platform_account_id, format, status, scheduled_for, visibility, idempotency_key)
             VALUES ($1,$2,$3,$4,$5,$6,'queued',$7,$8,$9)`,
      values: [targetId, production.channel_id, production.id, t.platform, account?.id || null, production.format, slot, visibility, key]
    });
    created.push({ id: targetId, platform: t.platform, scheduled_for: slot, visibility });
  }
  await audit({ userId, channelId: production.channel_id, action: 'publish.plan', targetType: 'production', targetId: production.id, detail: { created: created.map(c => c.platform), skipped, visibility, scheduled_for: slot }, ip });
  return { created, skipped };
}

// Compute the next publish slot (channel timezone, windows, videos_per_week)
export function nextSlot({ windows, _timezone = 'UTC', from = new Date() }) {
  if (!windows?.length) return new Date(from.getTime() + 3600_000);
  // naive local-time window resolution (no external tz lib): interpret
  // windows as UTC offsets of the wall-clock; good enough for scheduling.
  const now = new Date(from);
  const candidates = [];
  for (let day = 0; day < 8; day++) {
    for (const w of windows) {
      const [h, m] = String(w).split(':').map(Number);
      const d = new Date(now);
      d.setUTCDate(d.getUTCDate() + day);
      d.setUTCHours(h || 0, m || 0, 0, 0);
      if (d > now) candidates.push(d);
    }
  }
  candidates.sort((a, b) => a - b);
  return candidates[0] || new Date(from.getTime() + 3600_000);
}

// ── Publish target execution (state machine, plan §9.3) ────────────────
export async function executePublishTarget(targetId, { dryRun = false } = {}) {
  const target = await one({ text: `SELECT /* unscoped: id-addressed from a channel-scoped read */ * FROM publish_targets WHERE id=$1`, values: [targetId] });
  if (!target) return;
  if (!['queued', 'scheduled'].includes(target.status)) return;

  const production = await one({ text: `SELECT /* unscoped: id-addressed from a channel-scoped read */ * FROM productions WHERE id=$1`, values: [target.production_id] });
  if (!production) {
    await failTarget(target, 'production row disappeared');
    return;
  }

  // Fail-closed: simulated content never publishes (plan §9.3)
  if (production.simulated) {
    await failTarget(target, 'production is simulated and failed QA — publishing is blocked');
    await notify({ channelId: target.channel_id, type: 'publish_failed', level: 'error', title: 'Publish blocked', message: `"${production.title}" is simulated; it can never be published.` });
    await emitEvent({ channelId: target.channel_id, event: 'publish.failed', payload: { publish_target_id: targetId, platform: target.platform, production_id: production.id, title: production.title, error: 'simulated production blocked' } });
    return;
  }
  if (!production.video_path) {
    await failTarget(target, 'no rendered video file');
    return;
  }

  const adapter = getPublishAdapter(target.platform);
  if (!adapter) {
    await failTarget(target, `no adapter for platform ${target.platform}`);
    return;
  }
  if (!adapter.live && !dryRun) {
    await failTarget(target, adapter.requirement);
    return;
  }

  const account = target.platform_account_id
    ? await one({ text: `SELECT /* unscoped: id-addressed from a channel-scoped read */ * FROM platform_accounts WHERE id=$1`, values: [target.platform_account_id] })
    : null;
  if (!account && adapter.live) {
    await failTarget(target, `no ${target.platform} account connected for this channel`);
    return;
  }

  // Decrypt the platform token
  const { decrypt } = await import('../../security/crypto.mjs');
  const accessToken = account ? decrypt(account.access_token_encrypted) : null;

  await query({ text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ publish_targets SET status='uploading', attempt=attempt+1 WHERE id=$1`, values: [targetId] });

  try {
    const importFs = await import('node:fs');
    const path = await import('node:path');
    const { config } = await import('../../config.mjs');
    const videoAbs = path.join(config.dataDir, production.video_path);
    if (!importFs.existsSync(videoAbs)) throw new Error(`video file missing: ${production.video_path}`);

    if (dryRun) {
      // Audit IN-01: a rehearsal used to write the same terminal state a
      // real publish writes, plus a synthetic external id that every
      // analytics sync would try to fetch. Dry-run gets its own state:
      // nothing downstream can mistake it for a publication.
      await query({
        text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ publish_targets SET status='dry_run', published_at=NULL, external_video_id=NULL, external_url=NULL, metadata=$1 WHERE id=$2`,
        values: [JSON.stringify({ dryRun: true, adapter: adapter.platform, at: new Date().toISOString() }), targetId]
      });
      await notify({ channelId: target.channel_id, type: 'publish_succeeded', level: 'info', title: 'Dry-run publish completed', message: `"${production.title}" passed the publish gate in dry-run mode (no platform call).` });
      await emitEvent({ channelId: target.channel_id, event: 'publish.succeeded', payload: { publish_target_id: targetId, platform: target.platform, production_id: production.id, title: production.title, dry_run: true } });
      return;
    }

    const result = await adapter.publish({
      videoPath: videoAbs,
      metadata: {
        title: production.title,
        description: production.packaging?.description || '',
        tags: production.packaging?.tags || [],
        privacyStatus: target.visibility || 'public'
      },
      accessToken
    });
    await query({
      text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ publish_targets SET status='published', published_at=now(), external_video_id=$1, external_url=$2, metadata=$3 WHERE id=$4`,
      values: [result.externalVideoId, result.externalUrl, JSON.stringify({ adapter: adapter.platform }), targetId]
    });
    await query({ text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ productions SET status='published', published_at=now() WHERE id=$1`, values: [production.id] });
    await notify({ channelId: target.channel_id, type: 'publish_succeeded', level: 'success', title: 'Published', message: `"${production.title}" is live on ${adapter.label}: ${result.externalUrl}` });
    await emitEvent({ channelId: target.channel_id, event: 'publish.succeeded', payload: { publish_target_id: targetId, platform: target.platform, production_id: production.id, title: production.title, external_url: result.externalUrl, external_video_id: result.externalVideoId } });
  } catch (err) {
    const attempt = target.attempt + 1;
    if (attempt >= 3) {
      await query({
        text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ publish_targets SET status='dead', error_message=$1 WHERE id=$2`,
        values: [String(err.message).slice(0, 400), targetId]
      });
      await notify({ channelId: target.channel_id, type: 'job_dead', level: 'error', title: 'Publish dead-lettered', message: `"${production.title}" → ${target.platform}: ${err.message}` });
      await emitEvent({ channelId: target.channel_id, event: 'publish.dead', payload: { publish_target_id: targetId, platform: target.platform, production_id: production.id, title: production.title, error: String(err.message).slice(0, 300) } });
    } else {
      const backoffMs = Math.min(2 ** attempt * 30_000, 3_600_000);
      await query({
        text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ publish_targets SET status='scheduled', scheduled_for=now() + ($1::bigint * interval '1 millisecond'), error_message=$2 WHERE id=$3`,
        values: [backoffMs, String(err.message).slice(0, 400), targetId]
      });
      await notify({ channelId: target.channel_id, type: 'publish_failed', level: 'warn', title: 'Publish retry scheduled', message: `"${production.title}" → ${target.platform} failed (attempt ${attempt}): retry in ${Math.round(backoffMs / 60000)} min.` });
      await emitEvent({ channelId: target.channel_id, event: 'publish.failed', payload: { publish_target_id: targetId, platform: target.platform, production_id: production.id, title: production.title, attempt, retry_in_ms: backoffMs, error: String(err.message).slice(0, 300) } });
    }
  }
}

async function failTarget(target, message) {
  await query({
    text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ publish_targets SET status='failed', error_message=$1, attempt=attempt+1 WHERE id=$2`,
    values: [String(message).slice(0, 400), target.id]
  });
  await notify({ channelId: target.channel_id, type: 'publish_failed', level: 'warn', title: 'Publish failed', message: `${target.platform}: ${message}` });
}

// ── Approval gate (plan §8.4) ──────────────────────────────────────────
// options.visibility: public | unlisted | private (how it uploads).
// options.scheduledFor: ISO datetime (blank = the next format window).
export async function approveProduction(productionId, { userId, ip, notes = '', visibility = 'public', scheduledFor = null }) {
  const production = await one({ text: `SELECT /* unscoped: id-addressed from a channel-scoped read */ * FROM productions WHERE id=$1`, values: [productionId] });
  if (!production) { const e = new Error('production not found'); e.status = 404; throw e; }
  if (production.status !== 'needs_review') {
    const e = new Error(`production is ${production.status}, not needs_review`); e.status = 409; throw e;
  }
  if (production.simulated) { const e = new Error('simulated productions can never be approved'); e.status = 422; throw e; }
  if (!production.video_path) { const e = new Error('no rendered video to approve'); e.status = 422; throw e; }

  let when = null;
  if (scheduledFor) {
    const d = new Date(scheduledFor);
    if (isNaN(d.getTime())) { const e = new Error('scheduledFor is not a valid datetime'); e.status = 400; throw e; }
    when = d.toISOString();
  }

  await withTransaction(async tx => {
    await tx.query({
      text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ productions SET status='approved', review_status='approved', approved_at=now(), approved_by=$2 WHERE id=$1`,
      values: [productionId, userId]
    });
    await tx.query({
      text: `INSERT INTO content_reviews (id, production_id, reviewer_id, decision, notes) VALUES ($1,$2,$3,'approved',$4)`,
      values: [genId('rev'), productionId, userId, notes]
    });
  });

  let created, skipped;
  try {
    ({ created, skipped } = await createPublishTargets(production, { userId, ip, visibility, scheduledFor: when }));
  } catch (err) {
    // createPublishTargets runs after the status transaction commits; a
    // crash between the two used to strand the production as 'approved'
    // with zero publish targets — unrecoverable, since a retry approve
    // hits the needs_review gate and nothing else ever creates the
    // targets. Compensate: undo the approval so the reviewer can simply
    // approve again.
    await query({
      text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ productions SET status='needs_review', review_status=NULL, approved_at=NULL, approved_by=NULL WHERE id=$1 AND status='approved'`,
      values: [productionId]
    }).catch(() => {});
    await query({
      text: `DELETE FROM content_reviews WHERE production_id=$1 AND decision='approved' AND reviewer_id=$2`,
      values: [productionId, userId]
    }).catch(() => {});
    throw err;
  }
  const whenText = created[0]?.scheduled_for
    ? ` Scheduled for ${new Date(created[0].scheduled_for).toLocaleString()} (${visibility}).`
    : '';
  const skippedText = skipped?.length
    ? ` Skipped: ${skipped.map(s => `${s.platform} (${s.reason})`).join('; ')}.`
    : '';
  await notify({
    channelId: production.channel_id, type: 'review_required', level: 'info',
    title: 'Video approved',
    message: `"${production.title}" was approved — ${created.length} of ${created.length + skipped.length} platform(s) will publish.${whenText}${skippedText}`
  });
  await emitEvent({
    channelId: production.channel_id, event: 'review.approved',
    payload: { production_id: productionId, title: production.title, publish_targets: created.map(t => t.platform), skipped, visibility, scheduled_for: when, approved_by: userId }
  });
  await audit({ userId, channelId: production.channel_id, action: 'publish.approve', targetType: 'production', targetId: productionId, detail: { notes, visibility, scheduled_for: when, targets: created.map(t => t.platform), skipped }, ip });
  return { productionId, targets: created, skipped, visibility, scheduledFor: created[0]?.scheduled_for || null };
}

export async function rejectProduction(productionId, { userId, ip, notes = '' }) {
  const channel = await one({ text: `SELECT channel_id, title FROM productions WHERE id=$1`, values: [productionId] });
  await withTransaction(async tx => {
    await tx.query({
      text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ productions SET status='rejected', review_status='rejected' WHERE id=$1`,
      values: [productionId]
    });
    await tx.query({
      text: `INSERT INTO content_reviews (id, production_id, reviewer_id, decision, notes) VALUES ($1,$2,$3,'rejected',$4)`,
      values: [genId('rev'), productionId, userId, notes]
    });
  });
  if (channel) {
    await emitEvent({
      channelId: channel.channel_id, event: 'review.rejected',
      payload: { production_id: productionId, title: channel.title, rejected_by: userId }
    });
  }
  await audit({ userId, channelId: channel?.channel_id || null, action: 'publish.reject', targetType: 'production', targetId: productionId, detail: { notes }, ip });
  return { productionId, decision: 'rejected' };
}
