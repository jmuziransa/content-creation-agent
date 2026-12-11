import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const bool = v => v === '1' || v === 'true';
const int = (v, d) => (Number.isInteger(Number(v)) ? Number(v) : d);

// Only accept real Postgres URLs; anything else (e.g. a sandbox-wide
// `DATABASE_URL=file:...` for SQLite) falls back to the dev default.
function resolveDatabaseUrl() {
  const raw = String(process.env.DATABASE_URL || '').trim();
  if (/^postgres(ql)?:\/\//i.test(raw)) return raw;
  return 'postgres://postgres:postgres@localhost:5433/postgres';
}

export const config = {
  env: process.env.NODE_ENV || 'development',
  isProd: (process.env.NODE_ENV || 'development') === 'production',

  apiPort: int(process.env.API_PORT, 4000),
  apiHost: process.env.API_HOST || '127.0.0.1',
  webPort: int(process.env.WEB_PORT, 3000),

  databaseUrl: resolveDatabaseUrl(),
  databasePoolMax: int(process.env.DATABASE_POOL_MAX, 1),

  // 32-byte AES key (base64/hex/raw). Dev fallback key exists so the studio
  // boots in development; production REFUSES to start without a real key.
  encryptionKey: process.env.APP_ENCRYPTION_KEY || '',

  dataDir: path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', '..', '..', 'data')),
  mediaDir: path.resolve(process.env.MEDIA_DIR || path.join(__dirname, '..', '..', '..', 'data', 'media')),

  devInsecure: bool(process.env.DEV_INSECURE) && !bool(process.env.NODE_ENV === 'production'),

  sessionTtlHours: int(process.env.SESSION_TTL_HOURS, 24 * 14),
  mediaUrlTtlMinutes: int(process.env.MEDIA_URL_TTL_MINUTES, 60),

  workerIntervalMs: int(process.env.WORKER_INTERVAL_MS, 30_000),
  schedulerIntervalMs: int(process.env.SCHEDULER_INTERVAL_MS, 60_000),
};

export function assertProductionConfig() {
  if (!config.isProd) return;
  const problems = [];
  if (!config.encryptionKey) problems.push('APP_ENCRYPTION_KEY is required in production (openssl rand -base64 32)');
  if (config.devInsecure) problems.push('DEV_INSECURE must not be enabled in production');
  if (problems.length) throw new Error(`Refusing to start:\n  - ${problems.join('\n  - ')}`);
}
