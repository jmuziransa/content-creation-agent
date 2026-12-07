import crypto from 'node:crypto';

// Session tokens: 32 random bytes, returned once; only sha256(token) is
// stored. CSRF token per session; double-submit + session-bound.

export function newSessionToken() {
  return crypto.randomBytes(32).toString('base64url');
}

export function tokenHash(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

export function newCsrfToken() {
  return crypto.randomBytes(24).toString('base64url');
}

export function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  if (ba.length === 0 || ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}
