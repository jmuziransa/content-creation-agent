# Content Creation Agent

**The self-hosted, mode-locked, multi-channel, multi-platform content studio — one console for every channel, with your approval on every video.**

It logs you into one global dashboard, lets you add channels that each lock a **niche, platforms, formats, one visual mode, one harness, one engine**, and then run that mode's own pipeline — plan → script → narration → render → review → publish — on your own machine. Config and secrets live encrypted in Postgres, never in `.env`. Analytics roll up globally and per channel.

A fork of [darkzOGx/youtube-automation-agent](https://github.com/darkzOGx/youtube-automation-agent) (MIT), rebuilt per the Multi-Channel Studio Plan v3: Turborepo monorepo, Next.js frontend, Express API, Postgres.

## Quick start (dev, zero keys)

```bash
npm install                 # installs all workspaces
npm run dev                 # embedded Postgres (PGlite) + API + web
```

Open `http://localhost:3000` → the landing page explains the studio; **Open the studio** logs you into the dashboard. First run seeds a demo owner:

```
owner@studio.local / studio-demo-2026    (demo sandbox only)
```

Three demo channels come preloaded (stickman / kinetic / stock-slideshow), each mode-locked, with free providers already configured. Generate a video on any channel — it renders a **real MP4** with narration via Edge-TTS and FFmpeg on your machine, then waits for your review.

### Sharing or previewing a dev session

The API is only bound to loopback (`127.0.0.1:4000`); the web server is what
the browser talks to, and it proxies `/api/*` server-side. So only one port
needs exposing.

```bash
WEB_PORT=3100 npm run dev -w apps/web        # pick a free port (default 3000)
```

A dev server rejects requests whose `Host` is not trusted, so a tunnel host has
to be allowed explicitly — otherwise the HTML loads and every `/_next/static`
chunk 404s, which looks like a blank page:

```bash
cloudflared tunnel --url http://127.0.0.1:3100 --no-autoupdate
# → https://<random>.trycloudflare.com
WEB_PORT=3100 WEB_DEV_ORIGINS="localhost,127.0.0.1,<random>.trycloudflare.com" \
  npm run dev -w apps/web
```

Behind TLS the session cookie is issued `Secure` (the API trusts
`x-forwarded-proto`), and signing out clears it with the same `Domain`/flags it
was set with. An SSH-based tunnel such as `localhost.run` forwards no
`x-forwarded-proto` and answers plain HTTP, so prefer a tunnel that reports the
scheme.


## Production

```bash
openssl rand -base64 32                       # → APP_ENCRYPTION_KEY
export APP_ENCRYPTION_KEY=…
docker compose up -d db                       # real Postgres
npm run db:migrate                            # apply schema
node apps/api/scripts/seed.mjs               # optional: demo data
docker compose up -d api web                  # or run both on the host
```

## The monorepo

```
apps/web        Next.js 15 — landing page, login/setup, global
                overview, channel switcher, 8-step channel wizard, pipeline
                review console, calendar, analytics, mode lock console,
                guardrails, providers, users, audit, notifications
apps/api        Express API — auth (scrypt + sessions + CSRF + API tokens),
                channels + mode lock/switch, provider registry with
                AES-256-GCM secrets, 12 mode manifests, harness stage plans,
                resumable pipeline, jobs with leases, publish targets with
                idempotency, analytics normalization, MCP server
apps/cli        `cca` — auth login, channel list/create/use/mode, provider
                test, publish (zero-dependency Node 20+)
packages/shared     constants shared across tooling
packages/style-engines   measured style kits (RicksClips + stickman-whatif-
                studio) + scene-direction constants for the stickman harnesses
legacy/         the original YouTube Automation Agent app (kept for
                reference; superseded by the new stack)
```

## Modes → harnesses → engines

A channel locks `{mode, harness, engine}` as one triple. The mode decides
which providers even exist — a stickman channel has **no image and no video,
structurally**:

| Mode | Cost | Renders today |
| --- | --- | --- |
| stickman (code/hybrid) | free | ✅ SVG cast + Ken Burns + kinetic captions |
| kinetic captions | free | ✅ word-by-word typography |
| stock slideshow | free | ✅ Ken Burns motion |
| satisfying process / ambient loop | free | ✅ procedural visuals |
| AI-image / hybrid / AI-video | paid | ✅ with provider keys |
| screen demo / programmatic / paper explainer | free | engine-honest: needs Playwright / Remotion / Manim installed |

Mode switch is explicit: pause → validate requirements → archive revision → update → cancel queued jobs. In-flight productions keep their stored snapshot.

## Guardrails

- **Approval gates stay on** — simulated output can never be approved or uploaded.
- **Secrets encrypted at rest** (AES-256-GCM); only `APP_ENCRYPTION_KEY` lives in env.
- **$0 mode per channel** — paid calls hard-fail instead of silently falling back.
- **Idempotent publishing** — one target per (production, platform), never twice.
- **Audit log** — every sensitive action recorded.
- **Honest unavailability** — missing engines/providers say so and fail closed.
- **Data retention** — policy-driven pruning (notifications, audit, webhook deliveries, done jobs, intermediate artifacts) in `retention.*` settings; final videos are never auto-deleted.

## Ops features

- **Webhooks** — external tools react to `publish.succeeded`, `review.required`, `ping`, … Deliveries are HMAC-SHA256-signed (`x-cca-signature: sha256=<hex>` over `<timestamp>.<body>`) and retried with backoff; managed in Settings → Webhooks or via `/api/webhooks*`.
- **Prompt registry** — versioned prompts per mode×stage (Settings → Prompt registry). The active version drives script generation; golden samples regression-check a template with zero model calls.
- **Per-channel feature flags** — `PUT /api/channels/:id/flags`, toggle in channel Settings.
- **Channel config export/import** — one JSON bundle clones a working channel (formats, targets, settings, flags, provider bindings; never secrets). UI: channel Settings → Clone this channel. CLI: `cca channel export <id>` / `cca channel import <file>`.
- **Backup/restore** — `POST /api/admin/backup` dumps every table to one JSON file under `data/backups/`; `POST /api/admin/restore` is transactional. CLI: `cca backup`, `cca backups`, `cca restore <file> --confirm`.

## API, MCP, CLI

- REST: `/api/auth/*`, `/api/channels*` (incl. `/flags`, `/export`, `/import`), `/api/providers*`, `/api/analytics/global`, `/api/notifications*` (+SSE), `/api/users*`, `/api/tokens*`, `/api/audit`, `/api/settings*`, `/api/webhooks*`, `/api/prompts*`, `/api/admin/{backup,backups,restore}`.
- MCP (HTTP client mode):
  ```json
  { "mcpServers": { "content-creation-agent": {
      "command": "node", "args": ["apps/api/src/mcp/server.mjs"],
      "env": { "CCA_API_URL": "http://127.0.0.1:4000", "CCA_API_TOKEN": "cca_…" } } } }
  ```
  Tools: list/create/get channels, set mode, analytics, pipeline status, generate, approve, publish_now.
- CLI: `npx cca auth login <url> <token>` then `cca channel list`, `cca channel mode <id> --mode kinetic --confirm`, `cca publish <id>`, `cca backup` / `cca restore`, `cca channel export/import`, `cca retention`, `cca webhook list|test`.

## Tests

```bash
node --test apps/api/test/contract.test.mjs      # 15: crypto, mode lock, harness contract, routing, analytics
node --test apps/api/test/integration.test.mjs   # 6: tenancy, auth, mode switch, leases (embedded PGlite)
node --test apps/api/test/features.test.mjs      # 12: webhooks (HMAC + retry), prompt registry + golden samples,
                                                 #     channel clone roundtrip, retention, backup/restore
```

## License

MIT. Upstream credit: [darkzOGx/youtube-automation-agent](https://github.com/darkzOGx/youtube-automation-agent).
Style kits: [Ricks Clips style kit](packages/style-engines/kits/ricksclips-style) and [stickman-whatif-studio](packages/style-engines/kits/stickman-whatif-studio) are included under their own licenses — see their LICENSE files.
