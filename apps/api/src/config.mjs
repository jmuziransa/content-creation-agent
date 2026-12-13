import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const bool = v => v === '1' || v === 'true';
const int = (v, d) => (Number.isInteger(Number(v)) ? Number(v) : d);

const DEV_DATABASE_URL = 'postgres://postgres:postgres@localhost:5433/postgres';

// Only accept real Postgres URLs; anything else (e.g. a sandbox-wide
// `DATABASE_URL=file:...` for SQLite) is refused rather than coerced.
// Audit BE-07: the dev fallback used to apply in production too, so a
// typo'd DATABASE_URL booted against localhost:5433 and looked healthy
// while every row lived in the wrong database. Production now has no
// fallback at all — assertProductionConfig() names the missing variable.
function resolveDatabaseUrl(isProd) {
  const raw = String(process.env.DATABASE_URL || '').trim();
  if (/^postgres(ql)?:\/\//i.test(raw)) return raw;
  return isProd ? '' : DEV_DATABASE_URL;
}

const isProd = (process.env.NODE_ENV || 'development') === 'production';

export const config = {
  env: process.env.NODE_ENV || 'development',
  isProd,

  apiPort: int(process.env.API_PORT, 4000),
  apiHost: process.env.API_HOST || '127.0.0.1',
  webPort: int(process.env.WEB_PORT, 3000),

  databaseUrl: resolveDatabaseUrl(isProd),
  databasePoolMax: int(process.env.DATABASE_POOL_MAX, 1),

  // 32-byte AES key (base64/hex/raw). Dev fallback key exists so the studio
  // boots in development; production REFUSES to start without a real key.
  encryptionKey: process.env.APP_ENCRYPTION_KEY || '',

  dataDir: path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', '..', '..', 'data')),
  mediaDir: path.resolve(process.env.MEDIA_DIR || path.join(__dirname, '..', '..', '..', 'data', 'media')),

  devInsecure: bool(process.env.DEV_INSECURE) && !isProd,

  // Audit BE-09: the origin allowlist was hardcoded to "any subdomain of a
  // third-party tunnel service", with credentials. It is now explicit:
  // APP_TRUSTED_ORIGINS (comma-separated, `*.` wildcards allowed) plus —
  // in development only — loopback. ALLOW_TUNNEL_ORIGINS=1 re-enables the
  // quick-tunnel wildcards for the sandbox preview; production ships with
  // an empty list and must name its origin.
  trustedOrigins: (process.env.APP_TRUSTED_ORIGINS || '')
    .split(',').map(s => s.trim().toLowerCase()).filter(Boolean),
  allowTunnelOrigins: bool(process.env.ALLOW_TUNNEL_ORIGINS),

  // A webhook receiver is a URL the server fetches on a user's behalf, so
  // it is refused when it points at the server's own network (loopback, the
  // private ranges, the cloud metadata address). Self-hosted setups that
  // really do deliver to a service on their own network can opt in.
  allowPrivateWebhookTargets: bool(process.env.ALLOW_PRIVATE_WEBHOOK_TARGETS),

  // A provider base_url is fetched server-side with the decrypted API key
  // attached, so it must be a public https host. A self-hosted setup that
  // points a provider at a model server on its own network (Ollama, LM
  // Studio, vLLM) can opt in; then http and private addresses are allowed.
  allowPrivateProviderUrls: bool(process.env.ALLOW_PRIVATE_PROVIDER_URLS),

  sessionTtlHours: int(process.env.SESSION_TTL_HOURS, 24 * 14),
  // Audit SEC-21: the session id is replaced on this interval; 0 disables
  // rotation. sessionRotateGraceSeconds is how long the replaced id keeps
  // working so two in-flight requests cannot log each other out.
  sessionRotateHours: int(process.env.SESSION_ROTATE_HOURS, 24),
  sessionRotateGraceSeconds: int(process.env.SESSION_ROTATE_GRACE_SECONDS, 120),
  sessionTouchSeconds: int(process.env.SESSION_TOUCH_SECONDS, 60),
  mediaUrlTtlMinutes: int(process.env.MEDIA_URL_TTL_MINUTES, 60),

  workerIntervalMs: int(process.env.WORKER_INTERVAL_MS, 30_000),
  schedulerIntervalMs: int(process.env.SCHEDULER_INTERVAL_MS, 60_000),
};

export function assertProductionConfig() {
  if (!config.isProd) return;
  const problems = [];
  if (!config.encryptionKey) problems.push('APP_ENCRYPTION_KEY is required in production (openssl rand -base64 32)');
  if (config.devInsecure) problems.push('DEV_INSECURE must not be enabled in production');
  if (!config.databaseUrl) problems.push('DATABASE_URL must be a postgres:// or postgresql:// URL in production (there is no production default)');
  if (problems.length) throw new Error(`Refusing to start:\n  - ${problems.join('\n  - ')}`);
}
