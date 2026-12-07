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

  router.get('/', h(async (req, res) => {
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

  router.get('/:id/deliveries', h(async (req, res) => {
    res.json({ deliveries: await listDeliveries(req.params.id, { limit: Number(req.query.limit) || 50 }) });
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
