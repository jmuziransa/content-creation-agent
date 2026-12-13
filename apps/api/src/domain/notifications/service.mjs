import { query, many, pool } from '../../db/pool.mjs';
import pg from 'pg';
import { id as genId } from '../../db/ids.mjs';

// Notifications service (plan §13.3): DB-backed + SSE fan-out.
// The SSE hub is attached in http/routes/notifications.mjs; the fan-out
// itself is wired in app.mjs via startNotificationListener().

// Audit BE-17: the hub used to be a module-level singleton inside one Node
// process, so a notification raised on instance A never reached a client
// connected to instance B. The row is written first, then Postgres is asked
// to announce it on the `notifications` channel; every process LISTENs and
// fans the event out to its own sockets. One process, many instances, one
// behaviour.
const NOTIFY_CHANNEL = 'notifications';

export async function notify({ channelId = null, userId = null, type, level = 'info', title, message = '', data = {} }) {
  const nid = genId('ntf');
  const payload = { id: nid, channel_id: channelId, user_id: userId, type, level, title, message, data };
  await query({
    text: `INSERT INTO notifications (id, channel_id, user_id, type, level, title, message, data)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    values: [nid, channelId, userId, type, level, title, message, JSON.stringify(data)]
  });
  // pg_notify is transactional: if the insert rolls back, so does the
  // announcement, and nobody sees a notification for a row that is not there.
  //
  // A NOTIFY payload is capped at 8000 bytes by Postgres. An error message
  // that carries a command line, or a long production title, used to push
  // the announcement over the limit: pg_notify then failed, the error was
  // logged, and the row was written — so the notification existed in the
  // database and never reached any open tab. The row keeps the full text;
  // only the wire announcement is trimmed, and the client refetches the
  // row when it sees the event.
  let wire = JSON.stringify(payload);
  if (Buffer.byteLength(wire, 'utf8') > 7000) {
    wire = JSON.stringify({
      id: nid, channel_id: channelId, user_id: userId, type, level,
      title: String(title || '').slice(0, 200), message: '',
      data: { truncated: true }
    });
  }
  await query({ text: `SELECT pg_notify($1, $2)`, values: [NOTIFY_CHANNEL, wire] })
    .catch(err => console.error('[notifications] pg_notify failed:', err.message));
  return nid;
}

// Subscribe this process to the database channel and forward every event to
// the local SSE sockets. Idempotent: calling it twice would double every
// notification in the tab.
//
// The LISTEN connection is a dedicated client, not a pooled one: a pooled
// client stays checked out for the life of the process, and `pool.end()`
// waits for checked-out clients — the test suite would hang on teardown.
// The socket is unref'd so the listener never keeps the process alive.
//
// A dropped LISTEN connection used to be permanent: the 'error' handler
// logged and nothing reconnected, so after a database restart (or a brief
// network blip) this process stopped receiving notifications for the rest
// of its life while every tab still believed it was "live". The listener
// now reconnects on its own.
let listenClient = null;
let reconnectTimer = null;
let stopped = false;
let reconnectDelayMs = 5000;

function scheduleReconnect(hub) {
  if (stopped || reconnectTimer) return;
  const delay = reconnectDelayMs;
  // back off: a database that does not support LISTEN at all must not fill
  // the log with one error every five seconds for the life of the process
  reconnectDelayMs = Math.min(reconnectDelayMs * 3, 300_000);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (stopped) return;
    connectListener(hub).catch(() => {});
  }, delay);
  reconnectTimer.unref?.();
}

async function connectListener(hub) {
  let client = null;
  try {
    client = new pg.Client({ connectionString: pool.options.connectionString });
    listenClient = client;
    client.on('notification', (msg) => {
      if (msg.channel !== NOTIFY_CHANNEL || !msg.payload) return;
      try {
        const payload = JSON.parse(msg.payload);
        hub.broadcast(payload, payload.channel_id || null);
      } catch (err) {
        console.error('[notifications] bad LISTEN payload:', err.message);
      }
    });
    client.on('error', (err) => {
      console.error('[notifications] LISTEN client error:', err.message);
      if (listenClient === client) listenClient = null;
      client.end().catch(() => {});
      scheduleReconnect(hub);
    });
    client.on('end', () => {
      if (listenClient === client) listenClient = null;
      scheduleReconnect(hub);
    });
    await client.connect();
    try { client.connection.stream.unref(); } catch { /* older pg: not fatal */ }
    await client.query(`LISTEN ${NOTIFY_CHANNEL}`);
    reconnectDelayMs = 5000; // a successful connection resets the backoff
    return client;
  } catch (err) {
    // A dev database that does not support LISTEN must not take the API
    // down — the poller still works, the stream just stays quiet.
    console.error('[notifications] LISTEN unavailable:', err.message);
    if (listenClient === client) listenClient = null;
    client?.end().catch(() => {});
    scheduleReconnect(hub);
    return null;
  }
}

export async function startNotificationListener(hub) {
  stopped = false;
  if (listenClient) return listenClient;
  return connectListener(hub);
}

export async function stopNotificationListener() {
  stopped = true;
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
  const client = listenClient;
  listenClient = null;
  if (!client) return;
  await client.end().catch(() => {});
}

export async function listNotifications({ userId, channelIds = null, unreadOnly = false, limit = 50 }) {
  // a channel-bound token reads only its channels' rows (the feed returns
  // every channel's operational traffic otherwise — publish events,
  // production titles, provider failure text)
  const bound = Array.isArray(channelIds) && channelIds.length
    ? 'AND (n.user_id = $1 OR (n.user_id IS NULL AND n.channel_id = ANY($3)))'
    : 'AND (n.user_id IS NULL OR n.user_id = $1)';
  return many({
    text: `SELECT n.*, c.name AS channel_name
           FROM notifications n
           LEFT JOIN channels c ON c.id = n.channel_id
           WHERE TRUE ${bound}
           ${unreadOnly ? "AND n.status = 'unread'" : ''}
           ORDER BY n.created_at DESC LIMIT $2`,
    values: bound.includes('ANY') ? [userId, limit, channelIds] : [userId, limit]
  });
}

export async function markRead(notificationId, userId, { canDismissBroadcast = false } = {}) {
  // scoped (audit BE-17): an unscoped UPDATE let any authenticated user
  // mark someone else's notification as read — ids are guessable.
  //
  // Broadcast rows (user_id IS NULL) are one shared row rendered in every
  // user's badge: letting a viewer dismiss one cleared the operator's
  // unread signal instance-wide, so only admin/owner may dismiss a
  // broadcast now. The two variants are written out in full so the tenancy
  // guard sees each statement's own filter.
  if (canDismissBroadcast) {
    await query({
      text: `UPDATE notifications SET status='read' WHERE id=$1 AND (user_id IS NULL OR user_id=$2)`,
      values: [notificationId, userId]
    });
  } else {
    await query({
      text: `UPDATE notifications SET status='read' WHERE id=$1 AND user_id=$2`,
      values: [notificationId, userId]
    });
  }
}

// QA round 2: one click instead of N when a batch of notifications lands.
export async function markAllRead(userId, { canDismissBroadcast = false } = {}) {
  if (canDismissBroadcast) {
    await query({
      text: `UPDATE notifications SET status='read' WHERE status='unread' AND (user_id IS NULL OR user_id=$1)`,
      values: [userId]
    });
  } else {
    await query({
      text: `UPDATE notifications SET status='read' WHERE status='unread' AND user_id=$1`,
      values: [userId]
    });
  }
}
