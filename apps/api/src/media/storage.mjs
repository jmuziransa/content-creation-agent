import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.mjs';
import { one } from '../db/pool.mjs';

// Asset hosting abstraction (plan §9.2): local storage now, signed
// expiring URLs (`/api/media/:token`), S3-compatible later. The HMAC key
// derives from the app encryption key material so tokens cannot be forged
// without it. Tokens carry an absolute expiry.

const KEY = crypto.createHash('sha256')
  .update(`media:${config.encryptionKey || 'content-creation-agent-dev-key'}`)
  .digest();

function sign(data) {
  return crypto.createHmac('sha256', KEY).update(data).digest('base64url');
}

export function mediaUrl(relPath, { ttlMinutes = config.mediaUrlTtlMinutes } = {}) {
  const exp = Date.now() + ttlMinutes * 60_000;
  const payload = `${exp}|${relPath}`;
  const token = `${Buffer.from(payload).toString('base64url')}.${sign(payload)}`;
  return `/api/media/${token}`;
}

export function verifyMediaToken(token) {
  const dot = token.lastIndexOf('.');
  if (dot === -1) return null;
  const payloadB64 = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  let payload;
  try { payload = Buffer.from(payloadB64, 'base64url').toString('utf8'); } catch { return null; }
  if (sign(payload) !== sig) return null;
  const [expStr, ...rest] = payload.split('|');
  const rel = rest.join('|');
  if (Number(expStr) < Date.now()) return null;
  return rel;
}

export function registerMediaRoute(app) {
  app.get('/api/media/:token', (req, res) => {
    const rel = verifyMediaToken(req.params.token);
    if (!rel) return res.status(404).json({ error: 'media link expired or invalid' });
    const abs = path.resolve(config.dataDir, rel);
    // Path traversal guard: media must live under DATA_DIR
    if (!abs.startsWith(path.resolve(config.dataDir))) {
      return res.status(403).json({ error: 'forbidden' });
    }
    if (!fs.existsSync(abs)) return res.status(404).json({ error: 'media not found' });
    res.sendFile(abs);
  });
}

// Decorate production rows with fresh signed URLs for the UI
export function decorateProduction(row) {
  if (!row) return row;
  const out = { ...row };
  if (out.video_path) out.video_url = mediaUrl(out.video_path);
  if (out.thumbnail_path) out.thumbnail_url = mediaUrl(out.thumbnail_path);
  if (out.caption_path) out.caption_url = mediaUrl(out.caption_path);
  return out;
}
