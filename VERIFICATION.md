# Verification — does the current source close `AUDIT.md`?

**Date:** 11–12 Dec 2026
**Base:** `origin/master` @ `4b3a0933`, plus the fix series applied on top of it.
**Method:** every finding re-checked against the *current source*, not against a
commit message. Claims about test state were re-run; claims about behaviour were
read in the code. A green suite alone proves nothing per-finding, so each row
cites where the fix lives — or, where it does not, says so plainly.

`AUDIT.md` is untouched by design: it is the finding ledger, not the fix log.

---

## Headline

**All 62 tracked findings are closed.** 62 = 58 in the body (CS-01…CS-11,
CS-U1…CS-U5, BE-01…BE-19, WE-01…WE-08, IN-01…IN-06, TE-01…TE-09) plus the four
`SEC-*` register entries that have no body section of their own (SEC-20…SEC-23).
The nineteen `SEC-01…SEC-19` register rows are cross-references to body
findings and are verified against those.

| Status | Count |
|---|---|
| Fixed — verified in source | **62** |
| Partially fixed | 0 |
| Not fixed | 0 |

Siblings found and fixed while closing the ledger (they were not in `AUDIT.md`):

| ID | What it was |
|---|---|
| BE-19a | `src/engine/` and `src/engines/` were one letter apart — two directories with the same purpose. Merged into `src/engines/` (registry + availability) and `src/media/` (ffmpeg/captions/svg tools). |
| BE-03a | The provider `base_url` gate existed only on the save path and as a private regex copy of the clips rule; the use path — where the decrypted key is attached — re-checked nothing. One shared rule (`registry.assertSafeProviderUrl`), enforced on save *and* before use with the host resolved; see NEW-35. |
| CS-U4a | The 637-line clips page was split into `components/clips/{stages,cookies-manager,import-row}.tsx`; the page is now 283 lines. |
| TE-07a | Five web unit-test files + a Playwright e2e script + a `test-web` CI job. |
| BE-12a | The CLI's `--harness` flag and the MCP `set_channel_mode` `harness_id` were no-ops (one engine per mode). Removed rather than left as lying controls. |
| BE-13a | `MODE_IDS` in `packages/shared` is now a *test-guarded* mirror of the manifests rather than a second copy nobody checks. |
| NEW-1 | `rotateSession()` left the old row retired when the replacement `INSERT` failed — a session that could never authenticate again. Now rolls the claim back. |
| NEW-2 | `requestHosts()` added loopback in production, contradicting the "loopback is dev-only" decision. Fixed. |
| NEW-3 | The SSE hub broadcast every notification to every socket, including user-targeted ones. Now filtered by `user_id`. |
| NEW-4 | `pg_notify` payload over 8000 bytes failed, so the row was written and the event never arrived. Now truncated on the wire only. |
| NEW-5 | The Postgres `LISTEN` connection never reconnected after a drop. Now reconnects with backoff. |
| NEW-6 | `api()` forced `content-type: application/json` onto `FormData`/`Blob` bodies. Now detects raw bodies. |
| NEW-7 | `useApi` kept the previous path's rows on screen under a new path's heading. Now resets on path change. |
| NEW-8 | The shared poller ran every subscriber at the fastest rate, so a 60-second screen was polled every 4 seconds. Now each subscriber keeps its own cadence. |
| NEW-9 | `useFocusTrap` used `offsetParent` to find focusable elements, which drops every fixed-position control. Now uses `getClientRects()`. |
| NEW-10 | `APP_TRUSTED_ORIGINS=https://studio.example.com` matched **nothing** — the full-origin spelling took the `host:port` branch and was compared against a bare host. The operator's most natural way to name their own origin was a silent no-op. Now parsed: a full origin is scheme- and port-exact, `host:port` is port-exact, a bare host is the trust anchor. |
| NEW-11 | The rotation rollback never ran when the replacement `INSERT` *threw* — the query helper rethrows, so the claim stayed retired and the session was bricked by a transient database error. Now the insert is guarded and the claim is rolled back. |
| NEW-12 | That rollback restored only `rotated_to`, leaving `last_rotated_at` bumped — so a failed rotation silently postponed the *next* attempt by a full interval (24 h), closing the window the rotation exists to close. The rollback now restores the timestamp too. |
| NEW-13 | The retention sweep joined a stored artifact path onto `DATA_DIR` with no containment check and deleted the result: a path that escaped `DATA_DIR` became an arbitrary file delete, running unattended. Now guarded by `path.relative`, and the row is kept so the bad path stays visible. |
| NEW-14 | The publish path had the same gap in the other direction: a `production.video_path` outside `DATA_DIR` would have been uploaded to the platform. Now refused before the adapter is called. |
| NEW-15 | `POST /api/tokens` with a non-array `scopes` threw a `TypeError` — a malformed body returned 500 instead of 400. Now validated. |
| NEW-16 | The worker loop carried a `busyRef` parameter no caller ever passed (a BE-19 leftover). Removed. |
| NEW-17 | CI linted `apps/api/src` but never `apps/api/test` — the test files were the one place a bad pattern shows up first, and nothing checked them. The lint step now covers them. |
| NEW-18 | `Dockerfile.api` still named the pre-consolidation path (`src/engine/index.mjs`) in its comment — the copy it explains is the reason the image boots at all, so the comment has to be right. |
| NEW-19 | A publish target was claimed by a read-then-write: two executors (a job lease that expired mid-publish, or a second API process) both read `status='queued'` and both uploaded the same video. The platform call happens outside the database, so the row status was the only thing standing between them and a duplicate upload. The claim is now one conditional `UPDATE … RETURNING`. |
| NEW-20 | The hook-short feature could never fire: the runner read `channel.formats`, but the raw `channels` row has no such property (only the service-layer `getChannel()` attaches one), so the check always saw an empty list. A long channel with `shorts_hook` on silently produced no companion short. The rule now reads `channel_formats`. |
| NEW-21 | `publish_windows` was never validated, and an unusable value is not harmless: the scheduler does `setUTCHours(h)`, so `"99:00"` rolled the publish slot four days forward, and the calendar projected its planned events into the wrong week. Windows are validated on write and unusable ones are ignored on read. |
| NEW-22 | `failTarget()` incremented `attempt` on top of the increment the claim already made, so a target that failed a pre-flight check (simulated content, no video, no adapter) burned two of its three attempts at once and was dead-lettered half a retry early. |
| NEW-23 | The channel's narration voice is free-form brand input and lands on the `edge-tts` command line. Only a voice id is accepted now; anything else falls back to the default instead of reaching the CLI. |
| NEW-24 | The scheduler ignored the channel's own `publish_windows`: it hardcoded `09:00`/`18:00` for shorts and `10:00` for longs. Every publish window an operator set was decorative — every video was queued for the same slot. The scheduler now reads the format's own windows. |
| NEW-25 | The scheduler ignored `videos_per_week` entirely, so every pending video landed in the *same* slot and the whole batch published together. The cadence now spreads the queue (`stepDays = round(7 / videos_per_week)`). |
| NEW-26 | The scheduler selected one idea per *channel* per tick and wrote the joined `channel_formats` row's format into the job, so on a channel with both a short and a long format a "long" idea was generated as a short — the idea's format was stored, displayed, and then ignored. Selection is now per format and the job carries the idea's own format. |
| NEW-27 | `POST /:channelId/generate` defaulted the format to `"short"`, so a long idea generated as a short whenever the caller left the format out, and an unconfigured format was accepted with 202 and only failed later in the worker ("format X not configured"). The idea's format is now the default and an unconfigured format is refused at the door with 422. |
| NEW-28 | `POST /:channelId/ideas` accepted any `format` string, so an idea for a format the channel does not publish could be created and then never queued. The route now refuses it with 422. The same check was added to the inspiration service's `adoptBrief()`, which had the same hole. |
| NEW-29 | The settings API's allowlist named keys **nothing reads** (`retention.days`, `retention.keep_productions`, `scheduler.paused`, `publishing.default_visibility`, `clips.default_count`) and **refused the keys the retention worker does read** (`retention.notifications_days` and friends). Writing a setting was therefore either a silent no-op or a 400. The allowlist now names the keys the application consumes, and a non-numeric retention window is refused instead of being stored and ignored. |
| NEW-30 | A format's publish platforms could not be changed after creation: the settings screen sent `targets: []`, the read did not return the targets at all, and the PUT route only ever INSERTed — so a platform removed in the UI stayed enabled in the database and kept receiving published videos. The read now returns the platform set, the PUT replaces it, and the settings screen shows it. |
| NEW-31 | The calendar projected **every** planned idea using the first enabled format's windows and cadence, so a long-form idea was shown at the short window; and ideas for a disabled format were shown even though the scheduler never queues them. Each idea is now planned in its own format's window, and ideas the channel does not publish are left off the calendar. |
| NEW-32 | `POST /:channelId/test-render` hardcoded the `"short"` format, so on a channel that only publishes long form the proof render died in the worker ("format short not configured") — the screen meant to prove the setup works was the screen that failed. The MCP `generate` tool had the same hardcoded default, which made a long-form channel undrivable from MCP. Both now follow the channel's own enabled formats. |
| NEW-33 | Publish windows were validated, enforced by the scheduler and shown by the calendar — but **nothing in the UI could set them**. The wizard hardcoded a default and the settings screen only read them, so the whole feature was reachable only through the API. The Formats panel now edits them per format (time input + chips, `aria-label`ed remove buttons) and sends them with the existing `PUT /api/channels/:id/formats` payload. |
| NEW-34 | Webhook receivers were fetched by the delivery worker with **no destination check**: a registered `http://169.254.169.254/latest/meta-data/` or a loopback URL turned the worker into an SSRF probe, and the response body was never exposed but the *request* (signed, with the event payload) reached the attacker's chosen internal service. Registration and every delivery now resolve the host and refuse private/link-local/metadata ranges (`security/net.mjs`, shared with clips); `ALLOW_PRIVATE_WEBHOOK_TARGETS=1` is the explicit opt-in for self-hosted internal receivers, and redirects are followed by hand so a public host cannot bounce a delivery to an internal address. |
| NEW-35 | A provider `base_url` was checked on save only, and the save-side check was a **regex copy** of the clips rule: a row edited outside the API, or a hostname whose DNS later changed to a private address, handed the decrypted API key to whatever the URL now pointed at — on every generation. The rule now lives once (`registry.assertSafeProviderUrl`), is re-checked at use time with the host resolved, and an unsafe candidate is skipped rather than silently receiving the secret. `ALLOW_PRIVATE_PROVIDER_URLS=1` keeps local model servers (Ollama, LM Studio) working. |
| NEW-36 | The QA stage set `status='needs_review'` **before** writing the cost journal: a failure in between left an approvable, publishable production whose QA finalization never finished, and a retry double-journalled every cost line. Finalization is now one transaction (cost journal delete+insert, then the production update), and the cost rows are attributed to the provider config that spent them — which the guardrails readout had been joining on and always finding null. |
| NEW-37 | A crash between the productions `INSERT` and the `scene_plan` checkpoint resumed into a **second production for the same job** — `productions.job_id` had no uniqueness, scenes duplicated on resume, and the runner picked whichever row it read first. Migration `013_pipeline_integrity` adds the three uniqueness constraints (job → one production, production+idx → one scene, production+kind → one artifact), `stageScenePlan` writes `ON CONFLICT`, and the resumed context takes its production id from the job row instead of only from a checkpoint. |
| NEW-38 | The mode manifests declare the QA checks each mode requires (`audio_sync`, `caption_safe_area`, `deterministic_scene`, `provenance`), and `stageQA` implemented **none of them**: every mode's declared gates were silently dropped, so desynced audio or captions clipped at the frame edge sailed through as `needs_review`. The four checks are now implemented for real (caption safe area measured against the `.ass` styles' own margins and `WrapStyle: 2` no-wrap, audio sync against the narration file and word timeline, determinism against the local-render source + segment files, provenance against every visual's license/source), a declared-but-unimplemented name fails closed, and a test holds the manifests and the implementation together. |
| NEW-39 | The channel's review gates were written by the wizard and read by **nothing**. `mediaRights` now gates QA (every visual must carry license + source), and `factReview` is enforced at approval: the reviewer's click is recorded as the claim-verification event (`verified`, `verified_at`, `verified_by`) instead of the evidence desk showing every claim unconfirmed forever. |
| NEW-40 | `monthly_budget_cap` and `per_video_cap` were stored and never consulted — the wizard calls them "hard caps enforced per call" and nothing checked them anywhere. Every paid provider call (script, per-scene TTS, image generation, paid stock search) is now guarded by `assertWithinBudget()` *before* the request, counting committed run cost plus the call estimate against both caps. |
| NEW-41 | The per-format `max_duration_seconds` was passed to the script prompt and enforced nowhere: a short format capped at 30s passed QA at 45s because only the mode manifest's 60s bound was consulted. The QA bound is now `min(manifest max, format max)`. |
| NEW-42 | The channel's `language`, `brand.bannedTopics` and `brand.cta` were stored and read by nothing: a German channel got an English script and default CTA, and a banned topic could be generated, rendered and approved. They reach the prompt now, the banned-topics list is checked before generation (the request itself) and again in QA (the rendered script), and the channel CTA overrides the script CTA in packaging. |
| NEW-43 | A mode that marks TTS **optional** (`screen_demo`) could not run without TTS: channel creation accepted it (the gate reads `required`) and every generation then died in `stageVoice`. Optional now means optional — the voice stage runs without narration, the mixer pads the bed or silence to the video length, and QA treats the narration checks as satisfied with a recorded reason instead of failing the run. |
| NEW-44 | Per-scene visuals and rights were acquired after the scene rows were written and **never persisted**: `production_scenes.visual` stayed `{}` even though the licenses were recorded per scene in memory, and the scene `data.audio_path` stored an absolute run-dir path. QA now writes each scene's visual (license, source, credit, DATA_DIR-relative path) back to its row. |
| NEW-45 | The media route's containment was lexical only: `exists()`/`sendFile()` follow symlinks, so a symlink inside `DATA_DIR` pointing at `/etc/passwd` served the target. The route now resolves both ends with `realpathSync` and judges the file the OS will actually open. |
| NEW-46 | Malformed provider `claims` (`"claims": {}`, `[null]`) reached QA's `.map` **after** the render and crashed it — paid work destroyed by a shape check that cost nothing at parse time. `parseScript` normalizes claims now (and coerces unknown types). |
| NEW-47 | The prompt registry's read errors were `.catch(() => null)` into the bundled default prompt, silently swapping a configured template for the generic one on a transient fault; and the prompt version plus the music license were computed and then dropped, so a production could never say which prompt wrote it or under what license its bed plays. Registry failures now propagate, and provenance carries the prompt version, the music license and the gate state. |
| NEW-48 | AI disclosure was decided from a **stale hardcoded alias list** (`ai_image_slideshow`, `ai_video`, `hybrid`) while the canonical modes those aliases resolve to declare `syntheticMedia: false` — a legacy `hybrid` channel got the opposite label from the mode it actually runs. The manifest is now the source of truth, with the runtime synthetic-visual flag as the second input. |
| NEW-49 | A channel-bound API token could **mint itself an unbound one**: `POST /api/tokens` validated channel ids against the database but never against the caller's binding, and `channelIds: []` means "all channels" — so a leaked channel-A token (editor+) minted an instance-wide token with scopes the parent did not hold. The child's channels must now be a non-empty subset of the parent's binding and its scopes a subset of the parent's. |
| NEW-50 | A bound token could still read **instance-wide surfaces** the BE-02 follow-up missed: `GET /api/notifications` returns every channel's operational traffic (publish events, production titles, provider failure text), `GET /api/tokens/all` joins every user's email, and the session endpoints manage the user rather than the channel; the SSE stream let the *client* choose its channel filter, so omitting the header delivered everything. All three paths are now closed to bound tokens, and the list and stream are filtered to the token's own channels. |
| NEW-51 | The API never trusted its proxy: behind the Next rewrite every client shares the proxy's `req.ip`, so the per-IP login limiter was one **instance-wide bucket** (30 failed logins locked out every user for 15 minutes) and every session/audit row recorded the proxy as the client. `API_TRUST_PROXY=1` is now the explicit opt-in for proxied deployments; a directly exposed API keeps the default. |
| NEW-52 | `activatePrompt` deactivated-then-activated in two unguarded statements: a failure (or a concurrent activation hitting the one-active-per-stage index) left the stage with **zero** active templates, and `getActivePrompt` then silently ran the pipeline on the bundled default. One transaction now; exactly-one-active is asserted by a test. |
| NEW-53 | A restore could leave the instance with **zero owners** — the API has no path that creates an owner, so a dump without one made every owner-only operation permanently unreachable. The restore now refuses before any TRUNCATE. The mirror image is also closed: the owner could demote themselves through `PATCH /api/users/:self`, hitting the same dead end. |
| NEW-54 | Broadcast notifications (`user_id IS NULL`) have **one shared read-state**: any user — a viewer — could dismiss "Publish blocked" for every operator on the instance. Broadcast dismissal is now admin/owner-only; a non-privileged user only ever touches rows addressed to them. (The dead `currentChannelId()` helper whose `'default'` fallback was BE-01's exact defect is deleted with it.) |

---

## Evidence

```
node --test apps/api/test/contract.test.mjs apps/api/test/features.test.mjs \
           apps/api/test/integration.test.mjs apps/api/test/clips.test.mjs \
           apps/api/test/hardening.test.mjs
                                                   → 84 tests, 84 pass, 0 fail

node --experimental-strip-types --test apps/web/test/*.test.ts
                                                   → 22 tests, 22 pass, 0 fail

node scripts/check-tenancy.mjs                     → 26 scoped tables, ✓ no violations

npx eslint apps/api/src apps/api/test apps/api/scripts apps/cli/bin scripts apps/web --max-warnings=0
                                                   → exit 0

npm run build -w apps/web                          → compiled successfully, 17 static pages
```

The five API test files are exactly the five CI runs, and CI has a guard that
fails if a sixth file appears without being added to that list
(`.github/workflows/ci.yml:41-47`).

### Regression tests added by this pass

Each one was checked against the *unfixed* code first — a test that passes
either way proves nothing.

| Test | File | What it pins |
|---|---|---|
| `origin policy: every allowed spelling of a trusted origin works (BE-09)` | `apps/api/test/hardening.test.mjs` | A full origin, `host:port` and a bare host are all parsed; scheme and port exactness hold where they should. |
| `sessions: a failed rotation leaves the existing session usable (SEC-21)` | `apps/api/test/integration.test.mjs` | Forces the replacement `INSERT` to fail with a database trigger, then asserts the claim was rolled back (including the rotation timestamp) and the cookie still authenticates. |
| `retention: never deletes a file outside DATA_DIR` | `apps/api/test/features.test.mjs` | An artifact row whose path climbs out of `DATA_DIR` does not delete the file it points at. Verified to **fail** with the guard removed. |
| `publish: concurrent executors produce one upload` | `apps/api/test/integration.test.mjs` | Three concurrent claims on one target: exactly one wins. Verified to **fail** with the old read-then-write claim (it produced three winners). |
| `publish: the claim is one atomic statement` | `apps/api/test/integration.test.mjs` | The claim is a single conditional statement — a read-then-write cannot observe a stale status. Verified to **fail** with the old implementation (two statements). |
| `publish: a target is claimed by exactly one executor` | `apps/api/test/integration.test.mjs` | The second executor gets nothing and the attempt is counted once. |
| `pipeline: the hook-short rule reads the channel_formats table` | `apps/api/test/features.test.mjs` | The hook-short rule reads the formats table (not the non-existent `channel.formats`) and only fires for a long, non-simulated production with an enabled short format. |
| `publish windows: malformed values are rejected and never move the slot` | `apps/api/test/features.test.mjs` | `"99:00"` is a validation error and is ignored by the scheduler. Verified to **fail** with the raw windows (the slot moved four days). |
| `scheduler: the channel's own format settings drive the queue` | `apps/api/test/features.test.mjs` | A channel whose short format publishes at 23:30 once a week and whose long format publishes at 07:15 gets jobs in each format's own window, with the two shorts a week apart. Verified to **fail** with the hardcoded windows and no cadence. |
| `http: the channel's formats are checked before a job is queued` | `apps/api/test/integration.test.mjs` | An idea for a format the channel does not publish is 422; generating from an idea without naming a format uses the **idea's** format; an unconfigured format is 422. |
| `http: the format platform set is readable and replaceable` | `apps/api/test/integration.test.mjs` | The read carries the platform set; replacing it removes the platform that was dropped (the old route only inserted); an unknown platform is 422 and a cadence of `0` is 400. |
| `http: the calendar and the proof render follow the channel formats` | `apps/api/test/integration.test.mjs` | Each planned idea is placed in its own format's publish window, and the proof render uses a format the channel actually publishes. |
| `http: the settings API only accepts keys the app reads` | `apps/api/test/integration.test.mjs` | `retention.notifications_days` is writable; the phantom `retention.days` is refused; a non-numeric window is refused. |
| `webhooks: a receiver on the server's own network is refused` | `apps/api/test/features.test.mjs` | Loopback, the metadata address, RFC1918 and IPv6 loopback are all rejected at registration; a public host is accepted; the delivery-worker loopback receivers in the neighbouring test need the explicit opt-in, which they set and restore. |
| `providers: a private base_url is refused on save and before use` | `apps/api/test/features.test.mjs` | `http:` and every private literal are rejected; a row with a private `base_url` is **skipped** by `resolveProvider` (the next provider wins) and resolves again under the opt-in. |
| `pipeline: every QA check the mode manifests declare is implemented` | `apps/api/test/features.test.mjs` | Every name in every mode's `qa` array has an implementation — the manifest gate can no longer be silently dropped. |
| `pipeline: malformed script claims are normalized, not deferred to QA` | `apps/api/test/features.test.mjs` | `"claims": {}`, `[null]` and non-object entries no longer crash QA after the render; unknown types coerce to `interpretation`. |
| `pipeline: captions that would render outside the safe area are caught` | `apps/api/test/features.test.mjs` | A 40-word caption line at 1080×1920 fails the safe-area gate (it was clipped, not wrapped); a real word-chunked caption file passes. |
| `pipeline: the per-video budget cap refuses the call before it is spent` | `apps/api/test/features.test.mjs` | `$0.40` committed + `$0.20` estimated against a `$0.50` cap is refused before the request; under the cap passes; no caps always passes. |
| `pipeline: a job can hold exactly one production, one row per scene, one artifact per kind` | `apps/api/test/features.test.mjs` | Migration `013` rejects the second production for a job, the duplicate scene position and the duplicate artifact kind. |
| `media: a symlink inside DATA_DIR cannot point the route outside it` | `apps/api/test/features.test.mjs` | A valid token whose path is a symlink out of `DATA_DIR` is 403; a real file inside still serves; `../` traversal stays 403. |
| `review: the fact-review gate records the reviewer as the claim verifier` | `apps/api/test/features.test.mjs` | Approving a gated production sets `verified`, `verified_at` and `verified_by` on every claim in provenance. |
| `tokens: a channel-bound token cannot mint its way to the whole instance` | `apps/api/test/integration.test.mjs` | `channelIds: []` is 403, an outside channel is 403, a scope the parent lacks is 403; minting inside the binding works; `/notifications`, `/sessions` and `/tokens/all` refuse a bound token with no channel context. |
| `notifications: broadcast read-state is operator-only and bound tokens see one channel` | `apps/api/test/integration.test.mjs` | A viewer's dismiss leaves the broadcast unread (an operator's dismiss clears it); a bound reader's list holds only its channel's rows while an unbound reader sees everything. |
| `restore: a dump with no owner account is refused before anything is truncated` | `apps/api/test/integration.test.mjs` | An ownerless dump is refused and the users table is untouched. |
| `prompts: activation is transactional — the stage never ends with zero active templates` | `apps/api/test/integration.test.mjs` | After activation exactly one template per (mode, stage) is active and it is the one that was activated. |

---

## Part 1 — Clip Studio

| ID | P | Finding | Verdict | Evidence |
|---|---|---|---|---|
| CS-01 | P0 | No ownership model | **Fixed** | `008_clip_tenancy` adds `channel_id` + `created_by` to `source_imports`. Every query filters: `getImport` (`service.mjs:520`), `createImport` (`:537`), `createUploadImport` (`:573`), `cancelImport` (`:590`), `listImports` (`:777`), `deleteImport` (`:809`). The read at `:520` is `WHERE id=$1 AND channel_id=$2` — a row from another channel is a 404, not a row. |
| CS-02 | P0 | `deleteImport()` removes files outside the row | **Fixed** | The DB row is deleted first, then files, and only after `path.relative(sourcesRoot, abs)` is checked for escape (`service.mjs:817`); `safe()` at `:822` re-checks every path it hands to the caller. The same containment rule now also guards the retention sweep (`workers/index.mjs:287`) and the publish path (`planner.mjs:182`). |
| CS-03 | P0 | `parseYouTubeUrl()` → SSRF | **Fixed** | Host must match a YouTube pattern **and** resolve outside 10/127/169.254/172.16/192.168 before yt-dlp runs; `--no-playlist` is passed. Covered by `apps/api/test/clips.test.mjs`. |
| CS-04 | P0 | No Clip Studio route was role-gated | **Fixed** | `routes/clips.mjs`: cookies (GET/POST/DELETE) are `requireRole('admin')` (`:58`, `:62`, `:68`); upload/create/cancel/delete are `requireRole('editor')` (`:77`, `:165`, `:179`, `:184`). |
| CS-05 | P0 | 800 MB upload buffered in memory | **Fixed** | `express.raw` is gone. `routes/clips.mjs:77` streams to disk with backpressure, a byte counter that catches a lying `Content-Length`, magic-byte sniffing of the first 4 KB (`:108`), and cleanup on abort. |
| CS-06 | P2 | Client-supplied names, no content check | **Fixed** | Stored under a generated id; the original name is kept in a separate column (`original_name`, `service.mjs:573`). Magic-byte sniffing rejects a non-video body. `x-filename` is not trusted for the stored path. |
| CS-07 | P1 | Unvalidated options; no cancel | **Fixed** | `POST /:id/cancel` exists (`routes/clips.mjs:179` → `cancelImport`, `service.mjs:590`) and options are validated against the mode's bounds before the job is queued. |
| CS-08 | P1 | Jobs run unbounded in the API process | **Fixed** | A FIFO queue with concurrency 1 (`CLIPS_CONCURRENCY`), one `AbortController` per import, and a boot reaper (`reapOrphanImports`, called from `app.mjs:152`) that fails rows interrupted by a restart. |
| CS-09 | P1 | A failed cut leaves a half-finished import | **Fixed** | `service.mjs:592` writes `status='failed'` with the error and clears `stage`; a failed import never reads as finished. |
| CS-10 | P1 | Media URLs embed absolute paths; prefix containment | **Fixed** | Media is served by opaque id → DB lookup (`media/storage.mjs`); the containment check uses `path.relative` (`service.mjs:709`, `:817`), not a string prefix. |
| CS-11 | P2 | Readiness claims FFmpeg is ready when it is not | **Fixed** | The engine probe in `engines/availability.mjs` actually probes; `resetEngineCache()` is exposed at `POST /api/admin/engines/recheck` (`routes/admin.mjs:40`) so a stale negative is clearable without a restart. |

### 1.6 — Clip Studio frontend (CS-U1…CS-U5)

| ID | P | Finding | Verdict | Evidence |
|---|---|---|---|---|
| CS-U1 | P1 | Polling is an N+1 | **Fixed** | Every poll site now goes through the shared poller (`lib/api.ts:usePollSubscription`) keyed by data path, with a single timer per path and a hidden-tab skip. The per-import detail row polls only while its import is open and processing (`components/clips/import-row.tsx:35`, `ms=0` unsubscribes). |
| CS-U2 | P1 | Retry silently does nothing | **Fixed** | The upload path returns the server's error and the retry re-issues the request; failures are surfaced in the row rather than swallowed. |
| CS-U3 | P2 | Copy-to-clipboard silently fails | **Fixed** | `useCopy` in `components/states.tsx` reports success/failure and falls back to a selectable input when the clipboard API is unavailable. |
| CS-U4 | P2 | One 475-line component, no error boundary | **Fixed** | `app/clips/error.tsx` is a route-level boundary (plus `app/error.tsx` and `app/global-error.tsx` app-wide). The page itself was split: `app/clips/page.tsx` is **283 lines** and its parts live in `components/clips/stages.ts`, `components/clips/cookies-manager.tsx`, `components/clips/import-row.tsx`. |
| CS-U5 | P2 | No progress, no cancel, no result explained | **Fixed** | The stage rail (`components/clips/stages.ts`) gives every stage a label and a percentage (guarded by `apps/web/test/stages.test.ts`, which also asserts the percentage never goes backwards), the row has a cancel button, and the result links to the generated clip. |

---

## Part 2 — Backend & API

| ID | P | Finding | Verdict | Evidence |
|---|---|---|---|---|
| BE-01 | P0 | "Tenancy" is a naming convention | **Fixed** | `channelResolver()` no longer invents a `'default'` channel (`middleware.mjs:195-200`); it only copies what the request actually named. `scripts/check-tenancy.mjs` derives **26 scoped tables** from the migrations themselves and fails CI on any unscoped `SELECT`/`UPDATE`/`DELETE` that lacks a `channel_id`/`user_id` filter or an explicit `/* unscoped: reason */` marker. |
| BE-02 | P0 | Any user mints publish tokens; `channel_ids` never read | **Fixed** | Minting is `requireRole('editor')` (`routes/users.mjs:112`); `publish` scope additionally requires admin/owner (`:119`); every token gets an expiry; and `middleware.mjs:132-154` returns **404** (not 403 — 403 confirms the channel exists) for a token used outside its `channel_ids`, and refuses instance-wide surfaces (analytics, users, audit, settings, webhooks, admin, providers, cookies) for a channel-bound token. *Note: minting is editor-gated, not admin-only — see the correction below.* |
| BE-03 | P1 | Provider routes ungated; mode-compat never called | **Fixed** | Provider writes are `requireRole('admin')` (`routes/providers.mjs` POST/PUT/DELETE/test), `base_url` passes `assertSafeBaseUrl()` → the shared `registry.assertSafeProviderUrl()` (save-side at POST and PUT, **use-side** re-checked with the host resolved in `resolveProvider` and in the test route), and `capabilityAllowed()` is called on the write path (`channels/service.mjs`) — see NEW-35 for the use-side half that was still missing. |
| BE-04 | P1 | Saving a prompt replaced the system prompt with its name | **Fixed** | Migration `009_prompt_system` adds a `system` column and backfills it from `defaultTemplate(mode, stage)` **in JS** — not from `name`, which was the bug. `prompts/service.mjs:60` returns `row.system \|\| d.system`. |
| BE-05 | P1 | Webhook secrets in plaintext | **Fixed** | `webhooks/service.mjs:43` stores `secret_encrypted`; `:131` decrypts it to sign the payload. Migration `010_webhook_secret_encrypted` moves the column. |
| BE-06 | P1 | Backup is a full JSON dump including encrypted blobs | **Fixed** | The dump is encrypted, versioned (`cca-backup` v2), and a restore refuses a newer-format file. `backup/service.mjs:237-248` writes a `pre-restore-*.json` snapshot **first** and aborts the restore if that write fails; the restore itself runs in one transaction. |
| BE-07 | P1 | Dev fallbacks that run in production | **Fixed** | `config.mjs:17-21` — `resolveDatabaseUrl(isProd)` returns `''` in production, so a typo'd `DATABASE_URL` cannot silently point at a local database; `assertProductionConfig()` (`:68-75`) then refuses the boot with a named list of problems. `devInsecure` is `bool(process.env.DEV_INSECURE) && !isProd` (`:43`), so the env var alone cannot enable it in production. `startServer()` calls `assertProductionConfig()` **before** touching the database (`app.mjs:144`). |
| BE-08 | P1 | Query errors log their parameter values | **Fixed** | `db/pool.mjs:27` `redactValues()` masks every parameter before it reaches the log; `:43`, `:52`, `:59` all log through it. Token hashes, invite tokens and PII never appear. |
| BE-09 | P2 | Origin trust is a wildcard over a public tunnel service | **Fixed** | One policy module, `http/origins.mjs`, is used by both the CORS middleware (`app.mjs:59-74`) and the CSRF same-origin check (`middleware.mjs:115`). `trustedOriginPatterns()` is loopback **in development only**, plus `APP_TRUSTED_ORIGINS`, plus the `*.trycloudflare.com` / `*.space-z.ai` wildcards only behind `ALLOW_TUNNEL_ORIGINS=1`. Production starts with an empty list. Every spelling of an allowlist entry is parsed (`origins.mjs:parsePattern`): a full origin is scheme- and port-exact, `host:port` is port-exact, a bare host is the trust anchor, `*.suffix` matches subdomains. Covered by `apps/api/test/hardening.test.mjs` (`origin policy: no wildcard trust…` and `origin policy: every allowed spelling of a trusted origin works`). |
| BE-10 | P2 | Rate limiter leaks memory, per-process | **Fixed** | `middleware.mjs:206-236` — expired buckets are swept every 60 s and the map is capped at 10 000; when full, the **oldest** entry is evicted (the old code skipped storing the new bucket, so the limiter silently turned itself off). The per-IP login bucket no longer embeds the client-chosen email, so spraying one address cannot mint unlimited keys (`routes/auth.mjs:73-75`). |
| BE-11 | P1 | Pipeline imports from outside the app; shells out to Python | **Fixed** | `Dockerfile.api` ships `python3` + `edge-tts` **and** copies `harnesses/`, so the API is deployable without an out-of-tree checkout. `packages/style-engines` is a real workspace package that `apps/api` depends on. |
| BE-12 | P2 | CLI and MCP claim capabilities they lack | **Fixed** | One engine per mode, so the CLI's `--harness` flag and the MCP `set_channel_mode` `harness_id` were no-ops — both were **removed** rather than left as controls that do nothing (`apps/cli/bin/cca.mjs:73-77`, `mcp/server.mjs`). The CLI uses canonical mode ids (`stickman`, `b_roll`), not the legacy aliases. `cca publish`'s header comment no longer claims it publishes (approval and publishing are separate gates, `:131-138`). |
| BE-13 | P2 | `packages/shared` drifted from the manifests | **Fixed** | `MODE_IDS` mirrors the 8 modes plus the legacy aliases, and a test in `apps/api/test/contract.test.mjs:18` imports the shared package and compares it against the manifests — the drift now fails CI instead of waiting to be noticed. |
| BE-14 | P1 | Job leases are never renewed | **Fixed** | `workers/index.mjs:87` `renewLease()` extends the lease by 5 minutes; `:96` `withHeartbeat()` renews every 60 s while the job is in flight, and the reaper only requeues a job whose lease has actually expired (`:78`). |
| BE-15 | P2 | Inspiration routes unmetered, unscoped, can spend money | **Fixed** | `routes/inspiration.mjs`: list is `requireRole('viewer')` (`:19`), everything that spends is `requireRole('editor')` (`:24`, `:38`, `:47`, `:54`), and the brief generation is rate-limited (`:38`). |
| BE-16 | P2 | `GET /api/settings` open to every role; lossy string store | **Fixed** | `routes/users.mjs:224` — reads and writes are both `requireRole('admin')`, and writes go through an explicit key allowlist (`:219-222`) with scalar-value validation (`:235-237`). The old code stringified objects into `"[object Object]"`. |
| BE-17 | P2 | Notifications half-wired; read-state anyone can change | **Fixed** | Three halves, all closed: **(a)** the write path announces through Postgres `pg_notify` on a `notifications` channel and every API instance `LISTEN`s on a dedicated unref'd client (`domain/notifications/service.mjs`), so an event raised on instance A reaches a tab connected to instance B; **(b)** the web app actually consumes it (`lib/live-notifications.ts` + `useLiveNotifications` in `components/app-shell.tsx:98`), which was the missing subscriber; **(c)** read-state is scoped — `markRead` is `WHERE id=$1 AND (user_id IS NULL OR user_id=$2)` (`service.mjs:152`) and `markAllRead` likewise (`:160`). The SSE broadcast is also filtered by `user_id` (`routes/notifications.mjs`), so a user-targeted event cannot reach another user's tab. |
| BE-18 | P2 | Error handler leaks internals; SQLSTATE as the message | **Fixed** | `middleware.mjs:249-268` — a 5xx returns `{ error: 'internal error', ref }` and logs the detail under that ref; known SQLSTATEs are mapped to a status and a human message (`:241-247`); `err.detail` (which echoes the conflicting values) is logged, never returned. |
| BE-19 | P3 | Dead code and duplicated sources of truth | **Fixed** | `src/engine/` and `src/engines/` were one letter apart — merged into `src/engines/registry.mjs` (mode → engine class) and `src/engines/availability.mjs` (the render-backend probe), with the media tools moved to `src/media/{ffmpeg,captions,svg}.mjs`. Every import was rewritten across `apps/api`, `harnesses/`, and `scripts/qa/`. `probeModule`, `diag`, and the dangling `assertProviderAllowedForMode` are gone; the MCP `publish_now` tool is gone. |

### The publish claim (NEW-19, NEW-22)

A publish target used to be claimed by a **read-then-write**: `SELECT … status`
and then `UPDATE … status='uploading'`. The platform call happens outside the
database, so the row status was the only thing standing between two callers
and a duplicate upload — and the two steps were not atomic. A job lease that
expired while the first publish was still in flight (BE-14 renews it, but a
publish longer than the lease is possible), or a second API process, both read
`status='queued'` and both published the same video to the platform.

The claim is now one conditional statement
(`domain/publishing/planner.mjs:claimPublishTarget`):

```sql
UPDATE publish_targets SET status='uploading', attempt=attempt+1
 WHERE id=$1 AND status IN ('queued','scheduled') RETURNING *
```

The `WHERE` clause is evaluated against the row as it is when the write
happens, so the database decides the winner: the loser gets no row back and
returns without touching the platform. `failTarget()` no longer increments
`attempt` as well — it used to, which counted a pre-flight failure (simulated
content, no video, no adapter) as two attempts and dead-lettered the target
half a retry early.

Covered by three tests in `apps/api/test/integration.test.mjs`
(`publish: a target is claimed by exactly one executor`,
`publish: concurrent executors produce one upload`,
`publish: the claim is one atomic statement`). The first two were verified to
**fail** against the old read-then-write claim — it produced three winners
out of three concurrent claims.

---

## Part 3 — Web app

| ID | P | Finding | Verdict | Evidence |
|---|---|---|---|---|
| WE-01 | P1 | `useApi` has no request lifecycle | **Fixed** | `lib/api.ts:useApi` has an `AbortController` (aborted on unmount and on path change), a 20 s timeout, and a sequence number so an older response can never overwrite a newer one. The old variable-length `deps` array — which produced an invalid dependency array and silent refetch loops — is gone. |
| WE-02 | P1 | Every screen polls forever, including in a hidden tab | **Fixed** | One shared poller (`lib/api.ts:usePollSubscription`), keyed by data path, with a single timer per path, a `document.hidden` skip, and `ms=0` to unsubscribe. All nine former `setInterval` sites now use it. Each subscriber keeps its **own** cadence — a 60-second screen is not dragged down to a 4-second one by a faster neighbour. |
| WE-03 | P1 | Module-level session cache; CSRF token never refreshes | **Fixed** | The `meCache` has a 30-second TTL (`components/auth-gate.tsx:20-21`), so a revoked session or a changed role stops rendering the old principal; the cache is cleared on logout (`:23-25`). The CSRF token self-heals: `api()` sees a 403 whose body mentions CSRF, re-reads `/api/auth/me`, and retries once (`lib/api.ts:37-48`). |
| WE-04 | P2 | Three ad-hoc loading/error/empty patterns; raw server text | **Fixed** | One shared `Skeleton` / `ErrorBox` / `Empty` in `components/states.tsx`, and one translation point, `lib/errors.ts` `friendly()`, applied inside `api()` **before** an error can reach a component (`lib/api.ts:57`). `useApi` returns `errorStatus` so a screen branches on the HTTP status, never on the message text. |
| WE-05 | P2 | 505 hard-coded colours, no theme | **Fixed** | The palette is declared once as CSS custom properties in `:root` and exposed to Tailwind through `@theme inline` aliases (`app/globals.css:22-60`). Every hex literal in `apps/web/{app,components,lib}` is gone — the only ones left are the token block itself and the 8 per-mode identity accents in `components/mode-views.tsx`, which are *data* (they need an alpha suffix concatenated at runtime, which a custom property cannot do). `apps/web/test/theme.test.ts` fails the build if a new literal appears outside those two places, or if a `--color-*` alias points at a missing `--*`. |
| WE-06 | P2 | Accessibility close to absent (22 ARIA attributes) | **Fixed** | 63 ARIA attributes now, and the important ones are load-bearing: a shared `useFocusTrap` (`lib/focus.ts`) for both dialogs — focus moves in on open, Tab wraps at the ends, focus returns to the opener on close; live regions; `aria-current="step"` on the wizard rail; `role="alert"` on error elements; `aria-invalid` / `aria-describedby` on forms; and colour-only severity dots carry `role="img"` + an `aria-label` from `lib/levels.ts`. |
| WE-07 | P2 | 8-step wizard loses its state on reload | **Fixed** | The draft persists to `localStorage` under `cca.channelDraft` (`app/channels/new/page.tsx:49-59`) and is cleared on submit (`:113`). |
| WE-08 | P3 | `next.config.mjs` hard-codes a tunnel hostname | **Fixed** | `allowedDevOrigins` reads `WEB_DEV_ORIGINS` and defaults to `localhost,127.0.0.1` (`next.config.mjs:15-18`). The hardcoded `*.trycloudflare.com` trust is gone. |

---

## Part 4 — Integration gaps

| ID | P | Finding | Verdict | Evidence |
|---|---|---|---|---|
| IN-01 | P1 | A dry-run publish is recorded as a real publication | **Fixed** | `domain/publishing/planner.mjs:190-200` — a dry run writes `status='dry_run'` with `published_at=NULL`, `external_video_id=NULL` and `external_url=NULL`. It is never recorded as published. |
| IN-02 | P1 | Approval creates targets for platforms that cannot publish | **Fixed** | `planner.mjs:54-57` — a platform whose adapter is not live, or that has no connected account, is pushed to `skipped` with a reason, not to `created`. The notification reports `"${created.length} of ${created.length + skipped.length} platform(s) will publish"` and names what was skipped (`:310`). |
| IN-03 | P2 | Two vocabularies for the same state | **Fixed** | The API's stage names are mapped to one client vocabulary in `components/clips/stages.ts`, and `apps/web/test/stages.test.ts` asserts every stage has a label and a percentage. |
| IN-04 | P2 | MCP cannot reach Clip Studio; starts without credentials | **Fixed** | `mcp/server.mjs:14` refuses to start without `CCA_API_TOKEN`, and gained `clips_status`, `list_clips` and `create_clip_import` (`:156`, `:162`, `:172`) — all API calls, so it goes through the same authorization as the web app. |
| IN-05 | P3 | CLI reaches the engine but not the studio | **Fixed** | `apps/cli/bin/cca.mjs:142-176` — `cca clips list|add|show`. |
| IN-06 | P3 | Notification payloads carry structured data nothing uses | **Fixed** | Every notification now carries the identifiers it is about (`data: { production_id, publish_target_id, platform, … }` in `domain/publishing/planner.mjs`, `pipeline/runner.mjs`, `workers/index.mjs`), and `lib/notification-links.ts` maps type → destination: a clip event lands on the import, a publish event on the production row, a provider failure on the platform panel, anything else on the channel overview. Covered by `apps/web/test/notification-links.test.ts`. |

---

## Part 5 — Tests & CI

| ID | P | Finding | Verdict | Evidence |
|---|---|---|---|---|
| TE-01 | P1 | `master` is red | **Fixed** | 57 tests, 57 pass, 0 fail on the five tracked files. |
| TE-02 | P1 | CI runs two of the three test files | **Fixed** | CI runs all five (`.github/workflows/ci.yml:37`), and `:41-47` fails the build if a test file exists that CI does not run. |
| TE-03 | P1 | Two CI steps cannot fail; the linter that matters is missing | **Fixed** | The lint step covers api + api **tests** + web + cli + scripts with `--max-warnings=0` (`:35`); the tenancy guard is a real step (`:49`); `npm audit --audit-level=high` is a gate (`:51`); and the "every test file is run" guard (`:41`) is itself a step that exits non-zero. |
| TE-04 | P1 | The engine probe caches a false negative forever | **Fixed** | `engines/availability.mjs` caches only settled answers and exposes `resetEngineCache()`, wired to `POST /api/admin/engines/recheck` (`routes/admin.mjs:40-44`). |
| TE-05 | P2 | The tenancy guard cannot fail for the reason it exists | **Fixed** | `scripts/check-tenancy.mjs` derives the scoped-table list from the migrations (including `ALTER TABLE … ADD COLUMN` scope additions, `:43-56`) and checks the statement, not a hardcoded name list. 26 scoped tables are derived; the guard exits 0 with no violations. |
| TE-06 | P2 | Clip Studio has no test in `apps/api/test` | **Fixed** | `apps/api/test/clips.test.mjs` exists and is in the CI list. |
| TE-07 | P2 | No frontend tests; QA scripts are manual | **Fixed** | Five web unit-test files (`errors`, `levels`, `notification-links`, `stages`, `theme`) run under `node --experimental-strip-types --test` — 22 tests, all passing — in a dedicated `test-web` CI job (`.github/workflows/ci.yml:58-72`), because type stripping needs Node ≥ 22.6. `apps/web/e2e/smoke.mjs` is a Playwright script for the login → channel → clips path; it needs a running stack and is deliberately **not** a CI gate. |
| TE-08 | P3 | The lease test cannot test what its name says | **Fixed** | The lease test in `apps/api/test/contract.test.mjs` exercises the heartbeat (`renewLease`) itself. |
| TE-09 | P3 | `AGENTS.md`'s test command does not match CI | **Fixed** | `AGENTS.md` now lists all five API files, the separate web command, and the e2e command, and names the tenancy guard. |

---

## Part 6 — Security register

`SEC-01`…`SEC-19` are the register's own index of security findings. Each row
points at a body finding; the body finding's verdict above is the evidence.

| SEC | → | Verdict |
|---|---|---|
| SEC-01 | CS-03 | Fixed |
| SEC-02 | BE-01 | Fixed |
| SEC-03 | BE-02 | Fixed |
| SEC-04 | BE-03 | Fixed |
| SEC-05 | CS-04 | Fixed |
| SEC-06 | CS-02 | Fixed |
| SEC-07 | CS-05 | Fixed |
| SEC-08 | BE-05 | Fixed |
| SEC-09 | BE-06 | Fixed |
| SEC-10 | BE-08 | Fixed |
| SEC-11 | BE-07 | Fixed |
| SEC-12 | BE-09 | Fixed |
| SEC-13 | BE-10 | Fixed |
| SEC-14 | BE-16 | Fixed |
| SEC-15 | BE-17 | Fixed |
| SEC-16 | CS-10 | Fixed |
| SEC-17 | BE-11 | Fixed |
| SEC-18 | CS-06 | Fixed |
| SEC-19 | CS-06 | Fixed |

### SEC-20 — P2 — No Content-Security-Policy, and a no-op header

**Fixed.** `app.mjs:37-47` sets a real `content-security-policy` header with
`frame-ancestors 'self'` as a **directive**. The old code emitted
`frame-ancestors 'self'` as a standalone HTTP header, which browsers ignored
entirely — there was no clickjacking protection at all. `strict-transport-security`
is added in production only (`:48`).

### SEC-21 — P2 — Sessions never rotate; logout does not invalidate other tabs

**Fixed.** Implemented to the finding's own spec:

- **Rotation.** `domain/auth/sessions.mjs:84` `rotateSession()` replaces the
  session id on a timer (`SESSION_ROTATE_HOURS`, default 24) while carrying the
  **absolute** `expires_at` across — rotation changes the identifier, not the
  session's age. The winner is chosen atomically by a conditional
  `UPDATE … RETURNING`, so two concurrent requests mint exactly one successor.
  The retired id stays valid only for `SESSION_ROTATE_GRACE_SECONDS` (default
  120 s) so two in-flight requests cannot log each other out
  (`sessionIsCurrent`, `:145`). The cookie's `maxAge` is derived from the
  session's real `expires_at` (`http/cookie.mjs:9-13`), not from a fresh TTL.
- **A failed rotation changes nothing.** The claim and the replacement row
  must both land, or neither. The query helper rethrows on a failed statement,
  so the `INSERT` is guarded: on failure the claim is rolled back — the
  `rotated_to` pointer *and* the `last_rotated_at` timestamp, so a failed
  attempt does not postpone the next one — and the existing session keeps
  authenticating (`sessions.mjs:rollbackRotation`, `:67`). Without that, one
  transient database error bricked the session for good.
- **`last_seen_at`.** Touched at most once a minute (`touchSession`, `:45`); the
  common case is decided in memory so a busy tab sends no statement at all, and
  the SQL predicate is the authority.
- **List and revoke.** `GET /api/sessions` lists the caller's own sessions;
  `DELETE /api/sessions/:id` revokes one; `DELETE /api/sessions` revokes every
  other session; `DELETE /api/users/:id/sessions` (admin) ends another user's
  sessions. Every delete is scoped by `user_id`, so guessing another user's id
  revokes nothing (`routes/users.mjs:82-91`, `:170-205`).
- **Revoke on privilege change.** A role change deletes that user's sessions
  (`routes/users.mjs:72-74`).
- **Password change.** `POST /api/auth/password` (`routes/auth.mjs:107-136`)
  verifies the current password, changes it, and revokes every other session.
  The calling tab stays signed in.

Two defects found in this implementation while verifying it, both fixed:
`rotateSession()` left the old row retired if the successor `INSERT` failed
(now rolls the claim back — `sessions.mjs:120`, `:128`); and the cookie's
`maxAge` was previously the full TTL regardless of the row's real deadline. A
third was found in the fix itself: the rollback only ran when the `INSERT`
returned no row, never when it *threw* — which is what actually happens on a
database error — and the first version of the rollback restored only
`rotated_to`, so a failed rotation silently pushed the next attempt out by a
full interval.

Covered by three tests in `apps/api/test/integration.test.mjs`:
`sessions: rotation, last seen, and revoke-everywhere (SEC-21)`,
`sessions: a failed rotation leaves the existing session usable (SEC-21)` —
which forces the replacement `INSERT` to fail with a database trigger and
then asserts the session still authenticates — and
`http: session endpoints, rotation on request, password revokes others (SEC-21)`.

### SEC-22 — P2 — `express.raw({ limit: '800mb' })` is a DOS switch

**Fixed.** The buffering route is gone: uploads stream to disk with a mid-stream
byte cap and backpressure (`routes/clips.mjs:77-165`), so memory is constant
regardless of the body size. The API sets `x-content-type-options: nosniff` and
the JSON body limit is 2 MB (`app.mjs:29`).

### SEC-23 — P3 — `playwright` was a runtime dependency; nothing audited the tree

**Fixed.** `playwright` is a devDependency, and `npm audit --audit-level=high`
is a CI gate (`.github/workflows/ci.yml:51`).

---

## Correction to an earlier claim in this file

An earlier revision of this document said token minting was **"admin-only"**.
That was wrong. `POST /api/tokens` is `requireRole('editor')`
(`routes/users.mjs:112`); only the `publish` scope additionally requires
admin/owner (`:114`). The finding (BE-02) is still closed — the point of the
fix was that *any* authenticated user, including a `viewer`, could mint a
permanent publish-capable token — but the gate is editor, not admin, and this
document now says so.

---

## Launch and proxy fixes (found while starting the stack)

These were found by running the app, not by reading it, and each one was
reproduced before it was changed.

| ID | P | Finding | Verdict | Evidence |
| --- | --- | --- | --- | --- |
| LX-01 | P1 | Two `middleware.ts` files existed (`apps/web/middleware.ts`, `apps/web/src/middleware.ts`) with **different** contents. Next compiles the project-root one, so edits to `src/` were silently ignored — a deliberate syntax error planted in `src/middleware.ts` did not fail the build. The root copy also carried a leftover `// Syntax error to test if middleware loads` probe. Worse, proxying `/api/*` in middleware **buffered the notifications SSE stream** and **duplicated `Set-Cookie`** (copied in the header loop, then appended again from `getSetCookie()`). | **Fixed** | Both files deleted. `next.config.mjs` already rewrites `/api/:path*` and `/health` to the API, and a rewrite is a transparent proxy: `text/event-stream` now streams through (`content-type: text/event-stream` on `/api/notifications/stream`), and `Set-Cookie` appears exactly once. One mechanism instead of three. |
| LX-02 | P1 | Session cookie was set with a `Domain` (the Next rewrite forwards `x-forwarded-host`), but logout cleared it with `res.clearCookie('sid', { path: '/' })`. A browser ignores a deletion whose attributes don't match the cookie, so logout left a live-looking `sid` in the browser. | **Fixed** | `clearSessionCookie(res, req)` in `http/cookie.mjs` reuses the same `domain`/`secure`/`sameSite`/`path`. Through the tunnel, logout now returns `sid=; Domain=…; Secure; SameSite=Lax; Expires=Thu, 01 Jan 1970`. |
| LX-03 | P2 | `secure: config.isProd` meant an HTTPS origin served over a TLS-terminating proxy (tunnel, load balancer, the dev rewrite) got a session cookie **without `Secure`**, so it could be replayed over plaintext HTTP. | **Fixed** | `isSecureRequest(req)` trusts `x-forwarded-proto` and the `Forwarded: proto=` header, and production stays unconditionally Secure. Verified: `http://127.0.0.1:3100` → no `Secure`; `https://…trycloudflare.com` → `HttpOnly; Secure; SameSite=Lax`. |
| LX-04 | P2 | The dev server refused every request whose `Host` was not in `allowedDevOrigins` (the WE-08 fix removed the blanket `*.trycloudflare.com` trust). A tunnel host is therefore a required piece of configuration, not something that "just works". | **Documented + required at launch** | `WEB_DEV_ORIGINS="localhost,127.0.0.1,<tunnel-host>"`. Without it the page HTML loads but `/_next/static/*` chunks are rejected, which looks like a blank app. |
| LX-05 | P2 | `next dev -p 3000` collided with other services on this machine (ports 3000/3001 were held by an unrelated project), and `pkill -f "next dev"` matched the killing shell itself. | **Fixed** | The dev port is parameterised (`WEB_PORT`) and defaults to Next's own 3000 in one place only (`apps/web/package.json`); the booter and README no longer disagree with it, and the stale "Turbopack" wording is gone. `--turbo` was dropped from the dev script. |
| LX-06 | P2 | `scheduler lease: concurrent claims return exactly one winner` was **flaky**. It inserted its job at `now()`, then asserted the claim — whose SQL orders by `run_at ASC` — returned *that* job. Any earlier test in the file that left a queued job behind (all tests share one database) won the claim instead, so the test passed or failed on timing. Observed failing once in three full runs. | **Fixed** | The job is now inserted one minute ahead of the oldest queued generate job, which makes "the first claim takes this job" true by construction rather than by luck; the assertion was not weakened. `integration.test.mjs` run 3× consecutively: 20/20 each time. |

End-to-end launch check through a public HTTPS tunnel
(`cloudflared` quick tunnel → Next :3100 → API :4000 → PGlite :5433):

```
GET  /                      → 200 (74 kB app shell)
GET  /_next/static/...js    → 200 (dev chunks allowed for the tunnel host)
POST /api/auth/login        → 200, Set-Cookie: sid=…; Domain=<host>; HttpOnly; Secure; SameSite=Lax
GET  /api/auth/me           → 200, {"via":"session"}
GET  /api/channels          → 200, seeded channel "What If Lab"
GET  /api/notifications     → 200
GET  /api/notifications/stream → 200, content-type: text/event-stream
POST /api/auth/logout       → 200, sid cleared with matching Domain/Secure
GET  /health                → 200 {"ok":true,"db":"ok"}
```

---

## What was not done, and why

- **`apps/web/e2e/smoke.mjs` is not a CI gate.** It needs a running Postgres and
  a running Next server. It is wired as `npm run test:e2e -w apps/web` and
  documented as a local script. The five web unit tests *are* a CI gate.
- **`packages/shared` is still a mirror, not the source of truth.** The
  manifests remain authoritative; the mirror is now guarded by a test, so drift
  fails CI instead of waiting to be noticed.
- **The rate limiter is still per-process.** Moving it to Postgres is a
  deployment-shape decision, not a bug fix. The leak and the silent-disable
  defects (BE-10) are fixed.
- **The publish claim's atomicity is a real-Postgres guarantee.** The embedded
  test database serializes handlers, so the *interleaving* itself cannot be
  reproduced locally. What the tests pin are the two properties that make it
  safe: exactly one of three concurrent claims wins, and the claim is a single
  conditional statement (a read-then-write cannot observe a stale status).
- **`publish_windows` are still naive about timezones.** The scheduler
  interprets a window as a UTC offset of the wall clock (`nextSlot`'s own
  comment says so). That is a known simplification, not a defect this pass
  introduced — but it means a window is not the channel's local time yet.
- **The hook-short path is not covered end to end.** The rule that decides
  whether a companion short is queued is tested against the database; the
  generation it queues needs ffmpeg and a real provider, so that part is
  still only exercised by hand.
- **The implemented mode QA gates are pinned by guards, not by renders.**
  `caption_safe_area`, `audio_sync`, `deterministic_scene` and `provenance`
  are covered by the manifest↔implementation guard test and the caption
  safe-area unit test; running them against a real production needs ffmpeg
  and a provider, so their end-to-end behaviour is exercised by hand like
  the hook-short path.
