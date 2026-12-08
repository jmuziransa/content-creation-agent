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

  // Security headers (helmet-lite, no extra dep)
  app.use((req, res, next) => {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('frame-ancestors', "'self'");
    res.setHeader('referrer-policy', 'same-origin');
    if (config.isProd) res.setHeader('strict-transport-security', 'max-age=31536000; includeSubDomains');
    next();
  });

  // ── CORS: allow the web app's public surfaces to call this API directly ──
  // (localhost dev, the sandbox preview, and any Cloudflare quick tunnel).
  // Credentials stay enabled because auth is a session cookie.
  const corsAllowed = (host) =>
    host === 'localhost' || host === '127.0.0.1' ||
    host.endsWith('.trycloudflare.com') || host.endsWith('.space-z.ai');
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      let host = '';
      try { host = new URL(origin).host; } catch { host = ''; }
      if (corsAllowed(host)) {
        res.setHeader('access-control-allow-origin', origin);
        res.setHeader('vary', 'origin');
        res.setHeader('access-control-allow-credentials', 'true');
        res.setHeader('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
        res.setHeader('access-control-allow-headers', 'content-type,x-csrf-token,x-channel-id,authorization');
      }
    }
    if (req.method === 'OPTIONS' && origin) return res.status(204).end();
    next();
  });

  // ── health ────────────────────────────────────────────────────────────
  app.get('/health', (req, res) => res.json({ ok: true, version: '3.0.0', ts: new Date().toISOString() }));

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
  const app = await createApp();
  if (withWorkers) startWorkers({});
  await new Promise(resolve => app.listen(config.apiPort, '127.0.0.1', resolve));
  console.log(`[api] Content Creation Agent API listening on 127.0.0.1:${config.apiPort}`);
  return app;
}

// CLI entry
if (process.argv[1]?.endsWith('app.mjs')) {
  startServer().catch(err => {
    console.error('[api] failed to start:', err.message);
    process.exit(1);
  });
}
