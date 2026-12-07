import { query, one, many } from '../../db/pool.mjs';
import { id as genId } from '../../db/ids.mjs';

// Notifications service (plan §13.3): DB-backed + SSE fan-out.
// The SSE hub is attached in http/routes/notifications.mjs.

let sseHub = null;
export function setSseHub(hub) { sseHub = hub; }

export async function notify({ channelId = null, userId = null, type, level = 'info', title, message = '', data = {} }) {
  const nid = genId('ntf');
  await query({
    text: `INSERT INTO notifications (id, channel_id, user_id, type, level, title, message, data)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    values: [nid, channelId, userId, type, level, title, message, JSON.stringify(data)]
  });
  if (sseHub) sseHub.broadcast({ id: nid, channel_id: channelId, type, level, title, message }, channelId);
  return nid;
}

export async function listNotifications({ userId, unreadOnly = false, limit = 50 }) {
  return many({
    text: `SELECT * FROM notifications
           WHERE (user_id IS NULL OR user_id = $1)
           ${unreadOnly ? "AND status = 'unread'" : ''}
           ORDER BY created_at DESC LIMIT $2`,
    values: [userId, limit]
  });
}

export async function markRead(notificationId) {
  await query({ text: `UPDATE notifications SET status='read' WHERE id=$1`, values: [notificationId] });
}
