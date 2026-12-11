import express from 'express';
import { config, assertProductionConfig } from './config.mjs';
import { runMigrations } from './db/migrate.mjs';
import { requireAuth, channelResolver, errorHandler } from './http/middleware.mjs';
import { authRouter } from './http/routes/auth.mjs';
import { channelsRouter } from './http/routes/channels.mjs';
import { providersRouter } from './http/routes/providers.mjs';
import { notificationsRouter, SseHub } from './http/routes/notifications.mjs';
import { usersRouter, tokensRouter, auditRouter, settingsRouter } from './http/routes/users.mjs';
import { webhooksRouter } from './http/routes/webhooks.mjs';
import { promptsRouter } from './http/routes/prompts.mjs';
import { clipsRouter } from './http/routes/clips.mjs';
import { modesRouter } from './http/routes/modes.mjs';
import { inspirationRouter } from './http/routes/inspiration.mjs';
import { adminRouter } from './http/routes/admin.mjs';
import { registerMediaRoute } from './media/storage.mjs';
import { globalAnalytics } from './domain/analytics/service.mjs';
import { startWorkers } from './workers/index.mjs';
import { h } from './http/middleware.mjs';

const sseHub = new SseHub();

export async function createApp() {
  assertProductionConfig();
  const app = express();
  app.disable('x-powered-by');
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

  // ── CORS: allow the web app's public surfaces to call this API directly ──
  // (localhost dev, the sandbox preview, and any Cloudflare quick tunnel).
  // Credentials stay enabled because auth is a session cookie. The check
  // compares the origin's HOSTNAME — URL.host includes the port, so
  // "localhost:3000" never matched the portless "localhost" pattern and
  // credentialed dev origins were silently denied.
  const corsAllowed = (origin) => {
    let hostname = '';
    try { hostname = new URL(origin).hostname; } catch { return false; }
    return hostname === 'localhost' || hostname === '127.0.0.1' ||
      hostname.endsWith('.trycloudflare.com') || hostname.endsWith('.space-z.ai');
  };
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && corsAllowed(origin)) {
      res.setHeader('access-control-allow-origin', origin);
      res.setHeader('vary', 'origin');
      res.setHeader('access-control-allow-credentials', 'true');
      res.setHeader('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('access-control-allow-headers', 'content-type,x-csrf-token,x-channel-id,authorization');
    }
    if (req.method === 'OPTIONS' && origin) return res.status(204).end();
    next();
  });

  // ── health ────────────────────────────────────────────────────────────
  app.get('/health', h(async (req, res) => {
    const started = Date.now();
    let db = 'ok';
    try {
      const { one } = await import('./db/pool.mjs');
      await one({ text: `SELECT 1` });
    } catch (e) {
      db = String(e.message || e).slice(0, 200);
    }
    res.status(db === 'ok' ? 200 : 503).json({
      ok: db === 'ok',
      db,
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
  app.use('/api/users', usersRouter());
  app.use('/api/tokens', tokensRouter());
  app.use('/api/audit', auditRouter());
  app.use('/api/settings', settingsRouter());
  app.use('/api/webhooks', webhooksRouter());
  app.use('/api/prompts', promptsRouter());
  app.use('/api/clips', clipsRouter());
  app.use('/api/modes', modesRouter());
  app.use('/api/inspiration', inspirationRouter());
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
