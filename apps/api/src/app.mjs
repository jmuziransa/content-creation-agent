import express from 'express';
import { config, assertProductionConfig } from './config.mjs';
import { runMigrations } from './db/migrate.mjs';
import { requireAuth, channelResolver, errorHandler } from './http/middleware.mjs';
import { authRouter } from './http/routes/auth.mjs';
import { channelsRouter } from './http/routes/channels.mjs';
import { providersRouter } from './http/routes/providers.mjs';
import { notificationsRouter, SseHub } from './http/routes/notifications.mjs';
import { startNotificationListener } from './domain/notifications/service.mjs';
import { usersRouter, tokensRouter, auditRouter, settingsRouter, sessionsRouter } from './http/routes/users.mjs';
import { webhooksRouter } from './http/routes/webhooks.mjs';
import { promptsRouter } from './http/routes/prompts.mjs';
import { clipsRouter } from './http/routes/clips.mjs';
import { modesRouter } from './http/routes/modes.mjs';
import { inspirationRouter } from './http/routes/inspiration.mjs';
import { workspaceRouter } from './http/routes/workspace.mjs';
import { radarRouter } from './http/routes/radar.mjs';
import { adminRouter } from './http/routes/admin.mjs';
import { registerMediaRoute } from './media/storage.mjs';
import { isTrustedOrigin } from './http/origins.mjs';
import { globalAnalytics } from './domain/analytics/service.mjs';
import { startWorkers } from './workers/index.mjs';
import { h } from './http/middleware.mjs';

const sseHub = new SseHub();

export async function createApp() {
  assertProductionConfig();
  const app = express();
  app.disable('x-powered-by');
  // Behind the Next.js rewrite the TCP peer is the Next server, so req.ip
  // is the proxy's address for every client: the per-IP login limiter
  // collapses into one instance-wide bucket (30 failed logins lock out
  // everyone) and every audit/session row records the proxy as the client.
  // Deployment shapes that terminate a proxy in front of the API can opt
  // into one trusted hop; a directly exposed API keeps the default.
  if (process.env.API_TRUST_PROXY) app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  // Security headers (helmet-lite, no extra dep). `frame-ancestors` on its
  // own is a CSP *directive*, not an HTTP header — browsers ignored the old
  // line entirely (audit SEC-20), so the API had no clickjacking protection.
  app.use((req, res, next) => {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'same-origin');
    res.setHeader('content-security-policy', [
      "default-src 'self'",
      "img-src 'self' data: blob:",
      "media-src 'self' blob:",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'", // inline styles come from the app itself
      "connect-src 'self'",
      "frame-ancestors 'self'",
      "base-uri 'self'",
      "form-action 'self'"
    ].join('; '));
    if (config.isProd) res.setHeader('strict-transport-security', 'max-age=31536000; includeSubDomains');
    next();
  });

  // ── CORS: only origins the operator named (audit BE-09) ───────────────
  // Credentials stay enabled because auth is a session cookie, which is
  // exactly why the allowlist must not be a wildcard over a public tunnel
  // service. `Vary: Origin` is sent on every response, not only allowed
  // ones — otherwise a shared cache can serve one origin's allow decision
  // to another. A disallowed origin gets no CORS headers at all, so the
  // browser refuses the response regardless of the status line.
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    // res.vary() appends; setHeader() would replace whatever another
    // middleware had already put there
    res.vary('Origin');
    if (origin && isTrustedOrigin(origin)) {
      res.setHeader('access-control-allow-origin', origin);
      res.setHeader('access-control-allow-credentials', 'true');
      res.setHeader('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('access-control-allow-headers', 'content-type,x-csrf-token,x-channel-id,authorization');
      res.setHeader('access-control-max-age', '600');
      if (req.method === 'OPTIONS') return res.status(204).end();
    }
    if (req.method === 'OPTIONS') return res.status(403).json({ error: 'origin not allowed' });
    next();
  });

  // ── health ────────────────────────────────────────────────────────────
  app.get('/health', h(async (req, res) => {
    const started = Date.now();
    let ok = true;
    try {
      const { one } = await import('./db/pool.mjs');
      await one({ text: `SELECT 1` });
    } catch (e) {
      ok = false;
      // This route is public. It used to return the driver's message
      // verbatim — in practice "password authentication failed for user
      // 'postgres'", the database host and sometimes the tenant name. Log
      // the detail, tell the caller only that the dependency is down.
      console.error('[api:health] database check failed:', e.message);
    }
    res.status(ok ? 200 : 503).json({
      ok,
      db: ok ? 'ok' : 'unavailable',
      latencyMs: Date.now() - started,
      version: '3.1.0',
      ts: new Date().toISOString()
    });
  }));

  // ── auth (no session required) ───────────────────────────────────────
  app.use('/api/auth', authRouter());

  // ── authenticated API ─────────────────────────────────────────────────
  app.use('/api', requireAuth(), channelResolver());

  app.use('/api/channels', channelsRouter());
  app.use('/api/providers', providersRouter());
  app.use('/api/notifications', notificationsRouter(sseHub));
  // audit BE-17: the SSE hub is fed by Postgres LISTEN/NOTIFY, not by the
  // process that happened to write the row — so a notification reaches the
  // browser no matter which instance served the request.
  await startNotificationListener(sseHub);
  app.use('/api/users', usersRouter());
  app.use('/api/tokens', tokensRouter());
  app.use('/api/sessions', sessionsRouter());
  app.use('/api/audit', auditRouter());
  app.use('/api/settings', settingsRouter());
  app.use('/api/webhooks', webhooksRouter());
  app.use('/api/prompts', promptsRouter());
  app.use('/api/clips', clipsRouter());
  app.use('/api/modes', modesRouter());
  app.use('/api/inspiration', inspirationRouter());
  app.use('/api/workspace', workspaceRouter());
  app.use('/api/radar', radarRouter());
  app.use('/api/admin', adminRouter());

  app.get('/api/analytics/global', h(async (req, res) => {
    res.json(await globalAnalytics({
      from: req.query.from || null,
      to: req.query.to || null,
      platform: req.query.platform || null
    }));
  }));

  registerMediaRoute(app);

  // ── errors ────────────────────────────────────────────────────────────
  app.use(errorHandler());
  return app;
}

export async function startServer({ migrate = true, withWorkers = true } = {}) {
  // Fail before touching the database: a misconfigured production boot used
  // to run migrations against whatever DATABASE_URL resolved to and only
  // then refuse to serve.
  assertProductionConfig();
  if (migrate) {
    const { applied } = await runMigrations({ auto: true });
    if (applied.length) console.log(`[api] applied migrations: ${applied.join(', ')}`);
  }
  // A restart used to leave Clip Studio imports spinning as 'processing'
  // forever with no worker behind them — reap them before serving (CS-08).
  if (withWorkers) {
    const { reapOrphanImports } = await import('./domain/clips/service.mjs');
    const reaped = await reapOrphanImports().catch(() => 0);
    if (reaped) console.log(`[api] reaped ${reaped} clip import(s) interrupted by restart`);
  }
  const app = await createApp();
  if (withWorkers) startWorkers({});
  // API_HOST stays 127.0.0.1 by default (the Next proxy is the only
  // intended client); the compose stack sets 0.0.0.0 so the api service is
  // reachable from the web container — the old hard-coded loopback made
  // the compose deployment unreachable no matter what it configured.
  await new Promise(resolve => app.listen(config.apiPort, config.apiHost, resolve));
  console.log(`[api] Content Creation Agent API listening on ${config.apiHost}:${config.apiPort}`);
  return app;
}

// CLI entry
if (process.argv[1]?.endsWith('app.mjs')) {
  startServer().catch(err => {
    console.error('[api] failed to start:', err.message);
    process.exit(1);
  });
}
