# AGENTS.md — working in this repo

Content Creation Agent is a Turborepo: `apps/web` (Next.js), `apps/api` (Express + Postgres), `apps/cli`, `packages/*`. The legacy app lives in `legacy/` and is superseded.

**Ground rules when you change things:**
- The 8 mode manifests (`apps/api/src/domain/modes/manifests.mjs`) are the single source of truth for capabilities. Never add a provider call without checking `capabilityAllowed()` — forbidden capabilities must stay structurally absent.
- Tenancy: every query on a scoped table filters by `channel_id`. CI enforces this via `scripts/check-tenancy.mjs`, which derives the scoped-table list from the migrations — a query without a scope needs an explicit `/* unscoped: reason */` marker.
- Secrets: only `APP_ENCRYPTION_KEY` in env. Everything else goes encrypted into `provider_configs` / `platform_accounts` via `security/crypto.mjs`. Never log decrypted secrets.
- Fail closed: simulated/placeholder output can never be approved or published. Missing engines report `available:false` with a reason — no silent fallbacks.
- The API is the source of truth for the web app (Next.js rewrites `/api/*` to `127.0.0.1:4000`). Use relative URLs only.
- Tests must pass: `node --test apps/api/test/contract.test.mjs apps/api/test/features.test.mjs apps/api/test/integration.test.mjs apps/api/test/clips.test.mjs apps/api/test/hardening.test.mjs` (all five API files — CI runs exactly this list and fails if a test file is missing from it). Frontend unit tests are separate: `node --experimental-strip-types --test apps/web/test/*.test.ts` (a `test-web` CI job; needs Node ≥ 22.6 for type stripping). The browser smoke test is `npm run test:e2e -w apps/web` — it needs a running stack and is deliberately NOT in CI.
- The MCP server is an API *client* — it must never open the database directly.
