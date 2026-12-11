import crypto from 'node:crypto';

// scrypt password hashing (plan §11.1). Format: scrypt$N$r$p$salt$hash
// N = 2^17 (128 MiB) per OWASP password-storage guidance; per-hash params
// are stored in the string, so hashes made with the older N=2^14 still
// verify — new hashes simply get the stronger cost.
const N = 131072, r = 8, p = 1, KEYLEN = 64;
// 128 MiB of memory per hash — above Node's default 32 MB scrypt maxmem
const MAXMEM = 256 * 1024 * 1024;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, KEYLEN, { N, r, p, maxmem: MAXMEM });
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPassword(password, stored) {
  try {
    const [scheme, n, rr, pp, saltB64, hashB64] = String(stored).split('$');
    if (scheme !== 'scrypt') return false;
    const hash = crypto.scryptSync(String(password), Buffer.from(saltB64, 'base64'), KEYLEN, {
      N: Number(n), r: Number(rr), p: Number(pp), maxmem: MAXMEM
    });
    const expected = Buffer.from(hashB64, 'base64');
    return hash.length === expected.length && crypto.timingSafeEqual(hash, expected);
  } catch {
    return false;
  }
}

// Login used to skip scrypt entirely when the email was unknown — the
// response time (sub-millisecond vs ~100ms) was a reliable account-
// enumeration oracle. This burns the same scrypt work for a missing
// account so both paths take equal time.
let DUMMY_HASH = null;
export function verifyDummyPassword(password) {
  if (!DUMMY_HASH) DUMMY_HASH = hashPassword('cca-timing-equalizer');
  return verifyPassword(password, DUMMY_HASH);
}
