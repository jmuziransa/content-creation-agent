import { createHmac } from 'node:crypto';
import { one, many, query } from '../../db/pool.mjs';
import { encrypt, decrypt } from '../../security/crypto.mjs';
import { assertPublicHttpUrl, safeFetch } from '../../security/net.mjs';
import { config } from '../../config.mjs';
import { id as genId } from '../../db/ids.mjs';
import { audit } from '../audit/service.mjs';

// Webhooks (plan §20.10): external tools react to studio events.
// Events are published via emitEvent(); deliveries carry an HMAC-SHA256
// signature so receivers can verify authenticity. Delivery runs on the
// shared workers loop with exponential backoff and a dead-letter state.

export const WEBHOOK_EVENTS = [
  'publish.succeeded',
  'publish.failed',
  'publish.dead',
  'review.required',
  'review.approved',
  'review.rejected',
  'job.dead',
  'ping'
];

export function signPayload(secret, body, timestamp) {
  return createHmac('sha256', String(secret)).update(`${timestamp}.${body}`).digest('hex');
}

// ── CRUD ─────────────────────────────────────────────────────────────────
export async function listWebhooks({ channelId = null } = {}) {
  // never return secret material, not even the ciphertext (audit BE-05)
  const text = channelId
    ? `SELECT id, channel_id, url, events, description, active, created_at, updated_at FROM webhooks WHERE channel_id=$1 ORDER BY created_at DESC`
    : `SELECT id, channel_id, url, events, description, active, created_at, updated_at FROM webhooks ORDER BY created_at DESC`;
  return many({ text, values: channelId ? [channelId] : [] });
}

export async function createWebhook({ channelId, url, events, description = '', secret }, { userId, ip } = {}) {
  if (!/^https?:\/\/.+/.test(String(url || ''))) { const e = new Error('url must be a http(s) URL'); e.status = 400; throw e; }
  // The receiver is fetched by this server, so a URL that points at the
  // server's own network (loopback, the private ranges, the cloud metadata
  // address) turns the delivery worker into an SSRF probe. A literal
  // address is refused here; a hostname is judged again at delivery time,
  // when it is resolved.
  await assertPublicHttpUrl(url, {
    allowPrivate: config.allowPrivateWebhookTargets,
    resolve: false,
    message: 'the webhook URL must be a public address (set ALLOW_PRIVATE_WEBHOOK_TARGETS=1 to allow an internal receiver)'
  });
  const evts = Array.isArray(events) ? events.filter(e => WEBHOOK_EVENTS.includes(e)) : [];
  if (!evts.length) { const e = new Error(`events must be a non-empty subset of: ${WEBHOOK_EVENTS.join(', ')}`); e.status = 400; throw e; }
  if (!secret || String(secret).length < 16) { const e = new Error('secret must be at least 16 characters'); e.status = 400; throw e; }
  const id = genId('wh');
  await query({
    text: `INSERT INTO webhooks (id, channel_id, url, secret_encrypted, events, description) VALUES ($1,$2,$3,$4,$5,$6)`,
    values: [id, channelId || null, url, encrypt(String(secret)), evts, description]
  });
  await audit({ userId, channelId, action: 'webhook.create', targetType: 'webhook', targetId: id, detail: { url, events: evts }, ip });
  return id;
}

export async function updateWebhook(id, { url, events, active, description, channelId }, { userId, ip } = {}) {
  const existing = await one({ text: `SELECT /* unscoped: id-addressed from a channel-scoped read */ * FROM webhooks WHERE id=$1`, values: [id] });
  if (!existing) { const e = new Error('webhook not found'); e.status = 404; throw e; }
  const evts = Array.isArray(events)
    ? events.filter(e => WEBHOOK_EVENTS.includes(e))
    : undefined;
  if (events !== undefined && (!evts || !evts.length)) { const e = new Error(`events must be a non-empty subset of: ${WEBHOOK_EVENTS.join(', ')}`); e.status = 400; throw e; }
  // a new URL is checked the same way a new webhook is (the old URL may
  // have been public; the new one must be too)
  if (url) {
    await assertPublicHttpUrl(url, {
      allowPrivate: config.allowPrivateWebhookTargets,
      resolve: false,
      message: 'the webhook URL must be a public address (set ALLOW_PRIVATE_WEBHOOK_TARGETS=1 to allow an internal receiver)'
    });
  }
  await query({
    text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ webhooks SET
             url=COALESCE($2, url), events=COALESCE($3, events), active=COALESCE($4, active),
             description=COALESCE($5, description), updated_at=now()
           WHERE id=$1`,
    values: [id, url || null, evts || null, typeof active === 'boolean' ? active : null, description ?? null]
  });
  await audit({ userId, channelId: channelId ?? existing.channel_id, action: 'webhook.update', targetType: 'webhook', targetId: id, detail: { url, events: evts, active }, ip });
  return { ok: true };
}

export async function deleteWebhook(id, { userId, ip } = {}) {
  await query({ text: `DELETE /* unscoped: id-addressed from a channel-scoped read */ FROM webhooks WHERE id=$1`, values: [id] });
  await audit({ userId, action: 'webhook.delete', targetType: 'webhook', targetId: id, detail: {}, ip });
  return { ok: true };
}

export async function listDeliveries(webhookId, { limit = 50 } = {}) {
  return many({
    text: `SELECT id, event, status, attempts, last_error, response_status, delivered_at, created_at
           FROM webhook_deliveries WHERE webhook_id=$1 ORDER BY created_at DESC LIMIT $2`,
    values: [webhookId, Math.min(200, limit)]
  });
}

// ── Event emission ───────────────────────────────────────────────────────
export async function emitEvent({ channelId, event, payload = {} }) {
  if (!WEBHOOK_EVENTS.includes(event)) return 0;
  const hooks = await many({
    text: `SELECT * FROM webhooks WHERE active=TRUE AND ($1::text IS NULL OR channel_id IS NULL OR channel_id=$1) AND $2 = ANY(events)`,
    values: [channelId || null, event]
  });
  for (const hook of hooks) {
    await query({
      text: `INSERT INTO webhook_deliveries (id, webhook_id, event, payload) VALUES ($1,$2,$3,$4)`,
      values: [genId('whd'), hook.id, event, JSON.stringify({ event, channel_id: channelId || null, ts: new Date().toISOString(), data: payload })]
    });
  }
  return hooks.length;
}

// ── Delivery worker (called from the workers loop) ───────────────────────
export async function webhookTick({ fetchImpl = globalThis.fetch, _now = Date.now } = {}) {
  // Crash recovery: a delivery claimed into 'delivering' used to be
  // orphaned forever — the claim only picks 'queued' and nothing ever
  // reset a row left mid-delivery by a dead process (the jobs table has
  // reclaimExpiredLeases for exactly this). Requeue anything whose lease
  // (claimed_at) is stale past 5 minutes.
  await query({
    text: `UPDATE webhook_deliveries
           SET status = CASE WHEN attempts >= max_attempts THEN 'dead' ELSE 'queued' END,
               last_error = CASE WHEN attempts >= max_attempts THEN 'worker died mid-delivery' ELSE last_error END
           WHERE status='delivering' AND claimed_at < now() - interval '5 minutes'`
  }).catch(() => {});
  const claimed = await many({
    text: `UPDATE webhook_deliveries SET status='delivering', attempts=attempts+1, claimed_at=now()
           WHERE id IN (
             SELECT id FROM webhook_deliveries
             WHERE status='queued' AND next_attempt_at <= now()
             ORDER BY next_attempt_at ASC
             FOR UPDATE SKIP LOCKED
             LIMIT 10
           )
           RETURNING *`
  });
  let delivered = 0, failed = 0, dead = 0;
  for (const d of claimed) {
    const hook = await one({ text: `SELECT /* unscoped: id-addressed from a channel-scoped read */ * FROM webhooks WHERE id=$1`, values: [d.webhook_id] });
    if (!hook || !hook.active) {
      await query({ text: `DELETE FROM webhook_deliveries WHERE id=$1`, values: [d.id] });
      continue;
    }
    const body = JSON.stringify(d.payload);
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = signPayload(decrypt(hook.secret_encrypted) || '', body, timestamp);
    let ok = false, status = null, errText = '';
    try {
      // safeFetch re-checks the host and follows redirects by hand: a
      // public receiver cannot bounce the delivery to an internal address
      const res = await safeFetch(fetchImpl, hook.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'user-agent': 'content-creation-agent-webhooks/1',
          'x-cca-event': d.event,
          'x-cca-delivery': d.id,
          'x-cca-timestamp': String(timestamp),
          'x-cca-signature': `sha256=${signature}`
        },
        body,
        signal: AbortSignal.timeout(10_000)
      }, { allowPrivate: config.allowPrivateWebhookTargets });
      status = res.status;
      ok = res.ok;
      if (!ok) errText = `HTTP ${res.status}`;
    } catch (err) {
      errText = String(err.message || err).slice(0, 300);
    }
    if (ok) {
      delivered++;
      await query({
        text: `UPDATE webhook_deliveries SET status='delivered', delivered_at=now(), response_status=$2, last_error='' WHERE id=$1`,
        values: [d.id, status]
      });
    } else if (d.attempts >= d.max_attempts) {
      dead++;
      await query({
        text: `UPDATE webhook_deliveries SET status='dead', response_status=$2, last_error=$3 WHERE id=$1`,
        values: [d.id, status, errText]
      });
    } else {
      failed++;
      const backoffMs = Math.min(2 ** d.attempts * 60_000, 3_600_000);
      await query({
        text: `UPDATE webhook_deliveries SET status='queued', response_status=$2, last_error=$3, next_attempt_at=now() + ($4::bigint * interval '1 millisecond') WHERE id=$1`,
        values: [d.id, status, errText, backoffMs]
      });
    }
  }
  return { claimed: claimed.length, delivered, failed, dead };
}
