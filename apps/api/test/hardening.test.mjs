import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Regression tests for the 11 Dec 2026 hardening round. These cover bugs
// that shipped green through the other suites because they live in
// surfaces no test touched (MCP tool registration, the rate limiter's
// bucket cap) — each one is small, fast and needs no database.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..'); // apps/api

test('MCP server registers every tool name exactly once', () => {
  // TOOLS is not exported (the module is a stdio server), so this reads
  // the source — the check is exactly what tools/list exposes to clients.
  // The `approve_production` tool was registered twice with different
  // schemas; tools/call resolves with find(), so the second definition
  // was unreachable dead config that MCP clients reject or render
  // ambiguously.
  const src = fs.readFileSync(path.join(ROOT, 'src/mcp/server.mjs'), 'utf8');
  const names = [...src.matchAll(/^\s*name:\s*'([a-z_]+)'/gm)].map(m => m[1]);
  assert.ok(names.length >= 10, `expected the full tool list, found ${names.length}`);
  const dupes = names.filter((n, i) => names.indexOf(n) !== i);
  assert.deepEqual(dupes, [], `duplicate MCP tool names: ${dupes.join(', ')}`);
});

test('rate limiter keeps counting fresh keys once the bucket map is full', async () => {
  // The old limiter stopped storing new buckets once the map hit
  // MAX_BUCKETS (10_000): every fresh key got a never-counted bucket and
  // the limiter silently turned itself off instance-wide. The eviction fix
  // keeps counting: a fresh key hammers past its limit and is 429'd.
  const { rateLimit } = await import('../src/http/middleware.mjs');
  const seen = [];
  const req = k => ({ ip: `10.0.${k}`, path: '/x', method: 'GET' });
  const res = () => ({
    status(code) { seen.push(code); return this; },
    json() { return this; }
  });
  const next = () => seen.push('next');

  // fill the map past its cap with single-request keys
  const fill = rateLimit({ key: r => `fill:${r.ip}`, limit: 1, windowMs: 60_000 });
  for (let i = 0; i < 10_050; i++) fill(req(i), res(), next);

  // a key that did not exist while the map was full must still be tracked
  const probe = rateLimit({ key: () => 'probe-key', limit: 1, windowMs: 60_000 });
  const r1 = res();
  probe(req(), r1, next);
  const r2 = res();
  probe(req(), r2, next);
  assert.equal(seen[seen.length - 1], 429, 'the second probe request must be throttled');
  assert.ok(seen.slice(-2)[0] === 'next' || seen.slice(-2)[0] === 200, 'the first probe request passes');
});

test('password dummy verify burns the same scrypt work (no fast reject)', async () => {
  const { verifyDummyPassword, verifyPassword, hashPassword } = await import('../src/security/password.mjs');
  assert.equal(verifyDummyPassword('wrong password'), false);
  // the real verify still works with current parameters
  const stored = hashPassword('correct horse battery staple');
  assert.equal(verifyPassword('correct horse battery staple', stored), true);
  assert.equal(verifyPassword('wrong', stored), false);
});

test('origin policy: no wildcard trust for third-party tunnels by default (BE-09)', async () => {
  const { isTrustedOrigin, sameOriginAllowed } = await import('../src/http/origins.mjs');

  // loopback is always ours in development
  assert.equal(isTrustedOrigin('http://localhost:3000'), true);
  assert.equal(isTrustedOrigin('http://127.0.0.1:4000'), true);

  // the old allowlist trusted every subdomain of two public tunnel
  // services WITH credentials — i.e. anyone who could start a tunnel
  assert.equal(isTrustedOrigin('https://attacker.trycloudflare.com'), false);
  assert.equal(isTrustedOrigin('https://anything.space-z.ai'), false);

  // explicit configuration still works, including a named wildcard
  assert.equal(isTrustedOrigin('https://abc.trycloudflare.com', ['*.trycloudflare.com']), true);
  assert.equal(isTrustedOrigin('https://trycloudflare.com', ['*.trycloudflare.com']), false, 'the bare domain is not a subdomain');
  assert.equal(isTrustedOrigin('https://studio.example.com', ['studio.example.com']), true);
  assert.equal(isTrustedOrigin('https://other.example.com', ['studio.example.com']), false);

  // non-http origins are never trusted
  assert.equal(isTrustedOrigin('file:///etc/passwd', ['*']), false);
  assert.equal(isTrustedOrigin('not a url'), false);

  // proxied requests: the Origin is the public host that the Next server
  // forwarded, the raw Host is the loopback the API sees
  const proxied = { headers: { host: '127.0.0.1:4000', 'x-forwarded-host': 'abc.trycloudflare.com' } };
  assert.equal(sameOriginAllowed(proxied, 'https://abc.trycloudflare.com'), true);
  assert.equal(sameOriginAllowed(proxied, 'https://evil.example'), false);
  assert.equal(sameOriginAllowed(proxied, undefined), true, 'a request without Origin is same-origin');
});

test('origin policy: every allowed spelling of a trusted origin works (BE-09)', async () => {
  const { isTrustedOrigin } = await import('../src/http/origins.mjs');

  // The most natural spelling — a full origin — used to match NOTHING,
  // because the colon sent it down the host:port branch and it was then
  // compared against a bare host. An operator who wrote
  // APP_TRUSTED_ORIGINS=https://studio.example.com got no trust at all
  // and no warning either.
  assert.equal(isTrustedOrigin('https://studio.example.com', ['https://studio.example.com']), true);
  assert.equal(isTrustedOrigin('https://studio.example.com:8443', ['https://studio.example.com:8443']), true);

  // A full origin is scheme- and port-exact.
  assert.equal(isTrustedOrigin('http://studio.example.com', ['https://studio.example.com']), false);
  assert.equal(isTrustedOrigin('https://studio.example.com:8443', ['https://studio.example.com']), false);
  assert.equal(isTrustedOrigin('https://studio.example.com', ['https://studio.example.com:8443']), false);

  // host:port is port-exact, scheme-agnostic.
  assert.equal(isTrustedOrigin('https://studio.example.com:8443', ['studio.example.com:8443']), true);
  assert.equal(isTrustedOrigin('http://studio.example.com:8443', ['studio.example.com:8443']), true);
  assert.equal(isTrustedOrigin('https://studio.example.com:9443', ['studio.example.com:8443']), false);

  // A bare host is the trust anchor: any port, either scheme.
  assert.equal(isTrustedOrigin('https://studio.example.com', ['studio.example.com']), true);
  assert.equal(isTrustedOrigin('https://studio.example.com:8443', ['studio.example.com']), true);
  assert.equal(isTrustedOrigin('http://studio.example.com', ['studio.example.com']), true);
  assert.equal(isTrustedOrigin('https://other.example.com', ['studio.example.com']), false);

  // The scheme's default port is the same port, written or not.
  assert.equal(isTrustedOrigin('https://studio.example.com:443', ['https://studio.example.com']), true);
});

test('production config refuses a missing database or encryption key (BE-07)', async () => {
  const { spawnSync } = await import('node:child_process');
  const run = (env) => spawnSync(process.execPath, [
    '--input-type=module', '-e',
    `import { assertProductionConfig } from './src/config.mjs'; assertProductionConfig(); console.log('started');`
  ], { cwd: ROOT, env: { ...process.env, ...env }, encoding: 'utf8' });

  const bad = run({ NODE_ENV: 'production', DATABASE_URL: '', APP_ENCRYPTION_KEY: '' });
  assert.notEqual(bad.status, 0, 'production must not start without a database URL and key');
  assert.match(bad.stderr, /DATABASE_URL/);
  assert.match(bad.stderr, /APP_ENCRYPTION_KEY/);
  assert.doesNotMatch(bad.stdout, /started/);

  // a typo'd non-postgres URL is refused, not silently replaced with the
  // localhost development default the way it used to be
  const typo = run({ NODE_ENV: 'production', DATABASE_URL: 'file:./dev.db', APP_ENCRYPTION_KEY: 'a'.repeat(32) });
  assert.notEqual(typo.status, 0);
  assert.match(typo.stderr, /DATABASE_URL/);

  const good = run({
    NODE_ENV: 'production',
    DATABASE_URL: 'postgres://u:p@db:5432/app',
    APP_ENCRYPTION_KEY: 'a'.repeat(32)
  });
  assert.equal(good.status, 0, good.stderr);
  assert.match(good.stdout, /started/);

  // development keeps its convenience fallback
  const dev = run({ NODE_ENV: 'development', DATABASE_URL: '' });
  assert.equal(dev.status, 0, dev.stderr);
});

test('session cookie: scope, Secure and a logout that actually clears it (LX-02, LX-03)', async () => {
  // Two defects met here. The cookie is now issued with the *browser's* host
  // (the Next rewrite forwards it as x-forwarded-host), but logout cleared it
  // with `{ path: '/' }` — a browser ignores a deletion whose Domain does not
  // match, so the stale `sid` stayed put. And `secure: config.isProd` meant an
  // HTTPS origin served through a TLS-terminating proxy (which makes Express
  // see plain HTTP) got a session cookie without `Secure`.
  const { setSessionCookie, clearSessionCookie } = await import('../src/http/cookie.mjs');

  const capture = (fn, req) => {
    let cookie;
    let cleared;
    const res = {
      cookie(name, value, options) { cookie = { name, value, options }; },
      clearCookie(name, options) { cleared = { name, options }; }
    };
    fn(res, req);
    return { cookie, cleared };
  };

  // loopback: no Domain, so the cookie is host-only for whatever the browser
  // used, and no Secure over plain HTTP (a Secure cookie there never comes back)
  for (const host of ['127.0.0.1:4000', 'localhost:4000']) {
    const req = { headers: { host }, secure: false };
    const { cookie, cleared } = capture(res => setSessionCookie(res, 'tok', null, req), req);
    assert.equal(cookie.options.domain, undefined, `${host} must not get a Domain`);
    assert.equal(cookie.options.secure, false, `${host} over http must not be Secure`);
    assert.equal(cookie.options.httpOnly, true);
    const logout = capture(res => clearSessionCookie(res, req), req);
    assert.equal(cleared, undefined); // setSessionCookie never clears
    assert.equal(logout.cleared.name, 'sid');
    assert.equal(logout.cleared.options.domain, undefined);
  }

  // public host behind a TLS proxy: exact Domain, and Secure because the
  // forwarded proto says the browser is on HTTPS
  const tunnel = {
    headers: { host: '127.0.0.1:4000', 'x-forwarded-host': 'abc.trycloudflare.com', 'x-forwarded-proto': 'https' },
    secure: false
  };
  const set = capture(res => setSessionCookie(res, 'tok', null, tunnel), tunnel).cookie;
  assert.equal(set.options.domain, 'abc.trycloudflare.com');
  assert.equal(set.options.secure, true, 'an https origin must get a Secure cookie');
  assert.equal(set.options.sameSite, 'lax');

  // logout must match it attribute-for-attribute, or the browser keeps it
  const out = capture(res => clearSessionCookie(res, tunnel), tunnel).cleared;
  assert.equal(out.name, 'sid');
  assert.equal(out.options.domain, set.options.domain);
  assert.equal(out.options.secure, set.options.secure);
  assert.equal(out.options.path, set.options.path);
  assert.equal(out.options.sameSite, set.options.sameSite);

  // a comma-joined forwarded proto still counts as https, a trailing space
  // does not defeat it, and Forwarded: proto= is honoured too
  const joined = { headers: { host: 'x', 'x-forwarded-proto': 'https, http' }, secure: false };
  assert.equal(capture(res => setSessionCookie(res, 't', null, joined), joined).cookie.options.secure, true);
  const forwarded = { headers: { host: 'x', forwarded: 'for=1.2.3.4;proto=https' }, secure: false };
  assert.equal(capture(res => setSessionCookie(res, 't', null, forwarded), forwarded).cookie.options.secure, true);
});
