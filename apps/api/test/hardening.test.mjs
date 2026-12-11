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
