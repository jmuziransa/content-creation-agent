import { one, many, query, withTransaction } from '../../db/pool.mjs';
import { id as genId } from '../../db/ids.mjs';
import { getPublishAdapter, publishIdempotencyKey } from './adapters.mjs';
import { notify } from '../notifications/service.mjs';
import { audit } from '../audit/service.mjs';
import { emitEvent } from '../webhooks/service.mjs';
import { PLATFORM_RULES, validPublishWindows } from '../channels/service.mjs';

// Publishing planner (plan §8.3 + §9.3-9.4): platform routing from
// channel_format_targets, one publish_target per (production, platform),
// idempotency, schedule slots in the channel timezone.

export async function createPublishTargets(production, { userId, ip, visibility = 'public', scheduledFor = null } = {}) {
  const targets = await many({
    text: `SELECT * FROM channel_format_targets WHERE channel_id=$1 AND format=$2 AND enabled=TRUE`,
    values: [production.channel_id, production.format]
  });
  const channel = await one({ text: `SELECT dry_run, timezone FROM channels WHERE id=$1`, values: [production.channel_id] });
  const dryRunChannel = Boolean(channel?.dry_run);

  // Default slot: the next window from the channel's publish windows (the
  // calendar then shows every approved production). A reviewer-chosen
  // datetime overrides it. The window is resolved in the channel's
  // timezone — it was previously treated as UTC no matter what the
  // channel said.
  let defaultSlot = null;
  if (!scheduledFor) {
    const fmt = await one({
      text: `SELECT publish_windows FROM channel_formats WHERE channel_id=$1 AND format=$2`,
      values: [production.channel_id, production.format]
    });
    if (fmt?.publish_windows?.length) {
      defaultSlot = nextSlot({ windows: fmt.publish_windows, timezone: channel?.timezone || 'UTC' });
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

// Timezone offset (minutes east of UTC) for an IANA zone at the given
// instant, via Intl — no external tz database or dependency. Returns 0 for
// unknown zones (the old `_timezone` parameter was never read at all, so
// "18:00" was always 18:00 UTC regardless of the channel's setting).
function tzOffsetMinutes(timeZone, at) {
  try {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone, hour12: false,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit'
    });
    const parts = dtf.formatToParts(at).reduce((acc, p) => {
      if (p.type !== 'literal') acc[p.type] = p.value;
      return acc;
    }, {});
    const asUTC = Date.UTC(
      Number(parts.year), Number(parts.month) - 1, Number(parts.day),
      Number(parts.hour) % 24, Number(parts.minute), Number(parts.second)
    );
    return Math.round((asUTC - at.getTime()) / 60_000);
  } catch {
    return 0; // unknown zone — fall back to UTC like the old behaviour
  }
}

// The local calendar date (y, m, d) an instant falls on in a zone.
function localYmd(timeZone, at) {
  try {
    const dtf = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
    });
    const [y, mo, da] = dtf.format(at).split('-').map(Number);
    return { y, m: mo, d: da };
  } catch {
    const d = new Date(at);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
  }
}

// Compute the next publish slot in the CHANNEL's timezone: a window of
// "18:00" for a Europe/Berlin channel fires at 18:00 Berlin wall-clock
// (17:00 UTC in winter), not 18:00 UTC. Windows land on the next 8 local
// days; the offset is evaluated per day so DST transitions are handled.
export function nextSlot({ windows, timezone = 'UTC', from = new Date() }) {
  if (!windows?.length) return new Date(from.getTime() + 3600_000);
  const zone = String(timezone || 'UTC');
  const now = new Date(from);
  const candidates = [];
  // only usable windows: "99:00" used to roll setUTCHours forward four
  // days, so one bad value moved the publish slot out of the week
  const usable = validPublishWindows(windows);
  for (let day = 0; day < 8; day++) {
    const dayStart = new Date(now.getTime() + day * 86400_000);
    const offset = tzOffsetMinutes(zone, dayStart);
    const { y, m, d: dayOfMonth } = localYmd(zone, dayStart);
    for (const w of usable) {
      const [h, mi] = String(w).split(':').map(Number);
      // wall-clock "h:mi" on that local date, converted to a UTC instant:
      // local = UTC + offset, so UTC = wall − offset
      const slot = new Date(Date.UTC(y, m - 1, dayOfMonth, h || 0, mi || 0, 0, 0) - offset * 60_000);
      if (slot > now) candidates.push(slot);
    }
  }
  candidates.sort((a, b) => a - b);
  return candidates[0] || new Date(from.getTime() + 3600_000);
}

// ── Publish target execution (state machine, plan §9.3) ────────────────
// Claim a publish target for execution. Exactly one caller can win: the
// UPDATE is conditional on the target still being claimable, so the
// database decides the winner, not the application. Returns the claimed
// row, or null when somebody else already holds the target.
export async function claimPublishTarget(targetId) {
  // ONE statement, on purpose. A read-then-write claim is a check-then-act
  // race: the row status is read, something else claims the target, and the
  // write lands anyway — two executors, one upload. The conditional UPDATE
  // evaluates its WHERE clause against the row as it is when the write
  // happens, so the database itself decides the winner.
  return one({
    text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ publish_targets
            SET status='uploading', attempt=attempt+1
            WHERE id=$1 AND status IN ('queued','scheduled')
            RETURNING *`,
    values: [targetId]
  });
}

export async function executePublishTarget(targetId, { dryRun = false } = {}) {
  // Claim the target atomically, and claim it *first*. The platform call
  // happens outside the database, so the row status is the only thing
  // standing between two callers and a duplicate upload: a job lease that
  // expired while the first publish was still in flight, or a second API
  // process, both used to read status='queued' and both published the same
  // video. The conditional UPDATE hands the target to exactly one caller —
  // the loser gets no row back and returns without touching the platform.
  const target = await claimPublishTarget(targetId);
  if (!target) return;

  const production = await one({ text: `SELECT /* unscoped: id-addressed from a channel-scoped read */ * FROM productions WHERE id=$1`, values: [target.production_id] });
  if (!production) {
    await failTarget(target, 'production row disappeared');
    return;
  }

  // Fail-closed: simulated content never publishes (plan §9.3)
  if (production.simulated) {
    await failTarget(target, 'production is simulated and failed QA — publishing is blocked');
    await notify({ channelId: target.channel_id, type: 'publish_failed', level: 'error', title: 'Publish blocked', message: `"${production.title}" is simulated; it can never be published.`, data: { production_id: production.id, publish_target_id: targetId, platform: target.platform } });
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

  // (the target was already claimed atomically above — status='uploading',
  // attempt incremented — so it is never executed twice)

  try {
    const importFs = await import('node:fs');
    const path = await import('node:path');
    const { config } = await import('../../config.mjs');
    const videoAbs = path.resolve(config.dataDir, production.video_path);
    // The file that goes to the platform must live inside DATA_DIR. A
    // stored path that escapes it would turn the publish adapter into a
    // way to upload an arbitrary file from the host (the same containment
    // rule media/storage.mjs enforces on the read path).
    const rel = path.relative(config.dataDir, videoAbs);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error('the rendered video path is outside DATA_DIR — refusing to publish it');
    }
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
      await notify({ channelId: target.channel_id, type: 'publish_succeeded', level: 'info', title: 'Dry-run publish completed', message: `"${production.title}" passed the publish gate in dry-run mode (no platform call).`, data: { production_id: production.id, publish_target_id: targetId, platform: target.platform, dry_run: true } });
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
    await notify({ channelId: target.channel_id, type: 'publish_succeeded', level: 'success', title: 'Published', message: `"${production.title}" is live on ${adapter.label}: ${result.externalUrl}`, data: { production_id: production.id, publish_target_id: targetId, platform: target.platform, external_url: result.externalUrl } });
    await emitEvent({ channelId: target.channel_id, event: 'publish.succeeded', payload: { publish_target_id: targetId, platform: target.platform, production_id: production.id, title: production.title, external_url: result.externalUrl, external_video_id: result.externalVideoId } });
  } catch (err) {
    // the claim already counted this attempt, so `target.attempt` is the
    // attempt number that just failed (1 on the first try)
    const attempt = target.attempt;
    if (attempt >= 3) {
      await query({
        text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ publish_targets SET status='dead', error_message=$1 WHERE id=$2`,
        values: [String(err.message).slice(0, 400), targetId]
      });
      await notify({ channelId: target.channel_id, type: 'job_dead', level: 'error', title: 'Publish dead-lettered', message: `"${production.title}" → ${target.platform}: ${err.message}`, data: { production_id: production.id, publish_target_id: targetId, platform: target.platform } });
      await emitEvent({ channelId: target.channel_id, event: 'publish.dead', payload: { publish_target_id: targetId, platform: target.platform, production_id: production.id, title: production.title, error: String(err.message).slice(0, 300) } });
    } else {
      const backoffMs = Math.min(2 ** attempt * 30_000, 3_600_000);
      await query({
        text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ publish_targets SET status='scheduled', scheduled_for=now() + ($1::bigint * interval '1 millisecond'), error_message=$2 WHERE id=$3`,
        values: [backoffMs, String(err.message).slice(0, 400), targetId]
      });
      await notify({ channelId: target.channel_id, type: 'publish_failed', level: 'warn', title: 'Publish retry scheduled', message: `"${production.title}" → ${target.platform} failed (attempt ${attempt}): retry in ${Math.round(backoffMs / 60000)} min.`, data: { production_id: production.id, publish_target_id: targetId, platform: target.platform, attempt } });
      await emitEvent({ channelId: target.channel_id, event: 'publish.failed', payload: { publish_target_id: targetId, platform: target.platform, production_id: production.id, title: production.title, attempt, retry_in_ms: backoffMs, error: String(err.message).slice(0, 300) } });
    }
  }
}

async function failTarget(target, message) {
  // no attempt increment here: the atomic claim at the top of
  // executePublishTarget already counted it, and counting it twice
  // skipped a retry
  await query({
    text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ publish_targets SET status='failed', error_message=$1 WHERE id=$2`,
    values: [String(message).slice(0, 400), target.id]
  });
  await notify({ channelId: target.channel_id, type: 'publish_failed', level: 'warn', title: 'Publish failed', message: `${target.platform}: ${message}`, data: { production_id: target.production_id, publish_target_id: target.id, platform: target.platform } });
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

  // Fact-review gate: the reviewer's click is the verification event, so it
  // is recorded as one. Claims used to sit at verified:false forever — the
  // evidence desk showed every claim unconfirmed even after a human had
  // read and approved the video.
  const channel = await one({ text: `SELECT /* unscoped: id-addressed from a channel-scoped read */ gates FROM channels WHERE id=$1`, values: [production.channel_id] });
  const provenance = { ...(production.provenance || {}) };
  const factReview = Boolean(channel?.gates?.factReview);
  if (factReview && Array.isArray(provenance.claims) && provenance.claims.length) {
    provenance.claims = provenance.claims.map(c => ({ ...c, verified: true, verified_at: new Date().toISOString(), verified_by: userId || null }));
  }

  await withTransaction(async tx => {
    await tx.query({
      text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ productions
             SET status='approved', review_status='approved', approved_at=now(), approved_by=$2, provenance=$3 WHERE id=$1`,
      values: [productionId, userId, JSON.stringify(provenance)]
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
    message: `"${production.title}" was approved — ${created.length} of ${created.length + skipped.length} platform(s) will publish.${whenText}${skippedText}`,
    // audit IN-06: without the production id the inbox could only link to the
    // channel dashboard; the notification is *about* one production
    data: { production_id: productionId, publish_targets: created.map(t => t.platform) }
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
