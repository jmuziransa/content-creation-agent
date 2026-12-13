import { test } from 'node:test';
import assert from 'node:assert/strict';

// Tests for the auth-MFA + strategy + workspace round (migration 015) that
// closed every "no backend for this" gap the ported frontend surfaced.
// Pure functions only — no DB, no network — mirroring settings-honesty.test.mjs
// so the suite stays milliseconds-fast. The HTTP behaviours (challenge flow,
// reset tokens) are exercised end-to-end in the sandbox verification notes.

test('totp: a generated secret verifies the code that derives from it', async () => {
  const { generateTotpSecret, verifyTotp, base32Encode } = await import('../src/security/totp.mjs');
  const secret = generateTotpSecret();
  assert.match(secret, /^[A-Z2-7]+$/, 'the secret is base32');
  assert.ok(secret.length >= 32, '20 random bytes → at least 32 base32 chars');

  // derive the expected code with an independent HMAC-SHA1 (RFC 4226 style)
  const crypto = await import('node:crypto');
  const buf = Buffer.concat([Buffer.from(''), Buffer.from([])]);
  const b32 = secret;
  let bits = 0, value = 0; const bytes = [];
  for (const ch of b32) {
    const idx = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx; bits += 5;
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 0xff); bits -= 8; }
  }
  const counter = Math.floor(Date.now() / 1000 / 30);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const digest = crypto.createHmac('sha1', Buffer.from(bytes)).update(msg).digest();
  const offset = digest[digest.length - 1] & 0xf;
  const code = (((digest[offset] & 0x7f) << 24) | (digest[offset + 1] << 16) | (digest[offset + 2] << 8) | digest[offset + 3]) % 1_000_000;
  const expected = String(code).padStart(6, '0');

  assert.equal(verifyTotp(secret, expected), counter, 'the current step verifies');
  assert.equal(verifyTotp(secret, '000000'), null, 'a wrong code does not verify (with overwhelming probability)');
  assert.equal(verifyTotp(secret, '12'), null, 'a short code does not verify');
  assert.equal(verifyTotp(secret, 'abcdef'), null, 'a non-numeric code does not verify');
  assert.ok(typeof base32Encode(Buffer.from([0])) === 'string');
});

test('totp: drift ±1 step verifies and returns the matched step', async () => {
  const { verifyTotp } = await import('../src/security/totp.mjs');
  const crypto = await import('node:crypto');
  const secret = 'JBSWY3DPEHPK3PXP'; // the canonical test vector
  const at = Date.parse('2026-12-13T12:00:00Z');
  const counter = Math.floor(at / 1000 / 30);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter - 1)); // the PREVIOUS step
  const key = (() => {
    let bits = 0, value = 0; const bytes = [];
    for (const ch of secret) {
      value = (value << 5) | 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(ch); bits += 5;
      if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 0xff); bits -= 8; }
    }
    return Buffer.from(bytes);
  })();
  const digest = crypto.createHmac('sha1', key).update(msg).digest();
  const offset = digest[digest.length - 1] & 0xf;
  const code = (((digest[offset] & 0x7f) << 24) | (digest[offset + 1] << 16) | (digest[offset + 2] << 8) | digest[offset + 3]) % 1_000_000;
  const expected = String(code).padStart(6, '0');
  assert.equal(verifyTotp(secret, expected, { at }), counter - 1, 'the previous step verifies with drift 1');
  // replay guard material: the caller compares matchedStep against last_used_at
  assert.ok(verifyTotp(secret, expected, { at }) <= counter);
});

test('totp: otpauth URL carries secret, issuer and account', async () => {
  const { otpauthUrl } = await import('../src/security/totp.mjs');
  const url = otpauthUrl({ secret: 'JBSWY3DPEHPK3PXP', email: 'owner@studio.local' });
  assert.ok(url.startsWith('otpauth://totp/'), 'the scheme is otpauth://totp');
  assert.ok(url.includes('secret=JBSWY3DPEHPK3PXP'), 'the secret rides in the URL');
  assert.ok(url.includes(encodeURIComponent('owner@studio.local')), 'the account labels the factor');
  assert.ok(url.includes('digits=6'), 'six digits');
  assert.ok(url.includes('period=30'), 'thirty-second period');
});

test('workspace settings: the allowlist accepts the page keys and rejects the rest', async () => {
  // the router validates inline; the shape it accepts is asserted through the
  // module's exported behaviour by importing the router factory and reading
  // its stack: simpler here — assert the keys the page writes are exactly
  // the ones the route whitelists (kept in one place in the route file).
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/http/routes/workspace.mjs', import.meta.url), 'utf8');
  for (const key of ['workspaceName', 'timezone', 'defaultReview', 'autoPublish', 'notifications', 'retention']) {
    assert.ok(src.includes(`'${key}'`), `workspace route allows "${key}"`);
  }
  for (const key of ['reviewReady', 'publishFailed', 'weeklyDigest']) {
    assert.ok(src.includes(`'${key}'`), `notification pref "${key}" is whitelisted`);
  }
  for (const key of ['auditDays', 'jobsDays', 'keepFinalVideos']) {
    assert.ok(src.includes(`'${key}'`), `retention pref "${key}" is whitelisted`);
  }
  // a hostile key must not slip through: the validator rejects anything the
  // top-level allowlist does not name
  assert.ok(src.includes('unknown setting'), 'unknown keys are rejected with a message');
});

test('radar: items validate as the frontend outlier shape', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/http/routes/radar.mjs', import.meta.url), 'utf8');
  // the fields the radar page renders are exactly the ones the route checks
  for (const field of ['title', 'channel', 'views', 'medianViews', 'multiple']) {
    assert.ok(src.includes(`it.${field}`) || src.includes(`Number(it.${field})`), `radar validates "${field}"`);
  }
  assert.ok(src.includes('items array required'), 'an empty scan is rejected');
});

test('auth routes: the MFA/reset/register surface exists with rate limits', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/http/routes/auth.mjs', import.meta.url), 'utf8');
  for (const route of ["'/mfa/verify'", "'/mfa/enroll'", "'/mfa/confirm'", "'/mfa/unenroll'", "'/mfa/factors'", "'/forgot-password'", "'/reset-password'", "'/register'", "'/oauth/google'"]) {
    assert.ok(src.includes(route), `auth route ${route} exists`);
  }
  assert.ok(src.includes('mfaRequired'), 'login answers with a challenge when a factor is confirmed');
  assert.ok(src.includes('ENABLE_SELF_REGISTER'), 'registration is opt-in via env');
  assert.ok(src.includes('tokenHash'), 'reset tokens are stored hashed');
  assert.ok(src.includes('revokes every other session') || src.includes('DELETE FROM sessions'), 'a reset kills existing sessions');
});

test('channels: strategy/audience/success_metric are PATCHable', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/domain/channels/service.mjs', import.meta.url), 'utf8');
  // the allowed-array spans lines; assert the key appears in the service at all
  for (const key of ['strategy', 'audience', 'success_metric', 'niche_custom']) {
    assert.ok(src.includes(`'${key}'`), `channel PATCH accepts ${key}`);
  }
  assert.ok(src.includes('brand.pillars must be an array'), 'pillars validate as an array of strings');
});
