import { Router } from 'express';
import { requireRole, h } from '../middleware.mjs';
import {
  WEBHOOK_EVENTS, listWebhooks, createWebhook, updateWebhook, deleteWebhook,
  listDeliveries, emitEvent
} from '../../domain/webhooks/service.mjs';

// Webhook management routes (plan §20.10). Registration is admin-only so
// an editor cannot quietly exfiltrate event data to an external URL.

export function webhooksRouter() {
  const router = Router();

  // Reads are admin-gated like their siblings: the file's own rule is that
  // registration is admin-only "so an editor cannot quietly exfiltrate
  // event data" — but the GETs were open to any viewer and listed every
  // webhook URL (and full delivery payloads) unscoped. Nothing in the web
  // app calls these; they are CLI/admin surfaces.
  router.get('/', requireRole('admin'), h(async (req, res) => {
    res.json({
      events: WEBHOOK_EVENTS,
      webhooks: await listWebhooks({ channelId: req.query.channelId || null })
    });
  }));

  router.post('/', requireRole('admin'), h(async (req, res) => {
    const { channelId, url, events, description, secret } = req.body || {};
    const id = await createWebhook({ channelId, url, events, description, secret }, { userId: req.user.id, ip: req.ip });
    res.status(201).json({ id });
  }));

  router.patch('/:id', requireRole('admin'), h(async (req, res) => {
    res.json(await updateWebhook(req.params.id, req.body || {}, { userId: req.user.id, ip: req.ip }));
  }));

  router.delete('/:id', requireRole('admin'), h(async (req, res) => {
    res.json(await deleteWebhook(req.params.id, { userId: req.user.id, ip: req.ip }));
  }));

  router.get('/:id/deliveries', requireRole('admin'), h(async (req, res) => {
    const hook = (await listWebhooks()).find(w => w.id === req.params.id);
    if (!hook) return res.status(404).json({ error: 'webhook not found' });
    const limit = Math.min(200, Math.max(1, Math.floor(Number(req.query.limit) || 50)));
    res.json({ deliveries: await listDeliveries(req.params.id, { limit }) });
  }));

  // Test ping: queues a real delivery with a sample payload so the receiver
  // can verify signature handling before enabling real events.
  router.post('/:id/test', requireRole('admin'), h(async (req, res) => {
    const hooks = await listWebhooks();
    const hook = hooks.find(w => w.id === req.params.id);
    if (!hook) return res.status(404).json({ error: 'webhook not found' });
    const queued = await emitEvent({ channelId: hook.channel_id, event: 'ping', payload: { message: 'content-creation-agent webhook test' } });
    res.json({ ok: true, queued });
  }));

  return router;
}
