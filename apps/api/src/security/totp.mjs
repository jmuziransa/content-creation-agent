import crypto from 'node:crypto';

// TOTP (RFC 6238) without a dependency: the QR the /mfa page shows is a
// otpauth:// URL the frontend renders as a QR itself; the server only needs
// to generate secrets, verify codes with drift, and base32-encode.

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateTotpSecret(bytes = 20) {
  return base32Encode(crypto.randomBytes(bytes));
}

export function base32Encode(buf) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(str) {
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of String(str || '').toUpperCase().replace(/=+$/, '')) {
    const idx = B32.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function hotp(secretBuf, counter) {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', secretBuf).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const code = ((hmac[offset] & 0x7f) << 24) | ((hmac[offset + 1] & 0xff) << 16) | ((hmac[offset + 2] & 0xff) << 8) | (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, '0');
}

// Verify with drift: a code from ±1 step (30s each) is accepted, but the
// same code never verifies twice (replay guard via last_used_at stored by
// the caller as the matched step index).
export function verifyTotp(secret, code, { step = 30, at = Date.now(), drift = 1 } = {}) {
  const normalized = String(code || '').replace(/\D/g, '');
  if (normalized.length !== 6) return null;
  const secretBuf = base32Decode(secret);
  const counter = Math.floor(at / 1000 / step);
  for (let i = -drift; i <= drift; i++) {
    if (hotp(secretBuf, counter + i) === normalized) return counter + i;
  }
  return null;
}

export function otpauthUrl({ secret, email, issuer = 'Content Creation Studio' }) {
  const label = encodeURIComponent(`${issuer}:${email}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}
