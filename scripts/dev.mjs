#!/usr/bin/env node
// `npm run dev` — boots the whole monorepo stack in order:
//   1. embedded Postgres (PGlite socket, :5433)
//   2. migrations + first-run seed
//   3. the API server (Express, 127.0.0.1:4000)
//   4. the Next.js web app (0.0.0.0:3000 by default, WEB_PORT to override,
//      proxies /api → :4000)
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const logsDir = path.join(root, '.dev-logs');
fs.mkdirSync(logsDir, { recursive: true });

const children = [];
function start(name, cmd, args, cwd) {
  const log = fs.openSync(path.join(logsDir, `${name}.log`), 'a');
  const child = spawn(cmd, args, { cwd: path.join(root, cwd || '.'), stdio: ['ignore', log, log], env: { ...process.env, FORCE_COLOR: '1' } });
  children.push(child);
  console.log(`[dev] ${name}: pid ${child.pid} → .dev-logs/${name}.log`);
  return child;
}

async function waitFor(url, { timeoutMs = 30_000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 500));
  }
  return false;
}

// 1) database
start('db', process.execPath, ['scripts/dev-db.mjs'], '.');
await new Promise(r => setTimeout(r, 2500)); // PGlite socket needs a beat

// 2) migrate + seed (first run only). The embedded dev Postgres wins over
// any ambient DATABASE_URL (sandbox shells sometimes export a file: URL).
process.env.DATABASE_URL = 'postgres://postgres:postgres@localhost:5433/postgres';
const { runMigrations } = await import(path.join(root, 'apps/api/src/db/migrate.mjs'));
await runMigrations({ auto: true });
const { one } = await import(path.join(root, 'apps/api/src/db/pool.mjs'));
const userCount = await one({ text: `SELECT COUNT(*)::int AS n FROM users` }).catch(() => null);
if (userCount?.n === 0) {
  console.log('[dev] first run detected — seeding demo data…');
  const { main: seedMain } = await import(path.join(root, 'apps/api/scripts/seed.mjs'));
  await seedMain().catch(err => console.error('[dev] seed failed:', err.message));
}

// 3) API + 4) web
// Trust the Next.js proxy so req.ip reads x-forwarded-for (rate limits, audit)
process.env.API_TRUST_PROXY = '1';
start('api', process.execPath, ['src/app.mjs'], 'apps/api');
const apiUp = await waitFor('http://127.0.0.1:4000/health');
if (!apiUp) {
  console.error('[dev] API failed to start — see .dev-logs/api.log');
  process.exit(1);
}
console.log('[dev] API is up on 127.0.0.1:4000');

start('web', 'npm', ['run', 'dev'], 'apps/web');
const webPort = process.env.WEB_PORT || '3000';
console.log(`[dev] web app starting on http://localhost:${webPort}`);
if (!process.env.WEB_DEV_ORIGINS) {
  console.log('[dev] tunnelling? set WEB_DEV_ORIGINS="localhost,127.0.0.1,<tunnel-host>" or Next rejects /_next/static for that host');
}

const stop = () => {
  for (const c of children) { try { c.kill('SIGTERM'); } catch {} }
  setTimeout(() => process.exit(0), 300);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

// stay alive; report child failures once each
const reported = new Set();
setInterval(() => {
  for (const c of children) {
    if (c.exitCode !== null && c.exitCode !== 0 && !reported.has(c.pid)) {
      reported.add(c.pid);
      console.error(`[dev] ${c.spawnfile || 'child'} exited with code ${c.exitCode} — check .dev-logs`);
    }
  }
}, 5000);
