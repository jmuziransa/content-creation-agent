import crypto from 'node:crypto';

// scrypt password hashing (plan §11.1). Format: scrypt$N$r$p$salt$hash
const N = 16384, r = 8, p = 1, KEYLEN = 64;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, KEYLEN, { N, r, p });
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPassword(password, stored) {
  try {
    const [scheme, n, rr, pp, saltB64, hashB64] = String(stored).split('$');
    if (scheme !== 'scrypt') return false;
    const hash = crypto.scryptSync(String(password), Buffer.from(saltB64, 'base64'), KEYLEN, {
      N: Number(n), r: Number(rr), p: Number(pp)
    });
    const expected = Buffer.from(hashB64, 'base64');
    return hash.length === expected.length && crypto.timingSafeEqual(hash, expected);
  } catch {
    return false;
  }
}
