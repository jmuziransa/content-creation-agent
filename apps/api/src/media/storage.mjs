import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.mjs';
import { safeEqual } from '../security/sessions.mjs';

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

// Media URLs carry DATA_DIR-relative paths (audit CS-10): the old token
// payload was base64 of "<exp>|<absolute path>", which is not encryption —
// anyone with a clip URL could atob() it and read the deploy user, the
// directory layout and the internal id scheme. Relative paths also survive
// a DATA_DIR move.
export function toRel(absOrRelPath) {
  const abs = path.isAbsolute(absOrRelPath) ? path.resolve(absOrRelPath) : path.resolve(config.dataDir, absOrRelPath);
  const rel = path.relative(config.dataDir, abs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('media path outside DATA_DIR');
  return rel;
}

export function mediaUrl(absOrRelPath, { ttlMinutes = config.mediaUrlTtlMinutes } = {}) {
  const rel = path.isAbsolute(absOrRelPath) ? toRel(absOrRelPath) : absOrRelPath;
  const exp = Date.now() + ttlMinutes * 60_000;
  const payload = `${exp}|${rel}`;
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
  // timing-safe compare: a plain !== on the HMAC was a signature oracle
  // that leaked a character at a time
  if (!safeEqual(sign(payload), sig)) return null;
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
    // Path traversal guard: containment by path.relative, not a string
    // prefix — a prefix check accepted /srv/data-evil for a dataDir of
    // /srv/data (audit CS-10)
    const relative = path.relative(config.dataDir, abs);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      return res.status(403).json({ error: 'forbidden' });
    }
    // realpath containment: exists() and sendFile() follow symlinks, so a
    // symlink inside DATA_DIR pointing at /etc/passwd sailed through the
    // lexical check. Judge the file the OS will actually open.
    let real;
    try { real = fs.realpathSync(abs); } catch { return res.status(404).json({ error: 'media not found' }); }
    const realRel = path.relative(fs.realpathSync.native(config.dataDir), real);
    if (realRel.startsWith('..') || path.isAbsolute(realRel)) {
      return res.status(403).json({ error: 'forbidden' });
    }
    res.sendFile(real);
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
