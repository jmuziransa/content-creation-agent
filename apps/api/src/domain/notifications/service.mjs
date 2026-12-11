import { query, many } from '../../db/pool.mjs';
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
    text: `SELECT n.*, c.name AS channel_name
           FROM notifications n
           LEFT JOIN channels c ON c.id = n.channel_id
           WHERE (n.user_id IS NULL OR n.user_id = $1)
           ${unreadOnly ? "AND n.status = 'unread'" : ''}
           ORDER BY n.created_at DESC LIMIT $2`,
    values: [userId, limit]
  });
}

export async function markRead(notificationId, userId) {
  // scoped (audit BE-17): an unscoped UPDATE let any authenticated user
  // mark someone else's notification as read — ids are guessable
  await query({
    text: `UPDATE notifications SET status='read' WHERE id=$1 AND (user_id IS NULL OR user_id=$2)`,
    values: [notificationId, userId]
  });
}

// QA round 2: one click instead of N when a batch of notifications lands.
export async function markAllRead(userId) {
  await query({
    text: `UPDATE notifications SET status='read' WHERE status='unread' AND (user_id IS NULL OR user_id=$1)`,
    values: [userId]
  });
}
