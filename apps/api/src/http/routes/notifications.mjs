import { Router } from 'express';
import { h } from '../middleware.mjs';
import { listNotifications, markRead, markAllRead } from '../../domain/notifications/service.mjs';

// Simple SSE hub: in-process broadcast with per-client channels
export class SseHub {
  constructor() { this.clients = new Set(); }
  add(res, channelId, userId = null, channelIds = null) {
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
      'x-accel-buffering': 'no'
    });
    res.write(`event: hello\ndata: {"ok":true}\n\n`);
    const client = { res, channelId, userId, channelIds };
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
      // A notification aimed at one user must not reach another user's tab.
      // The web app renders the event's title/message straight into an
      // alert banner, so this is a data leak the moment a user-targeted
      // notification exists (the list endpoint filters by user_id; the
      // stream has to as well).
      if (payload?.user_id && c.userId !== payload.user_id) continue;
      // a channel-bound token's stream sees only its own channels — and
      // not the instance-wide (channel-less) rows at all
      if (Array.isArray(c.channelIds) && c.channelIds.length) {
        if (!payload?.channel_id || !c.channelIds.includes(payload.channel_id)) continue;
      }
      try { c.res.write(`event: notification\ndata: ${JSON.stringify(payload)}\n\n`); } catch { this.clients.delete(c); }
    }
  }
}

export function notificationsRouter(hub) {
  const router = Router();
  const boundChannels = req =>
    (req.auth?.via === 'api_token' && Array.isArray(req.auth.channelIds) && req.auth.channelIds.length)
      ? req.auth.channelIds
      : null;
  const canDismissBroadcast = req => ['admin', 'owner'].includes(req.user?.role);

  router.get('/', h(async (req, res) => {
    const rows = await listNotifications({
      userId: req.user?.id,
      channelIds: boundChannels(req),
      unreadOnly: req.query.unread === '1'
    });
    res.json({ notifications: rows, unread: rows.filter(r => r.status === 'unread').length });
  }));

  router.post('/:id/read', h(async (req, res) => {
    await markRead(req.params.id, req.user.id, { canDismissBroadcast: canDismissBroadcast(req) });
    res.json({ ok: true });
  }));

  // QA round 2: clear the whole inbox in one click (only unread items are
  // touched; a broadcast is dismissed by admin/owner only)
  router.post('/read-all', h(async (req, res) => {
    await markAllRead(req.user?.id, { canDismissBroadcast: canDismissBroadcast(req) });
    res.json({ ok: true });
  }));

  router.get('/stream', (req, res) => {
    // the client id travels with the socket so a user-targeted event can be
    // filtered server-side. A channel-bound token's stream is pinned to its
    // own channels — the header cannot widen it, and omitting it used to
    // deliver every channel's events.
    const bound = boundChannels(req);
    hub.add(res, bound ? null : (req.headers['x-channel-id'] || null), req.user?.id || null, bound);
  });

  return router;
}
