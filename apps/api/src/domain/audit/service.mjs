import { query } from '../../db/pool.mjs';
import { id as genId } from '../../db/ids.mjs';

// Audit log (plan §11.2 + §20.3): every sensitive action lands here.
export async function audit({ userId = null, channelId = null, action, targetType = null, targetId = null, detail = {}, ip = null }) {
  try {
    await query({
      text: `INSERT INTO audit_log (id, user_id, channel_id, action, target_type, target_id, detail, ip)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      values: [genId('aud'), userId, channelId, action, targetType, targetId, JSON.stringify(detail), ip]
    });
  } catch { /* audit must never break the request */ }
}

export async function listAudit({ limit = 100, channelId = null } = {}) {
  return (await query({
    text: `SELECT a.*, u.email AS user_email FROM audit_log a
           LEFT JOIN users u ON u.id = a.user_id
           WHERE ($1::text IS NULL OR a.channel_id = $1)
           ORDER BY a.created_at DESC LIMIT $2`,
    values: [channelId, limit]
  })).rows;
}
