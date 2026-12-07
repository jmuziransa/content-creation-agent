#!/usr/bin/env node
// Dev database: embedded Postgres (PGlite) behind a real wire-protocol
// socket on :5433. The API connects with the standard `pg` driver — in
// production you simply point DATABASE_URL at a real Postgres.
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, '..', '.data', 'pglite');
fs.mkdirSync(dataDir, { recursive: true });

const db = await new PGlite(dataDir);
const server = new PGLiteSocketServer({ db, port: 5433, maxConnections: 8 });
await server.start();
console.log('[dev-db] embedded Postgres (PGlite) listening on 5433, data dir:', dataDir);

process.on('SIGTERM', async () => { await server.stop(); process.exit(0); });
process.on('SIGINT', async () => { await server.stop(); process.exit(0); });
// stay alive
setInterval(() => {}, 1 << 30);
