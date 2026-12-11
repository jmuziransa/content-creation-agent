import { Router } from 'express';
import { h } from '../middleware.mjs';
import { listNotifications, markRead, markAllRead, setSseHub } from '../../domain/notifications/service.mjs';

// Simple SSE hub: in-process broadcast with per-client channels
export class SseHub {
  constructor() { this.clients = new Set(); }
  add(res, channelId) {
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
      'x-accel-buffering': 'no'
    });
    res.write(`event: hello\ndata: {"ok":true}\n\n`);
    const client = { res, channelId };
    this.clients.add(client);
    const ping = setInterval(() => {
      // this class has no remove() method — the old catch block called a
      // nonexistent function from inside the interval and, with no
      // uncaughtException handler, took the whole API down with it
      try { res.write(`: ping\n\n`); } catch { clearInterval(ping); this.clients.delete(client); }
    }, 25_000);
    res.on('close', () => { clearInterval(ping); this.clients.delete(client); });
  }
  broadcast(payload, channelId = null) {
    for (const c of this.clients) {
      if (channelId && c.channelId && c.channelId !== channelId) continue;
      try { c.res.write(`event: notification\ndata: ${JSON.stringify(payload)}\n\n`); } catch { this.clients.delete(c); }
    }
  }
}

export function notificationsRouter(hub) {
  setSseHub(hub);
  const router = Router();

  router.get('/', h(async (req, res) => {
    const rows = await listNotifications({ userId: req.user?.id, unreadOnly: req.query.unread === '1' });
    res.json({ notifications: rows, unread: rows.filter(r => r.status === 'unread').length });
  }));

  router.post('/:id/read', h(async (req, res) => {
    await markRead(req.params.id, req.user.id);
    res.json({ ok: true });
  }));

  // QA round 2: clear the whole inbox in one click (only unread items are touched)
  router.post('/read-all', h(async (req, res) => {
    await markAllRead(req.user?.id);
    res.json({ ok: true });
  }));

  router.get('/stream', (req, res) => {
    hub.add(res, req.headers['x-channel-id'] || null);
  });

  return router;
}
