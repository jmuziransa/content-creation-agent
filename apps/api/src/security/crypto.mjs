import crypto from 'node:crypto';
import { config } from '../config.mjs';

// AES-256-GCM at-rest encryption for provider secrets and platform tokens
// (plan §11.3). Format: v1:<iv-b64>:<tag-b64>:<ciphertext-b64>

function keyBytes() {
  const k = config.encryptionKey;
  if (!k) {
    // Development-only fallback: a fixed dev key derived from the app name.
    // Production start refuses to boot without APP_ENCRYPTION_KEY.
    if (config.isProd) throw new Error('APP_ENCRYPTION_KEY is required in production');
    return crypto.createHash('sha256').update('content-creation-agent-dev-key').digest();
  }
  const trimmed = k.trim();
  // base64 (44 chars ending =) or hex (64) or raw 32-byte string
  if (/^[0-9a-f]{64}$/i.test(trimmed)) return Buffer.from(trimmed, 'hex');
  if (/^[A-Za-z0-9+/]{43}=$/.test(trimmed)) return Buffer.from(trimmed, 'base64');
  const b = Buffer.from(trimmed, 'utf8');
  if (b.length === 32) return b;
  return crypto.createHash('sha256').update(trimmed).digest();
}

const KEY = keyBytes();

export function encrypt(plaintext) {
  if (plaintext === null || plaintext === undefined || plaintext === '') return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const ct = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${ct.toString('base64')}`;
}

export function decrypt(packed) {
  if (!packed || typeof packed !== 'string' || !packed.startsWith('v1:')) return null;
  try {
    const [, ivB64, tagB64, ctB64] = packed.split(':');
    const decipher = crypto.createDecipheriv('aes-256-gcm', KEY, Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    const pt = Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64')), decipher.final()]);
    return pt.toString('utf8');
  } catch {
    // Tampered or rotated-key ciphertext
    return null;
  }
}

export function secretHint(secret) {
  const s = String(secret || '');
  return s ? `…${s.slice(-4)}` : '';
}
