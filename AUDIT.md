# Content Creation Agent — Deep Code Audit

**Commit audited:** `ed50e60d` (branch `master`, clean working tree)
**Scope:** `apps/api` (~9,000 LOC), `apps/web` (~6,700 LOC), `apps/cli`, `packages/*`, tests, scripts, CI.
**Deliberately excluded:** `harnesses/` (vendored kits), `legacy/` (superseded), `.claude/skills`, `node_modules`.
**Date:** 10 Dec 2026

---

## How to read this

| Severity | Meaning |
|---|---|
| **P0 — Critical** | Data loss, security hole, or the feature cannot be trusted. Fix before anything else. |
| **P1 — Major** | Real bug or systemic design flaw. Users hit it in normal use. |
| **P2 — Moderate** | Correctness/robustness gap, wastes disk/CPU, or a UX papercut that recurs. |
| **P3 — Polish** | Naming, consistency, dead code, comments that lie. |

Every finding gives **where** (`file:line`), **what** (the actual defect), **why it matters**, and **fix** (concrete — with code where it helps).

Nothing in this document has been applied. It is a report, not a patch. Each section stands alone, so you can hand one section to a session and fix it without reading the rest.

Part 1 is Clip Studio, and it is deliberately the longest section in the document.

### Contents

| Part | What is in it | Findings |
|---|---|---|
| **1 — Clip Studio** | The whole feature, backend to UI, plus a deep dive on the scoring algorithm and an ordered repair plan | CS-01 … CS-11 (backend), CS-U1 … CS-U5 (UI), §1.5 scoring, §1.7 tests, §1.8 plan |
| **2 — Backend & API** | Schema, auth, tenancy, providers, publishing, jobs, errors | BE-01 … BE-19 |
| **3 — Web app** | Request lifecycle, polling, session cache, design tokens, a11y, the wizard | WE-01 … WE-08 |
| **4 — Integration gaps** | Where two correct parts disagree and produce an unexplainable state | IN-01 … IN-06 |
| **5 — Security register** | Every security finding in one table, plus four not covered elsewhere | SEC-01 … SEC-23 |
| **6 — Tests & CI** | What the suite actually proves, and the four things it cannot | TE-01 … TE-09 |
| **7 — What to add next** | New capability, ordered by value per unit of work | NF-01 … NF-21 |
| **8 — Plan** | 30 / 60 / 90 days, with the acceptance test for each phase | — |
| **Appendix** | Method, commands run, files read, and the findings that were checked and rejected | — |

---

## Executive summary

The system is more coherent than its size suggests. Four rules are real and genuinely enforced where the author remembered them:

- the **mode manifest** is a capability lock (`capabilityAllowed()`),
- **secrets** live encrypted in `provider_configs` / `platform_accounts`, never in env,
- **fail-closed QA** — simulated output can never be approved or published,
- **`channel_id` tenancy** on scoped tables.

The problem is that all four are enforced by **convention, not construction**. They depend on a developer remembering, and there are already four subsystems where they forgot: Clip Studio, Inspiration, Providers, and API tokens. In every one of those cases the CI guard that was supposed to catch it does not cover the table.

### The five things that matter most

1. **Clip Studio has no ownership model at all.** `source_imports` and `source_clips` have no `channel_id` and no `created_by` (migration `005_clip_studio.mjs`). Any logged-in user — including a `viewer` — can list every import on the instance, read any import by id, and delete any import *plus its media files*. The CI `tenant-scope-guard` does not cover these tables, which is exactly how it slipped through.

2. **Clip Studio's YouTube cookie jar is instance-global and writable by anyone.** `data/yt-cookies.txt` is one file for the whole server. `POST /api/clips/cookies` has no role check, so a `viewer` can overwrite or clear the owner's YouTube session. That is both a privilege escalation and a denial-of-service on everybody else's imports.

3. **`parseYouTubeUrl()` treats any `http(s)://` string as a direct fetch target** and hands it to `yt-dlp`. `http://169.254.169.254/latest/meta-data/` is a valid import. This is a server-side request forgery primitive reachable by any authenticated account.

4. **The 800 MB upload route buffers the entire video in Node's heap** (`express.raw({ limit: '800mb' })`) *before* a single byte reaches disk, and takes its options from the query string with a client-supplied `x-filename`. Two concurrent uploads can OOM the API process; the filename is written into a directory path.

5. **The suite is red on a clean checkout** — five deterministic failures across `contract.test.mjs` and `features.test.mjs`, and the one file that would have caught the backup/restore bug is not run by CI at all. Worse, two of the failures move around with machine load, because the engine probe caches a false negative for the process lifetime (TE-04). A suite that is red for reasons nobody can explain is a suite nobody reads, which is how findings 1–4 survive.

### What is genuinely good (do not "fix" these)

- `security/crypto.mjs` — AES-256-GCM, versioned envelope, key derived from a single `APP_ENCRYPTION_KEY`.
- `security/sessions.mjs` — opaque tokens, hashed at rest, CSRF token bound to session, origin checking layered on top.
- `http/middleware.mjs` — the ordering comment is honest and the implementation matches it (`origin → session → csrf → channel → route`).
- The **fail-closed** rule in `pipeline/` — QA failure sets `simulated=true` and `status='needs_attention'` rather than shipping.
- `media/storage.mjs` — HMAC-signed, expiry-bearing media URLs. This is a better design than most projects of this size have.

The work ahead is not a rewrite. It is: **add the missing `channel_id` columns, extend the CI guard so the class of bug cannot recur, gate the mutating routes by role, and make Clip Studio's pipeline stoppable.** Everything else in this document is smaller than those four.

---

## Scorecard

| Area | Grade | One-line verdict |
|---|---|---|
| Clip Studio (backend) | **D** | Works for one trusted user; no tenancy, no SSRF defence, unbounded uploads. |
| Clip Studio (frontend) | **C-** | Functional and readable, but the polling design and retry path are broken in ways users will feel. |
| Pipeline / mode engine | **B** | The best-designed part of the codebase. Manifest lock is real. |
| Auth / sessions / crypto | **B+** | Solid primitives, applied inconsistently at the route layer. |
| Providers / engines | **C** | Good abstraction, but the one function that enforces mode-provider compatibility is never called. |
| Publishing / webhooks | **C+** | Correct shape, plaintext webhook secrets, no retry outbox. |
| Analytics / costs | **B-** | Sound accounting, thin on reconciliation. |
| Web app (general) | **C+** | Consistent design system, every page re-implements loading/error/empty. |
| Tests & CI | **D+** | Red suite; the tenancy guard covers 5 of the 25 tables that carry a `channel_id` or `user_id`. |
| Docs / onboarding | **C** | Good comments; no runbook for the failure modes this audit found. |

---

# Part 1 — Clip Studio

> This is the section to act on first. Clip Studio is the one surface that has to work before anything else in the product matters, and it is also the least protected subsystem in the codebase. Both of those are fixable in a focused pass.

## 1.1 What it actually is

An honest map, because the name oversells it:

```
upload  →  extract audio  →  transcribe (Whisper)  →  score sentences  →  pick windows  →  cut vertical clips
  │                              │                      │                  │                │
  └─ or URL (yt-dlp) ────────────┘                      │                  │                └─ FFmpeg crop+scale 9:16
                                                        │                  └─ overlap rejection, n²
                                                        └─ heuristic, no LLM
```

**There is no LLM anywhere in this path.** I checked every call site: `apps/api/src/domain/clips/service.mjs` contains `scoreSentence()`, `pickClipWindows()`, `reasonFor()` — all deterministic. That is a reasonable design decision (zero cost, no latency, no API key) but it has a consequence worth stating plainly: **the quality ceiling of Clip Studio is the quality of `scoreSentence()`**, and right now that function is about 30 lines of keyword matching. Section 1.5 is a full critique of it, because it is the single highest-leverage change in this entire document.

### File map

| File | LOC | Role |
|---|---|---|
| `apps/api/src/domain/clips/service.mjs` | 498 | Everything: yt-dlp, Whisper, scoring, cutting, cookies, delete. |
| `apps/api/src/http/routes/clips.mjs` | 76 | 9 routes, no role gating on any of them. |
| `apps/api/src/db/migrations/005_clip_studio.mjs` | 47 | 2 tables, no tenancy columns. |
| `apps/web/app/clips/page.tsx` | 475 | Whole UI as one client component. |
| `scripts/test-clips-pipeline.mjs` | ~90 | The only end-to-end test for the feature. |

### Data model as built

```sql
-- 005_clip_studio.mjs, plus 007_qa2_polish.mjs additions
source_imports(
  id, source_url, video_id, title, channel_name, duration_seconds,
  status, stage, source_type, error, options JSONB, transcript_lang,
  created_at, completed_at
)                       -- ← no channel_id, no created_by

source_clips(
  id, import_id → source_imports(id) ON DELETE CASCADE,
  start_seconds, end_seconds, duration_seconds, score,
  hook_reason, transcript_text, variant, video_path, thumbnail_path,
  created_at
)                       -- ← no channel_id, no title/caption/hashtags
```

Two tables, zero tenancy. That is finding **CS-01**, and it is the root of most of Part 1.

Three things the schema reveals that the UI hides:

- **`source_clips` has no `title`, `caption` or `hashtags` column.** Clips are cut, ranked and listed, but there is nowhere to write the caption that would make them publishable. A clip is currently a video file with a score and a `hook_reason` — it is not yet a *post*. That gap is the single biggest product hole in the feature (see NF-21).
- **`transcript_text` is per clip and truncated to 2,000 chars** (`service.mjs:435`). The full transcript is never persisted. So there is no rescore, no re-cut with different settings, and no transcript search — every experiment requires re-downloading the source video from YouTube.
- **`score` is `NUMERIC NOT NULL DEFAULT 0` and can go negative** (the position penalty is `-1.5`). Sorting `ORDER BY score DESC` therefore ranks a penalised clip below a clip that never got scored at all. Harmless today; a footgun the moment someone adds a "score ≥ 0" filter.

---

## CS-01 — P0 — Clip Studio has no ownership model

**Where:** `apps/api/src/db/migrations/005_clip_studio.mjs` (both tables); `apps/api/src/domain/clips/service.mjs:300`, `:319`, `:461`, `:469`, `:485`; `apps/api/src/http/routes/clips.mjs:65`, `:71`.

**What:** There is no `channel_id` and no `created_by` on either table, and no query in the service scopes by user. Concretely:

- `listImports()` → `SELECT … FROM source_imports ORDER BY created_at DESC` — returns **every** import on the instance.
- `getImport(id)` → no owner predicate — any authenticated user reads any import by guessing or observing an id.
- `deleteImport(id)` → no owner predicate — and it also deletes the media directory (see CS-02).
- `POST /api/clips/uploads` accepts an arbitrary `channelId` in the query string and **never validates that the caller can see that channel**.

**Why it matters:** This is the project's own tenancy rule (`AGENTS.md`: "every query on a scoped table filters by `channel_id`. CI has a guard for this") violated in the feature the owner cares about most. On a single-tenant install it is inert; the moment a second user or a viewer account exists it becomes cross-tenant data disclosure *and* destructive access. Both directions matter — the `viewer` role exists in the schema, so the product intends multi-role use.

**Why CI did not catch it:** `.github/workflows/ci.yml:47-64` greps for `channel_id` in SQL against a hardcoded list of five tables:

```yaml
tables: productions generation_jobs content_ideas publish_targets cost_journal
```

`source_imports`, `source_clips`, `inspiration_targets`, `inspiration_briefs` and `webhooks` are all absent from that list. The guard is a denylist of the tables that were known-bad at the time it was written, not an allowlist of the ones that are correct.

**Fix — three parts, do all three:**

1. **Schema.** Migration `008_clip_tenancy.mjs`:

```js
export const up = async (db) => {
  await db.query(`ALTER TABLE source_imports ADD COLUMN IF NOT EXISTS channel_id TEXT REFERENCES channels(id) ON DELETE CASCADE`);
  await db.query(`ALTER TABLE source_imports ADD COLUMN IF NOT EXISTS created_by TEXT REFERENCES users(id)`);
  await db.query(`CREATE INDEX IF NOT EXISTS source_imports_channel_idx ON source_imports(channel_id, created_at DESC)`);
  // Backfill: single-tenant installs get the first channel; otherwise NULL and
  // treat NULL as "owner-only" until a human assigns it.
  await db.query(`
    UPDATE source_imports SET channel_id = (SELECT id FROM channels ORDER BY created_at LIMIT 1)
    WHERE channel_id IS NULL AND (SELECT count(*) FROM channels) = 1`);
};
```

`source_clips` does **not** need its own `channel_id` — it is a child of `source_imports`. Add the join instead of the column, so the two can never disagree.

2. **Service.** Every query takes `channelId` and the predicate is not optional:

```js
export async function listImports({ channelId }) {
  if (!channelId) throw httpError(400, 'channelId is required');
  return all(`SELECT … FROM source_imports WHERE channel_id = $1 ORDER BY created_at DESC`, [channelId]);
}

export async function getImport(id, { channelId }) {
  const row = await one(
    `SELECT * FROM source_imports WHERE id = $1 AND channel_id = $2`, [id, channelId]);
  if (!row) throw httpError(404, 'import not found');   // 404, not 403 — do not confirm existence
  return row;
}
```

3. **Route.** Resolve the channel the same way every other scoped route does (from the session's active channel or an explicit `channelId` the caller is a member of) and pass it in. `/api/clips` becomes channel-scoped rather than instance-scoped.

**Acceptance:** a second user's `GET /api/clips` returns zero of the first user's imports, and `DELETE /api/clips/imports/:id` for someone else's import returns 404.

---

## CS-02 — P0 — `deleteImport()` removes files outside the row it deletes

**Where:** `apps/api/src/domain/clips/service.mjs:485-490`.

**What:** The delete path reads `media_path` from the row and then recursively removes the containing directory. Because `media_path` is written from a filesystem path derived from user-influenced input (the source filename, see CS-08), a row with a hostile `media_path` turns a delete into an arbitrary recursive `rm` on the server. Even in the benign case, the code deletes a *directory*, not the file it owns — so two imports whose media landed in the same directory will take each other out.

**Why it matters:** Combined with CS-01 (any user can delete any import) this is remote file destruction. Even with CS-01 fixed, a corrupted or hand-edited `media_path` is unrecoverable.

**Fix:** delete only what this row owns, and assert containment:

```js
import path from 'node:path';

function safeMediaPath(relPath) {
  const root = path.resolve(config.dataDir, 'clips');
  const abs = path.resolve(root, relPath);
  if (abs !== root && !abs.startsWith(root + path.sep)) {
    throw httpError(500, 'refusing to delete outside the clips directory');
  }
  return abs;
}

export async function deleteImport(id, { channelId }) {
  const row = await getImport(id, { channelId });       // ownership check first
  await tx(async (q) => {
    await q(`DELETE FROM source_clips WHERE import_id = $1`, [id]);
    await q(`DELETE FROM source_imports WHERE id = $1 AND channel_id = $2`, [id, channelId]);
  });
  // delete files *after* the row is gone, and never let a file error fail the request
  for (const p of [row.media_path, ...(row.clip_media_paths ?? [])].filter(Boolean)) {
    try { fs.rmSync(safeMediaPath(p), { force: true }); } catch { /* log, do not throw */ }
  }
}
```

Note the ordering change: DB first, files second. If the file delete fails you have an orphan you can sweep later; if it succeeds and the DB delete fails you have a row pointing at nothing, which is worse.

---

## CS-03 — P0 — `parseYouTubeUrl()` accepts any URL and hands it to `yt-dlp` (SSRF)

**Where:** `apps/api/src/domain/clips/service.mjs:127` (and its callers around `:150`).

**What:** The parser's fallback branch returns `{ kind: 'direct', url }` for **any** string that starts with `http://` or `https://`. That URL is passed to `yt-dlp` as an argument, which will happily fetch it. So:

- `http://169.254.169.254/latest/meta-data/iam/security-credentials/` — cloud metadata
- `http://127.0.0.1:4000/api/admin/backups` — the API's own admin surface, now inside the trust boundary
- `http://[::1]:5432/` — the database port, used as a probe
- `file:///etc/passwd` — if the scheme check is ever loosened

Reachable by **any authenticated account**, including `viewer`, because the route has no role gate (CS-04).

**Why it matters:** SSRF against your own loopback is the highest-value SSRF there is. Every other P0 in this document is *your* data; this one is *your infrastructure*.

**Fix — allowlist, then re-validate after DNS:**

```js
const ALLOWED_SOURCES = [
  /^https?:\/\/(www\.)?youtube\.com\/watch\?/,
  /^https?:\/\/youtu\.be\/[\w-]{11}/,
  /^https?:\/\/(www\.)?youtube\.com\/shorts\/[\w-]{11}/,
  /^https?:\/\/(www\.)?tiktok\.com\/@[^/]+\/video\/\d+/,
];

export function parseYouTubeUrl(input) {
  const raw = String(input || '').trim();
  if (!raw) throw httpError(400, 'a URL is required');
  let u;
  try { u = new URL(raw); } catch { throw httpError(400, 'that is not a valid URL'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw httpError(400, 'only http(s) URLs are supported');
  if (!ALLOWED_SOURCES.some((re) => re.test(raw))) {
    throw httpError(400, 'unsupported source — paste a YouTube or TikTok link');
  }
  return { kind: 'url', url: raw };
}
```

Then, defensively, at fetch time resolve the hostname and reject private ranges before invoking `yt-dlp`:

```js
import { lookup } from 'node:dns/promises';
import net from 'node:net';

function isPrivate(ip) {
  return net.isIPv4(ip) && (
    /^10\./.test(ip) || /^127\./.test(ip) || /^169\.254\./.test(ip) ||
    /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip) || ip === '0.0.0.0');
}

async function assertPublicHost(hostname) {
  const { address } = await lookup(hostname);
  if (isPrivate(address)) throw httpError(400, 'that host is not reachable from this server');
}
```

Belt and braces, because DNS can be re-pointed between the check and the fetch (TOCTOU). If you want one control instead of two, the allowlist is the one that matters — the DNS check is for the day someone adds a new source pattern.

**Also:** drop the `'direct'` kind entirely from the type. If a code path needs to import an arbitrary file, it should be an explicit admin-only action with a filesystem path, not a URL string from a form.

---

## CS-04 — P0 — No route in Clip Studio is role-gated; cookies are instance-global

**Where:** all of `apps/api/src/http/routes/clips.mjs` (9 routes); the cookie file is `path.join(config.dataDir, 'yt-cookies.txt')` in `service.mjs:23`.

**What:** The router has zero `requireRole` calls. Every route only requires authentication. The consequences are not uniform, so they are worth separating:

| Route | Effect for a `viewer` |
|---|---|
| `GET /status`, `GET /cookies` | Reads whether the owner's YouTube session exists and when it was updated. Minor leak. |
| `POST /cookies` | **Replaces the server's YouTube session with their own** (or with garbage). |
| `DELETE /cookies` | **Destroys the owner's YouTube session**, breaking every future URL import. |
| `POST /upload` | Starts an 800 MB import consuming disk and CPU. |
| `POST /` | Starts a `yt-dlp` + Whisper run (SSRF, CS-03). |
| `GET /`, `GET /:id` | Reads everyone's imports (CS-01). |
| `DELETE /:id` | Deletes everyone's imports and their media (CS-01, CS-02). |

**Why the cookies case is the sharpest:** there is exactly one cookie jar for the whole instance. So `POST /cookies` is not "the viewer sets their own cookies" — it is "the viewer sets *the server's* YouTube identity", and after that every subsequent import runs as the attacker's YouTube account. That is a persistence mechanism, not just a nuisance. It also has a privacy dimension: the `cookiesStatus()` response tells any authenticated user that a YouTube session exists, plus its size and timestamp.

**Fix:** gate by role, and think about the cookie jar as an admin-owned credential:

```js
import { requireRole } from '../middleware.mjs';

const editor = requireRole('editor');
const admin  = requireRole('admin');

router.get('/status',      h(...));                       // any authenticated
router.get('/cookies',     admin, h(...));                // presence is admin info
router.post('/cookies',    admin, rateLimit(...), h(...));// replace the jar
router.delete('/cookies',  admin, h(...));
router.post('/upload',     editor, h(...));
router.post('/',           editor, h(...));
router.delete('/:id',      editor, h(...));               // + ownership, CS-01
```

`requireRole` already exists and is already used by `routes/admin.mjs:15`, so this is a one-line-per-route change.

**Second-order fix:** the single jar is a design limit, not just a permission bug. Any multi-user install eventually has two people who both need YouTube imports and one identity wins. The honest options are (a) document it as single-operator software and enforce that with the role gate, or (b) move to a per-channel credential stored encrypted, in `platform_accounts` alongside the other platform secrets. For now (a) is right; section 7 lists (b) as a feature.

---

## CS-05 — P0 — The 800 MB upload route buffers the whole video in memory

**Where:** `apps/api/src/http/routes/clips.mjs:36`, handled by `createUploadImport()` in `service.mjs`.

**What:**

```js
router.post('/upload', express.raw({ type: 'application/octet-stream', limit: '800mb' }), ...)
```

`express.raw` with a *path* type (`application/octet-stream`) matches any request with that content type regardless of URL, buffers the entire body into a `Buffer` in the V8 heap, and only then calls the handler. The handler passes that buffer to `createUploadImport`, which writes it to disk synchronously. So a single 800 MB upload allocates at least 800 MB of RSS — likely ~1.6 GB at peak once the write copies it — and **nothing is persisted until the last byte arrives**. If the client aborts at 700 MB, all 700 MB of work is discarded.

**Why it matters:** the Node heap default on a small VPS is around 512 MB–2 GB. Two concurrent phone uploads of a 10-minute 1080p video will take the whole API process down, and because the API is the same process serving every other route, that is a total outage, not a degraded Clip Studio. There is no rate limit on this route either.

**Fix:** never buffer a file body. Stream it straight to disk with a size cap enforced *during* the write:

```js
import { pipeline } from 'node:stream/promises';
import fs from 'node:fs';
import path from 'node:path';

const MAX_BYTES = 800 * 1024 * 1024;

router.post('/upload', requireRole('editor'), async (req, res, next) => {
  try {
    if (!String(req.headers['content-type'] || '').startsWith('application/octet-stream')) {
      return res.status(415).json({ error: 'expected application/octet-stream' });
    }
    const name = safeUploadName(req.headers['x-filename']);      // see CS-06
    const declared = Number(req.headers['content-length'] || 0);
    if (declared > MAX_BYTES) return res.status(413).json({ error: 'file too large (800 MB max)' });

    const importId = newId();
    const dest = path.join(config.dataDir, 'clips', importId, name);
    await fs.promises.mkdir(path.dirname(dest), { recursive: true });

    let written = 0;
    const counted = new (await import('node:stream')).Transform({
      transform(chunk, _enc, cb) {
        written += chunk.length;
        if (written > MAX_BYTES) return cb(Object.assign(new Error('file too large'), { status: 413 }));
        cb(null, chunk);
      },
    });

    try {
      await pipeline(req, counted, fs.createWriteStream(dest, { flags: 'wx' }));
    } catch (err) {
      await fs.promises.rm(path.dirname(dest), { recursive: true, force: true });
      throw err;
    }

    const created = await enqueueUploadImport({ importId, filePath: dest, options: readOptions(req.body?.options) });
    res.status(201).json(created);
  } catch (err) { next(err); }
});
```

Three things this buys you that the current code does not have:

1. **Constant memory** — the stream never holds more than one chunk.
2. **Early rejection** — `Content-Length` is checked before a byte is read, and the counter catches a lying client mid-stream.
3. **Cleanup on abort** — a failed or aborted upload leaves no half-file behind. (Today an aborted upload leaves nothing, because it was only in RAM, but once you switch to streaming you must add the cleanup or you get a directory of dead partials.)

**Also drop the options out of the query string.** `count`, `min_duration`, `max_duration`, `variant` belong in a JSON body or headers; query strings are logged by every proxy and end up in access logs and referrers. See CS-07 for the options-validation defect this also fixes.

---

## CS-06 — P2 — Uploads are stored by client-supplied name, with no content check

**Where:** `apps/api/src/domain/clips/service.mjs:322-326` (`createUploadImport`).

**What:** Credit where it is due — the sanitizer is present and it does block the obvious attack:

```js
const safeName = String(filename || 'upload.mp4').replace(/[^\w.-]+/g, '_').slice(-80) || 'upload.mp4';
```

Slashes become `_`, so `../../../etc/passwd` collapses safely. That is the right instinct. Three real defects remain:

1. **`.slice(-80)` keeps the *tail*, so a long filename loses its extension.** `my-really-long-take-of-the-podcast-episode-…-final-final.mp4` becomes `…-final.mp4` (fine), but a >80-char name whose extension is separated by a path of dots and hyphens can truncate to something ending in `.m` or in nothing. FFmpeg does not care, but `path.extname()` downstream does, and the download's `Content-Disposition` will be wrong.

2. **Nothing sniffs the bytes.** Any octet-stream is written as `.mp4` and later handed to FFmpeg. FFmpeg is a large C parser of untrusted input; feeding it arbitrary bytes chosen by a remote user is exactly the attack surface you do not want in-process. There is no magic-byte check and no probe-and-reject.

3. **The original name is destroyed.** There is no `original_name` column, so the UI can only ever show `source.mp4`. Users uploading several files cannot tell them apart in the list.

**Why `..` survives the filter but is not exploitable:** `path.join(dir, '..')` resolves to the parent directory, and `fs.writeFileSync(parentDir, buf)` fails with `EISDIR`. So it is a crash, not an escape. Worth knowing, because someone will "simplify" the regex later and reopen it.

**Fix:** keep the sanitizer, but derive the extension from the file, not the name:

```js
import { fileTypeFromBuffer } from 'file-type';   // or a 12-byte magic check by hand

const ALLOWED = new Set(['mp4', 'mov', 'webm', 'mkv', 'm4v']);

const head = buffer.subarray(0, 4096);
const detected = await fileTypeFromBuffer(head);
if (!detected || !ALLOWED.has(detected.ext)) {
  throw httpError(415, 'that file does not look like a video (mp4, mov, webm, mkv)');
}
const stored = `source.${detected.ext}`;              // never the client's name
const originalName = String(filename || '').replace(/[^\w .-]+/g, '_').slice(0, 120);
```

Then store `original_name` in the row for display and for the download header (encoded, never interpolated).

If pulling in a dependency for this is unwanted, a 12-byte magic comparison covers all five formats in about 15 lines and is enough:

```js
const MAGIC = [
  ['mp4', [0x66, 0x74, 0x79, 0x70], 4],   // "ftyp" at offset 4
  ['mov', [0x66, 0x74, 0x79, 0x70], 4],   // same box, brand differentiates
  ['mkv', [0x1A, 0x45, 0xDF, 0xA3], 0],
  ['webm', [0x1A, 0x45, 0xDF, 0xA3], 0],
];
```


## CS-07 — P1 — Import options are unvalidated, and the job cannot be cancelled

**Where:** `apps/api/src/http/routes/clips.mjs:37-44`, `:53-61`; `service.mjs` (`createImport`, `createUploadImport`).

**What two separate problems share one cause — the options never pass a validator:**

**a) Options are parsed by coercion, then clamped silently, in two different places.** The route does `Number(count) || 5`, so `count=abc` and `count=0` and a missing value all become 5. The job then re-clamps with `Math.max(1, Math.min(10, opts.count))` (`service.mjs:410`) — so a caller who asks for 20 gets 10, is told `201 created`, and has no way to know. The same double-handling exists for duration:

```js
// route: no validation at all
count: Number(count) || 5, minDuration: Number(min_duration) || 15, maxDuration: Number(max_duration) || 60,

// job: re-clamps, and min>max is never checked
count: Math.max(1, Math.min(10, opts.count)),
minDuration: Math.max(5, opts.minDuration),      // ← but pickClipWindows receives maxDuration too
maxDuration: Math.min(180, opts.maxDuration)
```

`min_duration=60&max_duration=30` survives both layers and is passed to `pickClipWindows` with `min > max`, which can only ever produce `dur >= 60` and `dur <= 30` — the empty set. The user gets a `ready` import with zero clips and no error explaining why. `min_duration=-5` becomes `5`, silently. `Number('abc')` becomes `15`, silently. Every one of these is a case where the API should have returned a 400 and did not.

**b) There is no lifecycle.** Once an import is created it runs to completion or fails. The status column has `queued`/`processing`/`ready`/`failed`, but there is no `cancelled` state, no cancel endpoint, no per-import `AbortController`, and no way to stop a long job other than killing the API process (which also kills every other in-flight import and takes the HTTP server down with it). The UI has no stop button because the API offers none.

**Fix:**

```js
// A single validator used by both routes and by the CLI.
export function validateImportOptions(input = {}) {
  const opts = {
    count:        clampInt(input.count,        1, 20,  5),
    minDuration:  clampInt(input.min_duration, 5, 120, 15),
    maxDuration:  clampInt(input.max_duration, 10, 180, 60),
    variant:      input.variant === 'vertical' ? 'vertical' : 'source',
  };
  if (opts.minDuration >= opts.maxDuration) {
    throw httpError(400, 'min_duration must be smaller than max_duration');
  }
  return opts;
}

function clampInt(v, lo, hi, dflt) {
  const n = Number(v);
  if (!Number.isFinite(n)) return dflt;
  if (n < lo || n > hi) throw httpError(400, `value must be between ${lo} and ${hi}`);
  return Math.round(n);
}
```

Throw rather than clamp silently, so a caller that asks for 500 is told no instead of quietly getting 20. Then add cancellation:

```js
// POST /api/clips/:id/cancel
export async function cancelImport(id, { channelId }) {
  const imp = await getImport(id, { channelId });
  if (!['queued', 'processing'].includes(imp.status)) throw httpError(409, 'not running');
  await q(`UPDATE source_imports SET status='cancelled', completed_at=now() WHERE id=$1 AND channel_id=$2`, [id, channelId]);
  killJob(imp.id);            // AbortController per import, threaded into yt-dlp/FFmpeg signal
  return { ok: true };
}
```

Thread an `AbortController` per import all the way down to `execFile` (`{ signal }`) so a cancel actually kills the child processes rather than just marking the row. `cancelled` must be a status the UI understands and the pipeline refuses to advance from (fail-closed, same as `needs_attention`).

---

## CS-08 — P1 — Import jobs run unbounded inside the API process

**Where:** `apps/api/src/domain/clips/service.mjs:302` and `:331` — both create functions end with a fire-and-forget call:

```js
runImportJob(importId, {...}).catch(async e => { await query(...status='failed'...) });
return { id: importId, status: 'processing' };
```

**What:** There is no queue and no concurrency limit. The promise is not awaited, not registered anywhere, and not tracked. Ten uploads in a minute means ten concurrent `yt-dlp` downloads plus ten Whisper runs plus up to a hundred concurrent FFmpeg processes — all in the process that is also serving `/api/*`. There is also no persistence of job intent: if the API restarts mid-job, the row stays `processing` forever with no worker to resume or fail it.

**Why it matters:** this is the same class of failure as CS-05 but with a slower fuse. It does not crash on the first request; it degrades everything else — the UI's 4-second poll (which is itself an N+1, see 1.6) starts timing out, the owner concludes Clip Studio "is broken", and the actual cause is that four exports are saturating the box. It also makes the "cancelled" state from CS-07 impossible to implement without a job registry, because there is nothing to cancel.

**Fix:** a minimal in-process queue is enough for single-operator use; do not reach for Redis yet.

```js
// apps/api/src/domain/clips/queue.mjs
const MAX_CONCURRENT = Number(process.env.CLIPS_CONCURRENCY || 1);
const running = new Map();          // importId → AbortController
const waiting = [];

export function enqueue(importId, job) {
  const ctrl = new AbortController();
  running.set(importId, ctrl);
  waiting.push({ importId, job, ctrl });
  pump();
  return ctrl;
}

export function abort(importId) {
  running.get(importId)?.abort();
}

async function pump() {
  while (running.size - waiting.length < MAX_CONCURRENT && waiting.length) {
    const { importId, job, ctrl } = waiting.shift();
    job(ctrl.signal)
      .catch((e) => markFailed(importId, e))
      .finally(() => { running.delete(importId); pump(); });
  }
}
```

Two properties to insist on:

1. **Default concurrency of 1.** A single import already spawns FFmpeg with `-r 30` and a `filter_complex` blur pass; two of those on a 2-core box is oversubscription. Serialise by default and let an operator raise it via env.
2. **On boot, reap orphans.** At startup: `UPDATE source_imports SET status='failed', error='interrupted by restart' WHERE status='processing'`. Without this, every deploy leaves a permanently-spinning row in the UI. (This is a one-line addition to `db/migrate.mjs`'s startup path or the worker bootstrap.)

---

## CS-09 — P1 — A failed cut leaves a half-finished import that looks finished

**Where:** `service.mjs:415-440` — the clip loop.

**What:** The loop cuts, thumbnails, and **inserts each clip as it goes**, then sets `status='ready'` at the end. If `cutClip` throws on clip 4 of 5 — disk full, FFmpeg OOM, a corrupt source at that timestamp — the whole job rejects, the `.catch` sets `status='failed'`, and clips 1–3 remain in the database and in the media directory. The UI shows a failed import that also contains three playable clips. Deleting it cleans up (subject to CS-02); *not* deleting it leaves orphans that the UI renders as if they were results.

There is a second, quieter version of this: the import row is inserted **before** the job runs, and the clips after. So a failed import is indistinguishable from an import that produced nothing.

**Fix:** make the job atomic at the row level, and record partial results honestly:

```js
// per-clip isolation, so one bad cut does not destroy the batch
let cut = 0;
for (const w of windows) {
  if (signal.aborted) break;
  try {
    await cutClip({ ... });
    await extractThumbnail({ ... });
    await insertClip({ ... });
    cut++;
  } catch (err) {
    await logClipFailure(importId, w, err);     // keep going
  }
}

if (cut === 0) {
  await query(`UPDATE source_imports SET status='failed', error=$2 WHERE id=$1`,
    [importId, 'no clips could be cut from this source']);
} else {
  await query(`UPDATE source_imports SET status='ready', stage='done', completed_at=now(),
               clip_failures=$2 WHERE id=$1`, [importId, failedCount]);
}
```

Add `clip_failures INT DEFAULT 0` to `source_imports` so the UI can say "4 of 5 clips cut — one failed" instead of pretending. And if a single cut fails while others succeed, that is a **partial success**, which is a distinct status (`'partial'`) from `'ready'` — the fail-closed principle says never present partial output as complete.

---

## CS-10 — P1 — Media URLs embed absolute server paths, and the containment check is a string prefix

**Where:** `apps/api/src/media/storage.mjs:20-25` (`mediaUrl`), `:43-49` (the route guard); `service.mjs:470` (`video_path` stored as an absolute path); contrast `decorateProduction()` which passes whatever `productions.video_path` holds.

**What:** Three separate defects in one small file:

**a) The signed token payload is base64url of `<exp>|<absolute path>`, and base64url is not encryption.** Anyone holding a clip's `video_url` can decode it with `atob` and learn `/home/muzi/Projects/content-creation-agent/data/media/sources/imp_abc/clip_xyz.mp4`. That is a free disclosure of the deploy user, the directory layout, and the internal id scheme. It also means tokens are not portable — moving `DATA_DIR` invalidates every stored link.

**b) `path.resolve(config.dataDir, rel)` silently ignores `config.dataDir` when `rel` is absolute** — which it always is for clips (`service.mjs` stores `path.join(...)`, an absolute path) but not for productions. So the route works *by accident* for clips, and would work differently for anything storing a relative path.

**c) The guard is `abs.startsWith(path.resolve(config.dataDir))`**, which accepts `/srv/data-evil` for a dataDir of `/srv/data`. Classic prefix-match containment bug.

**Fix:** store paths **relative to `DATA_DIR`**, always, and make the guard structural:

```js
// storage.mjs
export function toRel(absPath) {
  const rel = path.relative(config.dataDir, path.resolve(absPath));
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('media outside DATA_DIR');
  return rel;
}

export function mediaUrl(absOrRel) {
  const rel = path.isAbsolute(absOrRel) ? toRel(absOrRel) : absOrRel;
  const exp = Date.now() + config.mediaUrlTtlMinutes * 60_000;
  const payload = `${exp}|${rel}`;
  return `/api/media/${Buffer.from(payload).toString('base64url')}.${sign(payload)}`;
}

// route
const abs = path.resolve(config.dataDir, rel);
const relative = path.relative(config.dataDir, abs);
if (relative.startsWith('..') || path.isAbsolute(relative)) return res.status(403).json({ error: 'forbidden' });
```

Then migrate existing rows once: `UPDATE source_clips SET video_path = replace(video_path, '<dataDir>/', '')`. The token then carries `media/sources/imp_x/clip_y.mp4` — still an id, but no username and no deploy path, and portable across hosts.

**Bonus:** because the token is a bearer credential with a 4-hour TTL and no binding to a session, a leaked URL is a leaked video. If clips become sensitive, bind the token to the user: put the user id in the payload and check it against the session in the route.

---

## CS-11 — P2 — Readiness reporting can claim FFmpeg is ready when it is not

**Where:** `service.mjs:497-503`:

```js
export function clipsToolStatus() {
  const ok = { ytdlp: fs.existsSync(BIN.ytdlp), ffmpeg: fs.existsSync(BIN.ffmpeg) };
  return { ok: ok.ytdlp && ok.ffmpeg, ...ok };
}
```

**What:** `existsSync` answers "is there a directory entry at this path". It does not answer "is it executable", "is it the right binary", "does it run", or "is it new enough for `--write-auto-subs`". A directory named `ffmpeg` passes. A stale 3.x binary passes and then fails at the first `-filter_complex`. The route then reports `{ ok: true }` to the UI, the UI hides the "not installed" banner, and the first import fails with an opaque FFmpeg error.

This matters more than it looks, because the rest of the product already has the right pattern: `engine/index.mjs` reports `available: false` **with a reason**, and the UI respects it. Clip Studio is the one place that reports a bare boolean.

**Why it is P2 and not lower:** the failure is loud when it happens (the import errors), so nobody makes a *decision* on bad data. But it is the exact "silent fallback" the project's own rule forbids.

**Fix:** probe by running the binary, cache the result for a minute:

```js
let cached = null;
export async function clipsToolStatus() {
  if (cached && Date.now() - cached.at < 60_000) return cached.value;
  const probe = async (bin, args) => {
    try {
      const out = await run(bin, args, { timeoutMs: 8_000 });   // -version
      return { ok: true, version: firstLine(out) };
    } catch (e) {
      return { ok: false, reason: e.message.slice(0, 200) };
    }
  };
  const [ytdlp, ffmpeg] = await Promise.all([
    probe(BIN.ytdlp, ['--version']),
    probe(BIN.ffmpeg, ['-version']),
  ]);
  const value = {
    ok: ytdlp.ok && ffmpeg.ok,
    ytdlp, ffmpeg,
    cookies: cookiesStatus(),
    // the env var that actually decides whether YouTube will bot-check us
    egressNote: ytdlp.ok ? null : 'yt-dlp missing — URL imports disabled, uploads still work',
  };
  cached = { at: Date.now(), value };
  return value;
}
```

Note the asymmetry worth surfacing in the UI: **a missing `yt-dlp` does not disable the feature** — uploads still work. Today `ok` is a single AND, so the UI tells the user the whole of Clip Studio is down when only URL import is.

---

## 1.5 — The scoring algorithm, in detail

This is the section that decides whether Clip Studio is *useful* or merely *functional*. Everything above makes it safe; this makes it good. It is also the cheapest quality win in the whole document, because the fix is arithmetic, not infrastructure.

### What it does today, exactly

`sentences` are built by concatenating VTT cues until one ends with `[.!?]` **or the accumulated text exceeds 220 characters**. Then, for every start sentence `i` and every end sentence `j ≥ i`:

```js
let s = 0;
while (j < sentences.length) {
  const dur = sentences[j].end - startTime;
  if (dur > maxDuration) break;
  s += scoreSentence(sentences[j]);            // ← recomputed for every (i,j) pair
  if (dur >= minDuration) {
    const pos = startTime / Math.max(1, totalDuration);
    const positionBoost = pos < 0.04 ? -1.5 : pos > 0.94 ? -1.5 : 0.4;
    windows.push({ start: startTime, end: sentences[j].end,
                   score: s / Math.sqrt(dur / minDuration || 1) + positionBoost, ... });
  }
  j++;
}
```

and `scoreSentence` is five additive terms:

| Term | Code | Max | Behaviour in practice |
|---|---|---|---|
| Pace | `Math.min(2.5, wps / 1.2)` where `wps = words / (end − start)` | 2.5 | Saturates at **3.0 words/sec** |
| Hooks | `Math.min(3, hooks * 0.6)` | 3.0 | Saturates at **5 hook words** |
| Question | `if (/\?/) 1.2` | 1.2 | Binary |
| Figures | `Math.min(2, nums * 0.8)` | 2.0 | Saturates at 3 numbers |
| Reaction | `[laughs]`, `[applause]` | 1.5 | Rare in auto-captions |
| First person | `i was/had/thought/…` | 0.8 | Binary |

### Defect 1 — Two of the six terms are effectively constants

`HOOK_WORDS` (`service.mjs:186-196`) contains, among 37 entries, **`why`, `how`, and `what`**. These are three of the most frequent words in spoken English. Any 15-second stretch of natural speech contains five or more of `why/how/what/actually/look/never/always`. The hook term therefore sits at its ceiling of 3.0 for essentially every window and stops discriminating.

The pace term has the same problem from the other direction. It saturates at 3.0 wps, and conversational English runs 2.5–4.5 wps. Because `wps` is computed over a *concatenated group* of sentences — including the inter-cue gaps that VTT always has — the value lands above 3.0 for most windows. Also at ceiling.

**Net effect: roughly half the score is a constant.** Ordering is decided by `?`, digits, laughs and first-person — four binary/near-binary signals.

### Defect 2 — Longer windows always win, so clips run to `maxDuration`

`s` accumulates linearly with duration; the normaliser divides by `sqrt(dur/min)`. For a speaker with roughly constant score density `c`:

```
score ≈ c·dur / sqrt(dur/min) = c·sqrt(min)·sqrt(dur)
```

which **increases with duration**. So the top-ranked window is the longest one the settings allow that contains many hook words — a 60-second clip beats a 20-second clip with identical density, by a factor of `sqrt(3) ≈ 1.73`.

That is why the output "feels long". The user sets `max_duration=60` as an *upper bound* and the algorithm reads it as a *target*. For short-form, the relationship should be inverted: score **per second** and prefer a target band (e.g. 20–45 s), penalising length outside it rather than rewarding it.

### Defect 3 — The intro is not actually excluded

The position penalty is `-1.5` for the first and last **4%** of the source, and `+0.4` everywhere else. Two problems:

- **4% is the wrong region.** On a 10-minute video that is 24 seconds — narrower than a typical intro. On a 3-hour podcast it is 7 minutes — wider than needed. The window should be measured in *absolute seconds* (say, skip the first 20 s and the last 30 s), not a percentage.
- **`-1.5` is not enough.** A normalised score in the 5–15 range loses 1.5 for being an intro, while getting `+0.4` for being anywhere else. An intro that says *"hey guys, welcome back — today I want to talk about why nobody tells you how much money you're losing"* scores on `why/how/money/nobody/talk` and wins anyway. This is precisely the most common complaint about auto-clippers, and the code does not defend against it.

The fix is not a bigger penalty — it is an **exclusion**. Intro/sign-off windows should be *rejected*, not down-weighted.

### Defect 4 — Sentence boundaries are fiction on auto-captions

`buildSentences` splits on `[.!?]` **or at 220 characters**. YouTube auto-generated VTT has no punctuation at all — every cue is a bare fragment. So on the most common input:

- every "sentence" is a 220-character blob,
- `?` never fires,
- clip windows start and end mid-word,
- `transcript_text` shown in the UI reads like a wall.

The 220-character rule is the culprit; it exists to bound memory, but it produces exactly the boundaries a clip must not have.

### Defect 5 — No diversity constraint, and silent under-delivery

Windows are sorted globally by score and greedily accepted if they do not overlap a previously accepted one (tolerance ±1 s). Nothing prevents all five clips coming from the same three minutes — and on a talking-head monologue, that is what happens, because the densest patch of hook words is contiguous.

Conversely, if the non-overlap constraint cannot be satisfied, the loop simply ends. `chosen` may hold 2 clips when the user asked for 5, and the import is still marked `ready`, with no explanation.

### Defect 6 — O(n²) regex evaluation

`scoreSentence(sentences[j])` is called once per `(i, j)` pair, so a 2,000-sentence source performs ~2 million regex scans. Each is cheap; two million is not. On a 3-hour podcast this is several seconds of pure CPU per import, holding the event loop.

### A deterministic v2 — still zero cost, still no LLM

Keep the promise (no API key, no latency, no per-clip cost) and fix all six:

```js
// 1. Score every sentence ONCE. O(n).
const scored = sentences.map((s, idx) => ({ ...s, idx, score: scoreSentence(s) }));

// 2. Normalise pace by the video's own distribution, not an absolute cap.
const wpsValues = scored.map(s => words(s.text) / Math.max(1, s.end - s.start));
const mean = avg(wpsValues), sd = stddev(wpsValues) || 1;
const paceZ = w => (w - mean) / sd;             // relative, always discriminates

// 3. Hook list: content words and payoff markers only. No why/how/what.
const HOOKS = new Set(['nobody','secret','actually','literally','mistake','lost','cost',
  'changed','discovered','realized','revealed','insane','worst','best','never','always',
  'truth','problem','because','but','so']);
const PAYOFF = /\b(that'?s (why|how|the)|here'?s the thing|the problem is|what happened was)\b/i;

// 4. Reject intro and sign-off outright.
const INTRO = /^(hey |hi |hello |welcome back|in today'?s video|before we (start|begin)|don'?t forget to (like|subscribe))/i;
const SIGN  = /\b(thanks for watching|see you (next|in the)|subscribe|like and comment|link in the description)\b/i;
const inIntro  = (s) => s.start < 20 || INTRO.test(s.text.slice(0, 80));
const inSignoff = (s) => s.start > totalDuration - 30 || SIGN.test(s.text);

// 5. Score windows per second, penalise length outside a target band.
const TARGET = { lo: 20, hi: 45 };
function windowScore(rows) {
  const dur = rows.at(-1).end - rows[0].start;
  const density = rows.reduce((a, r) => a + r.score, 0) / Math.max(1, dur);
  const lenPen = dur < TARGET.lo ? (TARGET.lo - dur) * 0.15
               : dur > TARGET.hi ? (dur - TARGET.hi) * 0.10
               : 0;
  return density - lenPen;
}

// 6. Snap to sentence edges, and guarantee diversity across the timeline.
//    Partition the source into `count` equal buckets; take the best window in
//    each. A clip per quarter beats five clips from the same monologue.
```

Two behaviours to preserve deliberately:

- **End on a real boundary.** Prefer a window whose last row ends with `[.!?]`; fall back to the longest inter-cue gap (`next.start - cur.end`) as a proxy for a breath. A clip that cuts mid-word is unwatchable regardless of score.
- **Always return `count`.** If the diversity constraint leaves fewer, relax the non-overlap tolerance (1 s → 3 s → 5 s) before returning short. Never silently deliver three clips for a request of five.

### The LLM question, answered properly

I was asked earlier whether Clip Studio uses an LLM. It does not, and **the architecture is better for it** — the pipeline is synchronous, free, and testable. But the honest ceiling of a keyword heuristic is what the defects above describe.

If you want an LLM later, the correct shape is **not** "replace the scorer". It is:

```
deterministic pass (v2 above)  →  top 12 candidate windows  →  optional LLM rerank of the 12
```

Twelve windows × ~200 tokens of transcript is a ~2.5k-token request: cheap, cacheable, and it degrades to the deterministic ordering when the provider is unavailable. That is where an LLM genuinely helps (judging whether a window *makes sense* as a standalone short), and it is the one thing keyword scoring cannot do.

If you build it, it must go through the manifest as a capability — `clips.rerank` — so `capabilityAllowed()` gates it like every other provider call. Doing it any other way breaks the project's central invariant.

---

## 1.6 — Clip Studio frontend

The five findings here are UI-specific instances of problems that recur across the whole app; where a Part 3 finding generalises one, the cross-reference is noted. Fix at the general level when you can — but these are the ones that affect the surface you use daily, so they are written out in full.

### CS-U1 — P1 — Polling is an N+1 that gets worse as the feature is used

**Where:** `apps/web/app/clips/page.tsx:60-64` (page poll) and `:273-277` (per-row poll).

**What:** The page refetches `/api/clips` **every 4 seconds**, and a second effect polls `/api/clips/:id` **every 4 seconds per expanded row**. Two expanded rows means three requests every 4 seconds, forever — not only while a job is running. When nothing is processing, the polls continue. With `LIMIT 50` imports and each import's `getImport()` returning all its clips, the payload for the polling endpoint grows with usage:

```sql
SELECT i.*, (SELECT COUNT(*) FROM source_clips WHERE import_id = i.id) AS clip_count
  FROM source_imports i ORDER BY i.created_at DESC LIMIT 50
```

Fifty rows is fine; the per-row endpoint returning every clip with fresh signed URLs is what hurts, because `getImport()` signs a URL **per clip per call** (CS-10) — a pure-CPU HMAC per clip per poll.

**Why it matters:** this is the mechanism by which Clip Studio "gets slow" as a user accumulates imports, and it is invisible in a fresh install. It also multiplies the tenancy bug: every poll of every open tab reads every import in the database.

**Fix — stop polling, start pushing.** The API already has an SSE-shaped hole (routes for notifications use polling too). The minimal change that fixes 90% of it:

1. **Poll only when something is in flight.** Derive it from the data you already have:

```jsx
const anyRunning = (list?.imports ?? []).some(i => i.status === 'processing' || i.status === 'queued');
useEffect(() => {
  if (!anyRunning) return;
  const t = setInterval(refresh, 4000);
  return () => clearInterval(t);
}, [anyRunning, refresh]);
```

2. **Kill the per-row poll entirely.** `GET /api/clips` already returns `status` and `stage`; when the list says a row is `processing`, show the stage chip. Only fetch clips when the row is expanded *and* its status changed — or just fetch on expand (a click), which is what a user expects.

3. **Cap the signed-URL work.** Sign one URL per clip when the row is expanded, not for all 50 imports on every list call. `getImport` should be the only signer.

4. **Later:** one `GET /api/clips/events` SSE stream that emits `{importId, status, stage}` on change. That deletes both polls and the `refresh` plumbing. The middleware already supports long-lived responses (`res.write`), so this is a contained change.

---

### CS-U2 — P1 — Retry silently does nothing for uploads

**Where:** `apps/web/app/clips/page.tsx:291-305`.

**What:** The retry handler calls the create endpoint with the original `source_url`. For an upload, `source_url` is the literal string `"upload: source.mp4"` — not a URL and not a file. `parseYouTubeUrl()` returns `null` for it, so the service throws `400 provide a valid YouTube (or direct media link)`, the client swallows the error in a `catch {}`, and the user sees a button that appears to do nothing. Worse, the catch is empty, so there is no error surface at all — the button is indistinguishable from a dead one.

**Why it matters:** this is the exact moment a user is already frustrated (their import failed) and the product responds with silence. It is also the moment they conclude "the retry is broken" and stop trusting the rest.

**Fix:** make retry honest about what it can do, and never swallow:

```jsx
async function retry(imp) {
  if (imp.source_type === 'upload') {
    setError('Uploads cannot be retried automatically — the file was removed after import. Upload it again.');
    return;                                  // and render the button as disabled with that tooltip
  }
  try {
    setBusy(imp.id);
    await api('/api/clips', { method: 'POST', body: { url: imp.source_url, ...optionsFrom(imp) } });
    refresh();
  } catch (e) {
    setError(e.message);                     // never an empty catch
  } finally { setBusy(null); }
}
```

Two rules worth adopting project-wide from this one bug: **never `catch {}` without setting user-visible state**, and **a button whose action cannot succeed must be disabled with a reason**, not rendered as if it works.

---

### CS-U3 — P2 — Copy-to-clipboard silently fails

**Where:** `apps/web/app/clips/page.tsx:400`:

```jsx
onClick={() => navigator.clipboard?.writeText(c.transcript_text)}
```

**What:** Optional chaining means that when `navigator.clipboard` is undefined — every non-HTTPS origin other than `localhost`, which includes any LAN test on `http://192.168.x.x:3000` — the click is a no-op with zero feedback. When it *is* defined, `writeText` returns a promise that can reject (document not focused, permission denied), and nothing catches it. The user clicks "copy transcript", nothing appears on the clipboard, and the UI says nothing.

**Fix:** fall back to the classic selection trick, and always confirm:

```jsx
async function copy(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); ta.remove();
    }
    setToast('Copied');
  } catch {
    setToast('Copy failed — select the text and press ⌘C');
  }
}
```

---

### CS-U4 — P2 — The page is one 475-line component with no error boundary

**Where:** `apps/web/app/clips/page.tsx` (475 lines, entire surface in one client component).

**What:** Upload form, URL form, cookie panel, import list, per-import card, clip card, transcript accordion, retry, delete and copy all live in one function. There is no `error.tsx` for the route, so any render-time throw (a null `clips` array, a malformed timestamp from the server) blanks the page with Next's default error overlay in dev and a generic error in prod. State for the three async operations (`uploading`, `busy`, `error`) is interleaved with the data from `useApi`.

**Why it matters:** this is the surface the owner opens every day. A single bad row should not take the page down, and the file is now large enough that every change risks a regression elsewhere in it.

**Fix — split along the data boundaries that already exist:**

```
app/clips/page.tsx            → layout + data fetch, ~60 lines
app/clips/error.tsx           → route error boundary (new)
components/clips/import-form.tsx      (URL + upload)
components/clips/cookies-panel.tsx    (admin only, see CS-04)
components/clips/import-list.tsx
components/clips/clip-card.tsx        (preview, download, copy, transcript)
```

Then wrap the list section in its own boundary so one broken clip card does not blank the page:

```jsx
<ErrorBoundary fallback={<p className="text-sm">This import could not be displayed.</p>}>
  <ImportCard imp={imp} />
</ErrorBoundary>
```

---

### CS-U5 — P2 — No progress, no cancel, no result is explained

**Where:** page-wide; the API provides `stage` (CS-07 added it) but the UI only renders a static "Processing…".

**What:** the `stage` column exists and is updated at seven points (`queued`, `meta`, `subs`, `download`, `probe`, `analyse`, `cut`, `done`), and `STAGES` maps each to a human sentence — **and the web app never reads it.** A 10-minute import shows "Processing…" for ten minutes with no indication whether it is downloading, transcribing, or cutting. Combined with no cancel endpoint (CS-07), the only available action is to leave the page.

**Fix:** render the stage as a progress bar with named steps, and add the cancel button once CS-07 lands:

```jsx
const ORDER = ['queued','meta','subs','download','analyse','cut','done'];
const step = ORDER.indexOf(imp.stage);
<div className="flex gap-1" role="progressbar" aria-valuenow={step} aria-valuemax={ORDER.length - 1}>
  {ORDER.map((s, i) => <span key={s} className={i <= step ? 'bg-amber-400' : 'bg-white/10'} />)}
</div>
<p className="t-caption">{STAGE_LABEL[imp.stage] ?? 'working…'}</p>
```

This is a ~20-line change that converts the worst moment of the feature (waiting with no information) into a comprehensible one.

---

## 1.7 — What Clip Studio's tests actually prove

**`scripts/test-clips-pipeline.mjs`** is the only end-to-end coverage, and it is genuinely useful: it synthesises a 120-second test video with `lavfi`, writes a realistic VTT, runs `parseVtt → buildSentences → pickClipWindows → cutClip`, and asserts the output files exist with the right dimensions. That is a real fixture and it should be kept, not replaced.

But look at what it does **not** assert:

- **Not the selection.** It asserts clips were produced, not *which* clips. The fixture's first line is `"Welcome back to the show everyone"` — the intro, the exact thing the algorithm should reject. Nothing checks that.
- **Not the score.** No test calls `scoreSentence` or `pickClipWindows` with a known input and a known expected ordering. A regression that inverts the ranking still passes.
- **Not the fallback.** The no-subtitle path (evenly spaced clips) has no test.
- **Not the boundaries.** Nothing asserts that clip `start` aligns to a sentence start or that `end` aligns to a sentence end. This is the defect users notice first (clips that begin mid-word) and no test would catch its regression.
- **Not the API.** The route layer, the options parsing, the tenancy scoping, the cookie endpoints — zero coverage. `apps/api/test/*.test.mjs` contains no mention of `clip`, `pickClipWindows`, `parseVtt` or `scoreSentence` at all.

That last point is the reason CS-01 through CS-07 survived to `master`. The tenancy bug is not subtle; it is simply untested.

### The tests to add, in the order that would have caught the P0s

```js
// 1. Tenancy (would have caught CS-01)
test('listImports only returns the calling channel', async () => {
  await createImport({ url: A, channelId: A });
  await createImport({ url: B, channelId: B });
  const rows = await listImports({ channelId: A });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].channel_id, A);
});

test('getImport for another channel 404s', async () => {
  const { id } = await createImport({ url: A, channelId: A });
  await assert.rejects(() => getImport(id, { channelId: B }), /not found/);
});

// 2. SSRF (would have caught CS-03)
test('only allowlisted sources parse', () => {
  assert.throws(() => parseYouTubeUrl('http://169.254.169.254/latest/meta-data/'));
  assert.throws(() => parseYouTubeUrl('http://127.0.0.1:4000/api/admin/backups'));
  assert.equal(parseYouTubeUrl('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
});

// 3. Options (would have caught CS-07)
test('min_duration >= max_duration is rejected', () => {
  assert.throws(() => validateImportOptions({ min_duration: 60, max_duration: 30 }), /smaller/);
});
test('count above the ceiling is rejected, not silently clamped', () => {
  assert.throws(() => validateImportOptions({ count: 500 }));
});

// 4. Selection quality (would have caught the scoring defects)
test('the intro is never selected', () => {
  const windows = pickClipWindows({ sentences: INTRO_FIXTURE, totalDuration: 600, count: 3, minDuration: 15, maxDuration: 60 });
  assert.ok(windows.every(w => w.start >= 20));
});

test('windows end on a sentence boundary', () => {
  const windows = pickClipWindows({ ...FIXTURE, count: 3 });
  for (const w of windows) {
    const ends = SENTENCES.filter(s => s.end === w.end);
    assert.equal(ends.length, 1, `window ending at ${w.end} is not a sentence end`);
  }
});

test('count is always satisfied when enough material exists', () => {
  const windows = pickClipWindows({ ...LONG_FIXTURE, count: 5 });
  assert.equal(windows.length, 5);      // today this can return 2
});

// 5. Durability (would have caught CS-09)
test('a failed cut marks the import partial, not failed-with-clips', async () => {
  // inject a cutClip that throws on the 2nd window
});
```

Five of those six are pure functions — no database, no FFmpeg, milliseconds. They belong in `apps/api/test/clips.unit.test.mjs`, and the FFmpeg fixture stays where it is as the integration test.

---

## 1.8 — Clip Studio: make it work first (the ordered plan)

This is the sequence I would actually run. Each step is independently shippable, and each has a check you can run to know it is done.

### Phase 0 — Stop the bleeding (half a day)

| # | Change | Done when |
|---|---|---|
| 1 | `requireRole('admin')` on the three cookie routes; `requireRole('editor')` on import and delete (CS-04) | A `viewer` session gets 403 on all five |
| 2 | Allowlist in `parseYouTubeUrl`; delete the `'direct'` branch (CS-03) | `POST /api/clips {"url":"http://169.254.169.254/"}` → 400 |
| 3 | Migration `008_clip_tenancy` + channel predicates on all five queries (CS-01) | Second user sees an empty list |
| 4 | Replace `express.raw` with the streaming upload; drop query-string options (CS-05) | RSS stays flat during an 800 MB upload |

### Phase 1 — Make it trustworthy (two days)

| # | Change | Done when |
|---|---|---|
| 5 | `validateImportOptions()` shared by route + job; reject rather than clamp (CS-07) | `min>max` → 400 |
| 6 | `deleteImport` asserts containment and deletes files, not directories (CS-02) | A row with `media_path='../../'` refuses to delete |
| 7 | Per-clip error isolation + `partial` status (CS-09) | One bad timestamp still yields 4 clips, marked partial |
| 8 | Concurrency-limited queue + restart reaper (CS-08) | Two simultaneous imports run serially; a restart clears `processing` |
| 9 | Relative media paths + `path.relative` containment (CS-10) | A decoded token contains no absolute path |

### Phase 2 — Make it good (two to three days)

| # | Change | Done when |
|---|---|---|
| 10 | Deterministic scorer v2: precompute, z-scored pace, content-word hooks, hard intro/sign-off exclusion, per-second density, target-length band, sentence-boundary snapping, bucket diversity (1.5) | Intro never appears; five clips span the whole timeline; every clip ends on a sentence |
| 11 | Unit tests from 1.7 (tenancy, SSRF, options, selection, boundaries) | `node --test apps/api/test/clips.*.test.mjs` green |
| 12 | Stage-based progress + cancel endpoint (CS-U5, CS-07) | UI shows "reading subtitles" → "cutting clips 3/5", with a working Stop |

### Phase 3 — Make it a product (next)

| # | Change | Done when |
|---|---|---|
| 13 | Persist the full transcript and clip metadata (`title`, `caption`, `hashtags`) — see NF-21 in Part 7 | A clip can be re-cut and described without re-downloading |
| 14 | Kill both polls; add `GET /api/clips/events` SSE (CS-U1) | Network tab is quiet when nothing is processing |
| 15 | Split the 475-line component; add `app/clips/error.tsx` (CS-U4) | One malformed row does not blank the page |
| 16 | Optional LLM rerank behind `clips.rerank` in the manifest (1.5) | Disabled by default; `capabilityAllowed` gates it |

**If you only do four things:** items 1, 2, 3, 4. They are all in Phase 0, they are all small, and without them Clip Studio cannot be opened up to a second person.

---

# Part 2 — Backend & API

## 2.1 The shape of it

```
app.mjs
  ├── helmet-lite headers
  ├── express.json({ limit: '2mb' })
  ├── /api/auth            authRouter        (unauthenticated: login, setup, logout)
  └── /api  →  requireAuth() → channelResolver()
        ├── /channels      channelsRouter    ~20 routes, the richest surface
        ├── /providers     providersRouter
        ├── /notifications notificationsRouter(sseHub)
        ├── /users         usersRouter + tokensRouter + settingsRouter
        ├── /audit         auditRouter
        ├── /webhooks      webhooksRouter
        ├── /prompts       promptsRouter
        ├── /clips         clipsRouter        (Part 1)
        ├── /modes         modesRouter
        ├── /inspiration   inspirationRouter
        ├── /admin         adminRouter        (requireRole('admin') at router level)
        └── /media/:token  signed asset route (registered outside /api auth)
```

The layering is right: `http/routes → domain/*/service → db/pool`. Handlers are thin, services own SQL, `h()` wraps async errors. Where this codebase is good, it is genuinely good.

What follows is about the three places the layering is not held: authorization, provider enforcement, and process boundaries.

---

## BE-01 — P0 — "Tenancy" is a naming convention, not an authorization model

**Where:** `apps/api/src/http/middleware.mjs:172-176`; every route taking `:channelId`; `apps/api/src/db/migrations/001_core.mjs` (no membership table).

**What:** Three facts, each verifiable in a minute, that together mean there is no per-channel access control anywhere in the API:

1. **There is no user↔channel membership table.** The migrations create `channels`, `channel_formats`, `channel_settings`, `channel_provider_bindings`, `channel_feature_flags`, `channel_mode_revisions` — and no `channel_members`. The only authorization axis is the global `users.role` (`viewer < editor < admin < owner`).
2. **`channelResolver()` is dead middleware.** It sets `req.channelId` from `:channelId` → `X-Channel-Id` → the literal string `'default'`, and **no route in the codebase reads `req.channelId`**. Every route uses `req.params.channelId` or `req.body.channelId` directly. So the one hook that looked like it enforced scope does nothing.
3. **No route checks membership before use.** `GET /api/channels/:channelId` calls `getChannel(req.params.channelId)` for any id. So any authenticated user — a `viewer` included — can read and (with `editor`) modify every channel on the instance.

```js
// middleware.mjs — runs on every /api request, read by nothing
export function channelResolver() {
  return (req, res, next) => {
    req.channelId = req.params?.channelId || req.headers['x-channel-id'] || 'default';
    next();
  };
}
```

**Why it matters:** the default `'default'` is the sharpest detail. Any future code that starts trusting `req.channelId` will silently operate on a channel id that does not exist, and every scoped query will return `[]` — a bug that looks like "no data" rather than "wrong channel". Today it is inert; the moment someone "fixes" a route to use it, the bug becomes live and invisible.

**Why the CI guard did not catch it:** the guard checks that SQL *contains* `channel_id`. It cannot check that a *user is allowed* to touch that channel. Those are different properties, and the guard only tests the weaker one.

**Fix — decide the product, then make the code say it:**

**If this is single-operator software** (the honest reading of the current design): say so, and make the roles do the work. `viewer` gets read-only routes, `editor` gets content, `admin` gets configuration — which is what Part 1's CS-04 fix does for Clip Studio. Add one assertion at boot:

```js
// app.mjs
if (config.isProd && (await count('users')) > 1 && process.env.CCA_MULTI_USER !== '1') {
  console.warn('[api] multiple users exist but per-channel membership is not implemented');
}
```

**If this is multi-tenant** (the reading implied by invites, roles and the plan §14.2 comment), then teams need the missing table and one middleware:

```js
// migration 009_channel_members.mjs
CREATE TABLE channel_members (
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       TEXT NOT NULL DEFAULT 'editor',   -- per-channel role
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (channel_id, user_id)
);

// middleware.mjs — replaces the decorative resolver
export function requireChannelAccess(minRole = 'viewer') {
  const rank = { viewer: 0, editor: 1, admin: 2, owner: 3 };
  return async (req, res, next) => {
    const channelId = req.params.channelId || req.headers['x-channel-id'] || req.body?.channelId;
    if (!channelId) return res.status(400).json({ error: 'channel is required' });
    if (req.user.role === 'owner') { req.channelId = channelId; return next(); }   // owner sees all
    const m = await one({
      text: `SELECT role FROM channel_members WHERE channel_id=$1 AND user_id=$2`,
      values: [channelId, req.user.id],
    });
    if (!m || rank[m.role] < rank[minRole]) return res.status(404).json({ error: 'channel not found' });
    req.channelId = channelId;
    next();
  };
}
```

Then mount it on every router that has a `:channelId`: `app.use('/api/channels/:channelId', requireChannelAccess('viewer'), channelsRouter())`. Return **404, not 403** — a 403 confirms the channel exists.

**What to do right now, whichever you choose:** delete the `'default'` fallback. A resolver that invents an id is worse than no resolver, because it makes the absence of authorization look like authorization.

---

## BE-02 — P0 — Any user can mint a publish-capable API token; `channel_ids` is never enforced

**Where:** `apps/api/src/http/routes/users.mjs:67-107` (`tokensRouter`); `apps/api/src/http/middleware.mjs:44-57` (token auth).

**What:** `POST /api/tokens` has no `requireRole`. The scope list is validated against `['read','write','publish']` — that is, **any authenticated user may request `publish`** — and `channelIds` is accepted from the body with no validation. The token row stores both. Then:

- The token authenticates with the **minting user's role**, so a `viewer` who mints a token gets a `viewer` principal — but with `publish` scope.
- `auth.channelIds` is **never read anywhere in the API** (I grepped: zero hits outside `users.mjs`). So a token minted for channel A works on channel B.
- No `expires_at` is set, so every token is **permanent**.
- The token is returned once and stored as a SHA-256 hash, which is correct. But there is no "last used IP", no revocation on role change, and no way for an admin to see or revoke another user's tokens (`GET /api/tokens` filters `user_id = req.user.id`).

**Why it matters:** leaving a permanent, publish-capable bearer token in a CI config or a shell history is the normal way these things leak, and there is no expiry to bound the damage and no admin view to revoke it. The scope check in `middleware.mjs:144-152` is real and does work — which makes the missing channel binding the actual hole, not the scopes.

**Fix:**

```js
router.post('/', requireRole('editor'), h(async (req, res) => {
  const { name = 'token', scopes = ['read'], channelIds = [], expiresInDays = 90 } = req.body || {};
  // publish is an admin capability — a viewer/editor cannot self-grant it
  if (scopes.includes('publish') && req.user.role !== 'admin' && req.user.role !== 'owner') {
    return res.status(403).json({ error: 'publish scope requires admin' });
  }
  const valid = [...new Set(scopes.filter(s => ['read','write','publish'].includes(s)))];
  if (!valid.length) return res.status(400).json({ error: 'scopes must include read/write/publish' });
  if (!Array.isArray(channelIds)) return res.status(400).json({ error: 'channelIds must be an array' });
  for (const id of channelIds) {
    if (!(await one({ text: `SELECT 1 FROM channels WHERE id=$1`, values: [id] }))) {
      return res.status(400).json({ error: `unknown channel: ${id}` });
    }
  }
  const days = Math.min(365, Math.max(1, Number(expiresInDays) || 90));
  ...
  values: [..., new Date(Date.now() + days * 864e5)]
}));
```

and enforce the binding in the middleware, immediately after the scope checks:

```js
// middleware.mjs, inside requireAuth, for token principals
if (auth.via === 'api_token' && auth.channelIds?.length) {
  const requested = req.params.channelId || req.headers['x-channel-id'] || req.body?.channelId;
  if (requested && !auth.channelIds.includes(requested)) {
    return res.status(404).json({ error: 'channel not found' });
  }
}
```

Also add `GET /api/tokens/all` behind `requireRole('admin')` and a `DELETE /api/tokens/:id` variant that lets an admin revoke any token. Without them, a leaked token can only be revoked by the user who created it.

---

## BE-03 — P1 — Provider routes are ungated, and the mode-compatibility check is never called

**Where:** `apps/api/src/http/routes/providers.mjs` — `PUT /:id`, `DELETE /:id`, `POST /:id/test` have no `requireRole`; `assertProviderAllowedForMode` is exported at `:192` and **called from nowhere** (verified by grep across `apps/api/src`).

**What:** two distinct defects that combine badly:

**a) Any authenticated user can rewrite or delete provider configuration.** `PUT /api/providers/:id` accepts a new `base_url`, `model`, `extra`, and a new `secret` — the last of which is encrypted and stored. So a `viewer` can point the OpenAI-compatible adapter at a host they control, and every subsequent generation sends the decrypted API key to that host. That is credential exfiltration with three HTTP requests, and it is the most serious finding in Part 2 after BE-01/BE-02.

**b) The rule that a provider must be allowed for a mode is written but not wired.** `assertProviderAllowedForMode({ modeId, capability, providerId })` exists, reads the manifest, and would throw on a forbidden pairing — and nothing calls it. So the mode manifest, which `AGENTS.md` calls "the single source of truth for capabilities", is enforced on the *read* path (`capabilityAllowed` is used when listing engines) but **not on the write path**. A channel can be bound to a provider the manifest forbids, and the pipeline will then use it.

**Why it matters:** the manifest is the project's central invariant. An invariant that holds only where someone remembered is not an invariant — it is a convention with good documentation. This is the same failure mode as the tenancy guard.

**Fix:**

```js
import { requireRole } from '../middleware.mjs';

// reads can stay authenticated; writes are configuration
router.get('/', h(...));
router.post('/',        requireRole('admin'), h(...));
router.put('/:id',      requireRole('admin'), h(...));
router.delete('/:id',   requireRole('admin'), h(...));
router.post('/:id/test', requireRole('admin'), h(...));
```

Then call the check where the binding is made, not only where it is read:

```js
// domain/providers/registry.mjs — bindProvider()
assertProviderAllowedForMode({ modeId: channel.mode_id, capability, providerId });
```

and again in `pipeline/runner.mjs` immediately before the provider is invoked, so a binding made before a mode switch cannot slip through:

```js
if (!capabilityAllowed(channel.mode_id, capability)) {
  throw Object.assign(new Error(`mode ${channel.mode_id} does not allow ${capability}`), { status: 409 });
}
```

The second call is not redundant — it is the only one that covers the period between a binding and a mode change.

**Also worth fixing while in this file:** `base_url` accepts any URL. That is the same SSRF shape as CS-03, one layer up, and the consequence is worse because the request carries a decrypted secret. Allowlist `https:` and reject private ranges on save *and* before use.

> **Follow-on from BE-01, visible in the code above:** every audit call passes `channelId: req.channelId` — the value the dead resolver set to `'default'`. So **every audit row in the database is attributed to a channel called `default`**, or to whatever id the client happened to send in `X-Channel-Id`. The audit log is the one table where wrong attribution is the whole point of the table.

---

## BE-04 — P1 — Saving a prompt silently replaces the system prompt with the prompt's name

**Where:** `apps/api/src/domain/prompts/service.mjs:55`; `apps/api/src/db/migrations/002_webhooks_prompts.mjs:39-52`.

**What:** `prompt_templates` has columns `name`, `template`, `notes` — **there is no `system` column**. Custom templates store only the *user* message. Then `getActivePrompt()` does this:

```js
if (row) return { source: 'registry', id: row.id, version: row.version,
                  system: row.name,        // ← the human name becomes the system prompt
                  user: row.template, row };
```

So the moment anyone activates a custom prompt, the model receives:

```
system: "My script prompt v3"
user:   "Write a script about {{topic}}…"
```

instead of the carefully written `DEFAULT_SYSTEM`. There is no error, no warning, and no way for the user to notice except that output quality drops. The Prompts UI (`apps/web/app/settings/prompts/page.tsx`) invites exactly this: it exists to let people save and activate templates.

**Why it matters:** this is a silent quality regression on every mode, triggered by using a feature the product advertises. It also makes A/B testing prompts meaningless, because the variable under test (the system prompt) is being replaced by a constant string.

**Fix — add the column and preserve both halves:**

```js
// migration 009 (or 008 if you bundle)
ALTER TABLE prompt_templates ADD COLUMN IF NOT EXISTS system TEXT NOT NULL DEFAULT '';
UPDATE prompt_templates SET system = (SELECT name FROM prompt_templates p2 WHERE p2.id = prompt_templates.id) WHERE system = '';
```

No — that backfill would bake in the bug. The correct backfill is to copy the *default* system for that `(mode_id, stage)`, which lives in code, not SQL. So do the backfill in the migration's JS, where the defaults are importable:

```js
import { defaultTemplate } from '../domain/prompts/service.mjs';

export async function up({ sql }) {
  await sql`ALTER TABLE prompt_templates ADD COLUMN IF NOT EXISTS system TEXT NOT NULL DEFAULT ''`;
  const rows = await sql`SELECT id, mode_id, stage FROM prompt_templates WHERE system = ''`;
  for (const r of rows) {
    const d = defaultTemplate(r.mode_id, r.stage);
    await sql`UPDATE prompt_templates SET system = ${d.system} WHERE id = ${r.id}`;
  }
}
```

Then split them in the service, and render both:

```js
if (row) {
  const d = defaultTemplate(modeId, stage);
  return {
    source: 'registry', id: row.id, version: row.version,
    system: row.system || d.system,       // fall back to the real default, never the name
    user: row.template,
    row,
  };
}
```

And surface a warning when a stored `system` is empty so it is visible in the readiness view rather than silently degraded.

---

## BE-05 — P1 — Webhook secrets are stored in plaintext while every other secret is encrypted

**Where:** `apps/api/src/domain/webhooks/service.mjs` (`createWebhook`, `signPayload`); `apps/api/src/db/migrations/002_webhooks_prompts.mjs:10-21` (`webhooks.secret TEXT`).

**What:** provider secrets and platform tokens go through `security/crypto.mjs` into `*_encrypted` columns. Webhook signing secrets are written to a plain `TEXT` column and read back verbatim to compute the HMAC. So a database dump — the very artifact `adminRouter`'s backup endpoint produces — contains every webhook secret in clear text, and each of those secrets is enough to forge a delivery that a customer's endpoint will accept as genuine.

Two more gaps in the same subsystem:

- **`webhook_deliveries` has no retry.** A row is written with a status and a response code; nothing re-attempts a failed delivery. A 30-second outage at the receiver loses the event permanently.
- **No outbox.** Delivery is attempted inline with the originating request. A slow receiver (5 s timeout) blocks the API response, which is the same class of problem as CS-08: user-facing latency coupled to a third party.

**Fix:**

```js
// store the same way providers do
secret_encrypted: encrypt(secret),
secret_hint: secretHint(secret),

// read only at signing time, never in a list response
const { secret_encrypted } = await one({ text: `SELECT secret_encrypted FROM webhooks WHERE id=$1`, values: [id] });
const secret = decrypt(secret_encrypted);
```

Migration for existing rows: encrypt in place, drop the plaintext column:

```js
const rows = await sql`SELECT id, secret FROM webhooks WHERE secret IS NOT NULL`;
for (const r of rows) {
  await sql`UPDATE webhooks SET secret_encrypted = ${encrypt(r.secret)} WHERE id = ${r.id}`;
}
await sql`ALTER TABLE webhooks DROP COLUMN secret`;
```

Then add the outbox: on event, `INSERT INTO webhook_deliveries (…, status='pending', attempts=0, next_attempt_at=now())` and return immediately. A worker claims due rows with `FOR UPDATE SKIP LOCKED`, delivers with a 5-second timeout, and applies backoff `1m, 5m, 30m, 2h, 6h` up to five attempts. That is the same claim pattern the job scheduler already uses (see BE-14), so it is a familiar shape rather than new machinery.

---

## BE-06 — P1 — Backup is a full JSON dump of every table, including encrypted blobs

**Where:** `apps/api/src/domain/backup/service.mjs`; `apps/api/src/http/routes/admin.mjs:18-40`.

**What:** `POST /api/admin/backup` serialises the whole database to a JSON file in the data directory. `POST /api/admin/restore` reads that file and **`TRUNCATE`s the tables with `CASCADE`** before re-inserting. The route is admin-gated, which is correct, but:

- **The dump is not encrypted**, and it contains `provider_configs.secret_encrypted`, `platform_accounts.*`, `users.password_hash`, `api_tokens.token_hash`, and now `webhooks.secret`. So the file is a credential store wearing a `.json` extension. Anyone who can read the data directory (a backup agent, a misconfigured volume mount, `docker cp`) has everything.
- **`restore` trusts the file completely.** No schema version, no integrity check, no transactional boundary around the truncate. A truncated or hand-edited file leaves the database emptied and half-refilled, with no way back. This is the single most destructive operation in the product and it has the least validation.
- **No pre-restore snapshot.** A restore that turns out to be wrong cannot be undone.

**Fix, in priority order:**

1. **Encrypt the dump** with the same key material, or write it as `pg_dump` piped through `gpg --symmetric` — anything is better than plaintext. If it stays JSON, at minimum encrypt the `*_encrypted` and `*_hash` columns' parent rows and record that the file requires `APP_ENCRYPTION_KEY` to restore.
2. **Validate before truncating**: a `{ version, createdAt, tableCounts, checksum }` header, a schema-version check against `_migrations`, and a row-count comparison before any `TRUNCATE` runs.
3. **Wrap the whole restore in one transaction**, and refuse if any table's expected count does not match the file:

```js
await tx(async (q) => {
  await assertCountsMatch(q, dump);
  for (const t of TABLES) await q(`TRUNCATE TABLE ${t} CASCADE`);
  for (const [t, rows] of Object.entries(dump.tables)) await insertRows(q, t, rows);
});
```

`TRUNCATE` is transactional in Postgres, so this actually works — the current code just does not do it.
4. **Snapshot first.** `POST /restore` should write `pre-restore-<timestamp>.json` before touching anything, and refuse if it cannot.

---

## BE-07 — P1 — Development fallbacks that will eventually run in production

**Where:** `apps/api/src/config.mjs` (database URL fallback); `apps/api/src/security/crypto.mjs` (fixed dev key); `apps/api/src/app.mjs:24` (`assertProductionConfig()`).

**What:** `assertProductionConfig()` exists and is called at app construction, which is the right place. But the fallbacks it guards are worth auditing, because the failure mode is silent:

- A **fixed development encryption key** is used when `APP_ENCRYPTION_KEY` is absent. Every secret written under that key is readable by anyone with the source — and if the app later starts with a real key, all previously written secrets fail to decrypt, so the operator's natural response is to remove the key again. That turns a misconfiguration into a permanent, invisible weakness.
- A **dev database URL fallback** means accidentally omitting `DATABASE_URL` connects to a local database that may or may not exist, or — worse — exists and is the one the operator has been using for real data.
- `config.isProd` is presumably `NODE_ENV === 'production'`. A process started with `node dist/index.js` and no `NODE_ENV` is therefore *not* production, so `assertProductionConfig()` passes and `strict-transport-security` is never set.

**Fix:** make the fallbacks loud and one-way:

```js
if (!process.env.APP_ENCRYPTION_KEY) {
  if (config.isProd) throw new Error('APP_ENCRYPTION_KEY is required in production');
  console.warn('[config] using the DEVELOPMENT encryption key — every stored secret is world-readable. Never use this database for real data.');
}
```

And invert the production check so that *absence* of `NODE_ENV` in a packaged build is treated as production:

```js
const isProd = process.env.NODE_ENV !== 'development' && process.env.NODE_ENV !== 'test';
```

Fail-open on `NODE_ENV` is exactly the wrong default for a security switch.

---

## BE-08 — P1 — Query errors log their parameter values, including tokens and hashes

**Where:** `apps/api/src/db/pool.mjs:25-33` and the duplicate `diag()` at `:35-37`.

```js
console.error('[db:query-error]', err.message, '|| SQL:', …,
              '|| VALUES:', JSON.stringify(statement.values)?.slice(0, 200));
```

**What:** every failing query dumps its parameters to stderr. That is enormously useful — and it means the following end up in logs:

- `sha256(token)` and `invite_token` on any `api_tokens` / `users` query that errors,
- `scrubbed` values from `app_settings`,
- the decrypted-then-used *encrypted* blobs (less bad, but still secret material),
- any user-supplied PII in `productions`, `content_ideas`, `audience_comments`.

The project rule is "never log decrypted secrets". This does not log *decrypted* secrets, but it logs credential material that is one step from being a secret, in the one place nobody scrubs: the error log that gets pasted into a support ticket.

`diag()` is a byte-for-byte duplicate of the inline log and is never called — dead code that will drift.

**Fix:** log the shape, not the values:

```js
function redact(values = []) {
  return values.map(v => {
    if (v == null) return v;
    const s = String(v);
    if (s.length > 40 || /^[0-9a-f]{64}$/.test(s) || /^v\d+:/.test(s)) return `<${typeof v}:${s.length}>`;
    return s.slice(0, 40);
  });
}
console.error('[db:query-error]', err.message, '|| SQL:', … , '|| VALUES:', redact(statement.values));
```

Delete `diag()`. Keep one code path so the redaction cannot be bypassed by someone adding a second logger later.

---

## BE-09 — P2 — Origin trust is a wildcard on a service anyone can obtain

**Where:** `apps/api/src/http/middleware.mjs:73-84`.

```js
const defaultTrusted = ['*.trycloudflare.com', '*.space-z.ai', 'localhost', '127.0.0.1'];
```

**What:** `*.trycloudflare.com` is a **free, instant, anonymous** tunnel domain — anyone can mint a subdomain in seconds. So the origin check treats any attacker-controlled host as trusted. The comment correctly notes that the CSRF token must still be valid, so this is defence-in-depth rather than a breach on its own; but a defence that accepts every attacker is not a defence, and it removes the one control that catches a CSRF-token leak.

The same list also trusts `localhost` and `127.0.0.1` in production, where the app is never served from there.

**Fix:** default to *nothing* and require configuration:

```js
const trustedOrigins = (process.env.APP_TRUSTED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
const devOnly = config.isProd ? [] : ['localhost', '127.0.0.1'];
const allTrustedOrigins = [...new Set([...trustedOrigins, ...devOnly])];
```

If the sandbox preview genuinely needs the wildcard, gate it on a flag that cannot be set in production: `if (process.env.CCA_ALLOW_TUNNEL === '1' && !config.isProd)`.

---

## BE-10 — P2 — The in-memory rate limiter leaks memory and is per-process

**Where:** `apps/api/src/http/middleware.mjs:181-194`.

```js
const buckets = new Map();
export function rateLimit({ key, limit, windowMs }) { … buckets.set(k, b); … }
```

**What:** entries are only reset when the same key is seen again. A key that hits once and never returns stays in the map forever. Since the key for login is the client IP, a scanner or a botnet sweeping IPv6 creates one entry per address — unbounded growth in a long-running process. There is also no sweep timer and no `max` size.

Second issue: the limiter is a module-level `Map`, so it is per-process. Behind two instances it becomes twice as permissive, and behind a load balancer with sticky routing it is arbitrary. That matters for the login brute-force guard the comment says it implements.

**Fix:** bound it and sweep it:

```js
const MAX_BUCKETS = 10_000;
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (now > b.reset) buckets.delete(k);
}, 60_000).unref();

if (buckets.size >= MAX_BUCKETS) { /* evict oldest or reject */ }
```

And note in the comment that this is a single-process guard — for multi-instance, move the counter to Postgres (`INSERT … ON CONFLICT DO UPDATE … RETURNING count`) where it is also durable across restarts.

---

## BE-11 — P1 — The pipeline imports code from outside the application boundary, and shells out to Python

**Where:** `apps/api/src/pipeline/stages.mjs:178-179` and `:537`:

```js
const { wordsFromCues } = await import('../../../../harnesses/stickman/clock.mjs');
const { searchBroll }   = await import('../../../../harnesses/_shared/index.mjs');
// and at :511-520
execFile('python3', args, { timeout: 90_000, cwd: root }, …)
```

**What:** `harnesses/` is a set of vendored kits, explicitly out of the deployable application (it is not a workspace package, it is not in `apps/`, and it is not covered by any test in `apps/api/test`). `stages.mjs` reaches three levels above `apps/api` to import from it. Consequences:

1. **The API cannot be deployed without `harnesses/`.** A Docker image that copies `apps/` and `packages/` breaks at runtime with `ERR_MODULE_NOT_FOUND`, on the specific stage that uses it — which is a *generation* stage, so productions fail mid-pipeline.
2. **Nothing type-checks or tests that import.** There is no build step for it and no test coverage for `wordsFromCues`.
3. **`python3 scripts/thumbnail.py`** is a hard dependency on the host having Python with the right libraries (Pillow is implied). It is not in any install step I could find, and it fails at 90 seconds per attempt. The `scripts/` path is resolved relative to a `root` that assumes a monorepo checkout.

**Why it matters:** this is the deployment boundary leaking. Everything else in `apps/api` is self-contained; this is not, and it fails late (deep in a generation run) and only on the machines that matter.

**Fix:** move the two functions into `packages/` as a real workspace package and vendor the Python as a Node implementation.

```js
// packages/media-utils/src/index.mjs
export function wordsFromCues(cues) { … }   // copied, with a test
export function searchBroll(query, opts) { … }
```

```json
// packages/media-utils/package.json — a real workspace dependency
{ "name": "@cca/media-utils", "type": "module", "exports": { ".": "./src/index.mjs" } }
```

For the thumbnail, either (a) use FFmpeg's `thumbnail` filter and drop Python entirely — `ffmpeg -i in.mp4 -vf "thumbnail,scale=720:-2" -frames:v 1 out.jpg` is one call and removes the dependency — or (b) keep Python but add it to a documented install step, a startup probe, and a `available: false` reason in the engine status. Given the project's own rule about no silent fallbacks, (a) is the cleaner answer.

---

## BE-12 — P2 — The CLI and the MCP server both claim capabilities they do not have

**Where:** `apps/cli/bin/cca.mjs:127-134`, `:209-212`; `apps/api/src/mcp/server.mjs` (`publish_now`).

**What:** two separate honesty problems in the two non-web clients:

**a) `cca publish` does not publish.**

```js
case 'publish': {
  const res = await api(`/api/channels/${channelId}/productions/${productionId}/approve`, 'POST', …);
  console.log(`✓ approved; ${res.targets?.length || 0} publish target(s) created`);
}
```

It calls `approve`, which creates publish targets. Nothing is sent to YouTube or TikTok. The help text at `:209` says `publish <productionId>   approve → publish targets`, which is *almost* honest, but the command name and the success line ("✓") read as "it published". A user who scripts this will believe their video is live.

**b) The MCP `publish_now` tool is a no-op stub.** `mcp/server.mjs` exposes a publishing tool to MCP clients without a corresponding implementation, so an agent calling it gets a success-shaped response and no publication. For an agent-facing surface this is worse than the CLI case, because the caller cannot see the code.

**Why it matters:** the project's stated rule is "fail closed: simulated/placeholder output can never be approved or published." A client that *reports* publication without performing it is the same violation, one layer out.

**Fix:** make the CLI do what its name says, or rename it.

```js
case 'publish': {
  // approval is a separate, explicit step — publishing requires it
  const res = await api(`/api/channels/${channelId}/productions/${productionId}/publish`, 'POST', {});
  console.log(`✓ published to ${res.targets?.map(t => t.platform).join(', ') || 'no targets'}`);
}
case 'approve': {
  const res = await api(`/api/channels/${channelId}/productions/${productionId}/approve`, 'POST', { notes: 'approved via CLI' });
  console.log(`✓ approved; ${res.targets?.length || 0} target(s) queued`);
}
```

and in the MCP server, do not register a tool whose implementation is a stub:

```js
if (typeof publishProduction !== 'function') {
  // do not expose the tool at all — an absent tool is honest, a lying one is not
}
```

If the tool must exist for discovery, it should return `{ ok: false, error: 'publishing is not implemented in this build' }` rather than a success shape.

---

## BE-13 — P2 — `packages/shared` has drifted from the manifests and is imported by nobody

**Where:** `packages/shared/src/index.mjs` (`MODE_IDS`); `apps/api/src/domain/modes/manifests.mjs`; `apps/api/package.json` (declares the dependency).

**What:** `packages/shared` exports `MODE_IDS`, which no longer matches the mode ids in the manifest — the manifest is authoritative and the package is a stale copy. `packages/style-engines` is in a similar position. The API declares `@cca/shared` as a dependency and never imports it (verified by grep).

**Why it matters:** a second source of truth for the single most important list in the system is a slow-acting bug. The moment someone imports `MODE_IDS` from the package "because it is shared", they get a list that omits modes and the manifest check rejects valid input. There is also no CI step that would catch the drift.

**Fix:** one of two, decided deliberately:

- **Delete `packages/shared`'s mode list** and re-export from the manifest, so there is exactly one definition:
  ```js
  export { MODE_IDS } from '../../apps/api/src/domain/modes/manifests.mjs';
  ```
  This inverts the dependency (a package reaching into an app), which is ugly but truthful.
- **Move the manifest into `packages/shared`** and have the API import it from there. That is the correct direction: capabilities are shared vocabulary, not app internals.

Either way, add a test that asserts the two agree, so the drift cannot silently return:

```js
test('MODE_IDS matches the manifest', () => {
  assert.deepEqual([...MODE_IDS].sort(), manifestModeIds().sort());
});
```

---

---

## BE-14 — P1 — Job leases are never renewed, so a long generation runs twice

**Where:** `apps/api/src/workers/index.mjs:18-34` (`claimJob`), `:73-77` (`reclaimExpiredLeases`), `:124-138` (`schedulerTick`).

**What:** the claim is a correct `FOR UPDATE SKIP LOCKED` … and then the lease is set to five minutes and **never touched again**:

```js
lease_until = now() + interval '5 minutes'      // set at claim
// … nothing between claim and finishJob updates it
```

Meanwhile the scheduler tick, every 60 seconds, does:

```js
await query({ text: `UPDATE jobs SET status='queued', lease_until=NULL, locked_by=NULL
                     WHERE status='running' AND lease_until < now()` });
```

A generation job that takes longer than five minutes — which is most of them, since the pipeline renders video — is therefore declared abandoned while it is still working. It is requeued, a second `generationTick` claims it, and **two concurrent runs of the same generation_job proceed against the same production row.** Both write progress, both render, both insert scenes; the loser overwrites the winner's rows. Attempts increment each time, so a job that legitimately takes 12 minutes dies as `dead` after `max_attempts` while the first run is still going.

The same file has three other scheduling defects worth fixing in the same pass:

- **Publish targets are re-enqueued every tick.** `schedulerTick` selects `status IN ('queued','scheduled') AND scheduled_for <= now()` and enqueues a publish job for each — with no idempotency key, unlike `enqueueGeneration` which has one. `executePublishTarget` happens to no-op if the status is no longer `queued`/`scheduled`, which is the only reason this is not a duplicate-publish incident. It is still an unbounded job-table leak, and it **fights `failTarget`'s own backoff**: `planner.mjs:174` sets `status='scheduled', scheduled_for = now() + backoff`, and the scheduler picks it back up on the very next tick, so the backoff is decorative.
- **Publish jobs carry `channel_id: null`** (`:130`), so every publish job row is unattributed — invisible to any channel-scoped query, and the tenancy guard cannot even see it.
- **One job per tick.** `generationTick()` claims exactly one job and returns. With `workerIntervalMs` defaulting to 30 s and the tick at `max(5000, 30000/3)` = 10 s, throughput is capped at six jobs per minute for the whole instance regardless of how many channels are due. That is fine today and wrong the moment there are real users.

**Fix:** renew the lease, and make the scheduler idempotent.

```js
// claimJob stays; add a heartbeat the runner awaits between stages
export async function renewLease(jobId, workerId) {
  await query({
    text: `UPDATE jobs SET lease_until = now() + interval '5 minutes'
           WHERE id=$1 AND locked_by=$2 AND status='running'`,
    values: [jobId, workerId]
  });
}
```

Call it from `runGenerationJob` on every stage boundary (the pipeline already emits progress per stage — hook the renewal to the same place), and make the reaper age-aware so it can distinguish "slow" from "dead":

```js
// reclaim only when the lease is genuinely stale, and record why
UPDATE jobs SET status='queued', last_error='lease expired', lease_until=NULL, locked_by=NULL
WHERE status='running' AND lease_until < now()
```

With a heartbeat that is a correct reaper rather than a race. Without one, no amount of tuning helps — the lease duration is a guess about how long rendering takes.

Then give publish enqueueing the same idempotency the generation path has:

```js
const idem = `publish|${t.id}`;
const existing = await one({
  text: `SELECT id FROM jobs WHERE payload->>'publishTargetId'=$1 AND status IN ('queued','running')`,
  values: [t.id]
});
if (existing) continue;
```

and drop `failTarget`'s own `scheduled_for` retry (or drop the scheduler's), so exactly one thing owns retry timing. Two retry mechanisms in one state machine is how publishes get sent three times.

Finally, make `generationTick` drain a small batch (`for (let i = 0; i < 3; i++) { … }`) rather than one, so a restart backlog is not measured in hours.

---

## BE-15 — P2 — The inspiration routes are unmetered, unscoped, and each call can spend real money

**Where:** `apps/api/src/http/routes/inspiration.mjs` (all eight routes); `apps/api/src/domain/inspiration/service.mjs`.

**What:** none of these routes call `requireRole`, and none of them scope by channel:

| route | effect |
| --- | --- |
| `GET /api/inspiration` | every target on the instance, for every user including `viewer` |
| `POST /api/inspiration` | creates a target from any URL (same SSRF shape as CS-03, one subsystem over) |
| `DELETE /api/inspiration/:id` | deletes any target and, presumably, its briefs |
| `POST /api/inspiration/:id/briefs` | **runs an LLM for `count` briefs**, on demand, with no limit |

The last one is the one that costs money. `count` comes straight from the body. Nothing caps it, nothing rate-limits it, and nothing checks that the caller's role includes spending. A `viewer` can loop that endpoint and bill the operator's OpenAI key at whatever rate the endpoint accepts.

`inspirationBriefs`/`inspiration_targets` are also **not in the CI tenancy guard's table list** (see Part 5), so even the weak invariant does not cover them.

**Fix:** treat it exactly like generation, because it is generation:

```js
router.get('/',    requireRole('viewer'), h(...));
router.post('/',   requireRole('editor'), h(...));
router.delete('/:id', requireRole('editor'), h(...));
router.post('/:id/briefs', requireRole('editor'), rateLimit({
  key: r => `insp:briefs:${r.user.id}`, limit: 10, windowMs: 60_000
}), h(async (req, res) => {
  const count = Math.max(1, Math.min(10, Number(req.body?.count) || 3));
  const channelId = req.body?.channelId;
  if (!channelId) return res.status(400).json({ error: 'channelId required' });
  …
}));
```

And validate the target URL with the same allowlist CS-03 introduces, since `createTarget` fetches it.

---

## BE-16 — P2 — `GET /api/settings` is open to every role, and `app_settings` is a lossy string store

**Where:** `apps/api/src/http/routes/users.mjs:115-133` (`settingsRouter`); `app_settings` in `001_core.mjs:479`.

**What:** two problems in fifteen lines.

**a) The read is ungated while the write is admin.** `PUT /` has `requireRole('admin')`; `GET /` has nothing. So the asymmetry itself tells you the read was considered safe — but `app_settings` is the instance-wide configuration store, and it is the natural place for future secrets. Today it holds retention policy and timestamps (from the retention worker and `002_webhooks_prompts.mjs:79`), so the immediate exposure is small. The design exposure is not: the next person to add `smtp.password` or `analytics.key` to this table will assume the table is admin-only because the write is.

**b) The store is `TEXT` and the write path stringifies everything.**

```js
values: [String(key).slice(0, 60), String(value).slice(0, 2000)]
```

So `{ retention: { days: 30 } }` is silently stored as `"[object Object]"`; a value over 2000 characters is silently truncated; `true` becomes `"true"` and reads back as the string, not the boolean; and there is no validation that a key is one the application reads. The retention worker then does `Number(r.value)` on values that may be `"[object Object]"` → `NaN` → `prune(text, NaN)` → an `interval` of `NaN days` → a Postgres error caught by `.catch(() => {})` in some paths.

**Fix:**

```js
router.get('/', requireRole('admin'), h(...));

router.put('/', requireRole('admin'), h(async (req, res) => {
  const ALLOWED = new Set(['retention.days', 'retention.keep_productions', 'scheduler.paused']);
  const entries = Object.entries(req.body || {});
  for (const [key] of entries) {
    if (!ALLOWED.has(key)) return res.status(400).json({ error: `unknown setting: ${key}` });
  }
  for (const [key, value] of entries) {
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
      return res.status(400).json({ error: `${key} must be a scalar` });
    }
    await query({
      text: `INSERT INTO app_settings (key, value, description) VALUES ($1,$2,$3)
             ON CONFLICT (key) DO UPDATE SET value=$2, updated_at=now()`,
      values: [key, String(value), 'set via API'],
    });
  }
  res.json({ ok: true, updated: entries.map(([k]) => k) });
}));
```

An allowlist is the important half. Without it, `app_settings` is an arbitrary key/value store writable by an admin and silently readable by everyone, and the failure appears as `NaN` three subsystems away.

---

## BE-17 — P2 — Notifications are half-wired: an SSE hub nothing consumes, and read-state anyone can change

**Where:** `apps/api/src/app.mjs:21` (`const sseHub = new SseHub()`); `apps/api/src/http/routes/notifications.mjs:51` (`GET /stream`); `apps/api/src/domain/notifications/service.mjs` (`markRead`); `apps/web` (no `EventSource` anywhere — verified by grep).

**What:** three layered problems:

1. **The web app never subscribes.** There is no `EventSource` in `apps/web`, so `GET /api/notifications/stream` exists, is maintained, and has no client. Users get notifications by polling or on navigation. The code reads as if realtime is done.
2. **It is process-local anyway.** `sseHub` is a module-level singleton in one Node process. `notify()` broadcasts only to sockets held by the process that wrote the row. Run two instances and a notification raised on instance A never reaches a client on instance B — the classic reason notification fan-out needs `LISTEN/NOTIFY` (which Postgres gives you for free) rather than an in-process `EventEmitter`.
3. **`markRead(id)` has no ownership check.** Any authenticated user can `POST /api/notifications/<any-id>/read`. The blast radius is small (you can mark someone else's toast as read — but note `listNotifications` filters `user_id IS NULL OR user_id = $1`, so in a multi-user install these ids are guessable and the marking is cross-user). `markAllRead(userId)` does scope correctly, which shows the intent; `markRead` just forgot.

**Fix:** make the hub durable and the state private.

```js
// subscribe to the DB, not to this process
await query({ text: `LISTEN notifications` });
pool.on('notification', msg => {
  const n = JSON.parse(msg.payload);
  sseHub.broadcast(n, n.channel_id);
});

// notify() writes the row, then notifies every process
await query({ text: `SELECT pg_notify('notifications', $1)`, values: [JSON.stringify(payload)] });

// markRead must be scoped
UPDATE notifications SET status='read'
WHERE id=$1 AND (user_id IS NULL OR user_id=$2)
```

And either consume the stream in `apps/web` (an `EventSource` in the app shell, with a banner/toast on `level: 'error'`) or delete the endpoint. Half-wired realtime is worse than polling, because it looks finished.

---

## BE-18 — P2 — The error handler leaks internal detail and returns SQLSTATE codes as the user-facing message

**Where:** `apps/api/src/http/middleware.mjs` — `errorHandler()`.

```js
const status = err.status || 500;
res.status(status).json({ error: err.code || err.message, detail: err.detail || undefined });
```

**What:** for a thrown `Error('ffmpeg exited with code 1: …')` there is no `status`, so it becomes a 500 **and the full internal message is returned to the client**. That is how stack-adjacent detail (paths, command lines, sometimes host names) reaches a browser.

The other half is subtler and worse: `err.code` wins over `err.message`, and Postgres errors have a `code` — SQLSTATE. So a unique-violation surfaces as:

```json
{ "error": "23505" }
```

with HTTP **500**, when the correct answer is 409 with a message. The client cannot distinguish "you sent a duplicate" from "the server is broken", and the web app's error rendering shows a five-character number. Every `catch` block in the frontend that special-cases `error.status === 400` will miss it.

**Fix:**

```js
const PG_CODES = {
  '23505': [409, 'already exists'],
  '23503': [409, 'referenced row is missing'],
  '23514': [400, 'value failed a validation rule'],
  '22P02': [400, 'malformed value'],
  '57014': [503, 'the query timed out'],
};

export function errorHandler() {
  return (err, req, res, _next) => {
    let status = err.status;
    let message = err.message;
    if (!status && PG_CODES[err.code]) { [status, message] = PG_CODES[err.code]; }
    status ||= 500;
    if (status >= 500) {
      const ref = req.id || crypto.randomUUID().slice(0, 8);
      console.error('[api:error]', ref, req.method, req.path, err);
      // never echo internals; give the operator a handle instead
      return res.status(500).json({ error: 'internal error', ref });
    }
    res.status(status).json({ error: message, detail: err.detail });
  };
}
```

The `ref` is worth the three lines: today a user reporting a failure cannot give you anything that identifies the log line, because nothing correlates the response with the log.

---

## BE-19 — P3 — Dead code and duplicated sources of truth, in one list

These are individually small. They matter because each one is a place a future change will be made in the wrong copy.

| location | what | why it is a problem |
| --- | --- | --- |
| `apps/api/src/engines/registry.mjs:16` | `probeModule()` defined, never called | readiness is decided by `existsSync`-style checks elsewhere (see CS-11) |
| `apps/api/src/db/pool.mjs:35-37` | `diag()` duplicated from the inline query-error log | second logger, no redaction (BE-08) |
| `middleware.mjs` `channelResolver()` | writes `req.channelId`, read by nobody | makes absence of authorization look like authorization (BE-01) |
| `providers.mjs:192` | `assertProviderAllowedForMode()` exported, never imported | the manifest invariant is enforced on read, not write (BE-03) |
| `packages/shared` `MODE_IDS` | stale copy of the manifest's mode list | second source of truth for the central list (BE-13) |
| `apps/cli` `publish` | calls `approve` (BE-12) | command name lies |
| `apps/api/src/mcp/server.mjs` `publish_now` | no-op stub | agent-facing surface lies (BE-12) |
| `apps/web/.next/` | build output (untracked, gitignored — **not** a problem) | noted only so it is not "fixed" |
| `legacy/` | superseded app, kept | fine — but see Part 4, it still creates a second place to look |

**Fix:** delete the first five rather than annotating them. A dead function that enforces nothing is a liability, because the next reader assumes the enforcement exists somewhere.

# Part 3 — Web app

## 3.1 The shape of it

```
apps/web/app/
  layout.tsx            root shell, fonts, globals.css
  page.tsx              landing / redirect
  login/ setup/         unauthenticated
  overview/             instance dashboard (analytics, channels, notifications)
  clips/                Clip Studio  ← Part 1 §1.6
  inspiration/          channel study + briefs
  notifications/        inbox
  settings/             layout + index + audit + prompts + providers + readiness + users
  channels/new/         8-step wizard (708 lines, one component)
  channels/[id]/        overview + content + calendar + pipeline + engagement + settings (631)
components/
  app-shell.tsx (379)   sidebar, channel switcher, notification bell
  auth-gate.tsx         session guard + meCache
  channel-*.tsx         per-tab panels
  mode-views.tsx (313)  per-mode detail rendering
lib/api.ts              fetch wrapper, formatters, useApi
```

Six and a half thousand lines of client code, no component library, no cache, no state manager, no test file. That is a legitimate architecture for this size — React + Tailwind done directly is fast to change and has no dependency risk. The findings below are about the three things that architecture must still get right: **request lifecycle**, **shared state**, and **design tokens**. All three are currently handled by convention, and the convention has already drifted.

---

## WE-01 — P1 — `useApi` has no request lifecycle: no abort, no timeout, no ordering

**Where:** `apps/web/lib/api.ts:110-129`.

```js
useEffect(() => {
  let alive = true;
  if (!path) { setLoading(false); return; }
  setLoading(true);
  api<T>(path)
    .then(d => { if (alive) { setData(d); setError(null); } })
    .catch(e => { if (alive) setError(e.message); })
    .finally(() => { if (alive) setLoading(false); });
  return () => { alive = false; };
}, [path, tick, ...deps]);
```

Four separate defects in fifteen lines:

**a) `alive` guards unmount, not ordering.** Two refreshes in flight — the polling tabs make this routine — resolve in whatever order the network returns them. The older response overwrites the newer one, so a page can show pre-update data *after* it showed post-update data, and stay that way until the next poll. The fix is a sequence number or `AbortController`, not a boolean.

**b) No `AbortController`, so a navigation leaves the request running.** Every tab switch abandons an in-flight fetch that continues to completion. On the polling pages (`clips` at 4 s, `inspiration` at 3 s, `pipeline` at 4 s) this is a steady background load with no consumer.

**c) No timeout.** `api()` calls `fetch` with no `signal` and no timeout, so a request to a hung API never settles, `loading` stays `true` forever, and the page shows a spinner for eternity with no way out but a reload. Combined with BE-14 (a worker that can wedge) this is a real state, not a hypothetical.

**d) `[...deps]` — a variable-length dependency array.** React requires the dep array length to stay constant between renders; a caller that passes `deps` conditionally, or an object, gets either a warning or an infinite loop (`{} !== {}` every render → refetch every render → render). There is no eslint rule enabled to catch it (Part 6: the lint step cannot fail the build), and no page fails visibly enough for anyone to notice.

**Fix:** give the hook a real lifecycle.

```ts
export function useApi<T = any>(path: string | null, opts: { deps?: unknown[]; timeoutMs?: number } = {}) {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>(
    { data: null, error: null, loading: !!path }
  );
  const [tick, setTick] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    if (!path) return;
    const id = ++seq.current;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), opts.timeoutMs ?? 20_000);
    setState(s => ({ ...s, loading: true }));
    api<T>(path, { signal: ctl.signal })
      .then(data => { if (id === seq.current) setState({ data, error: null, loading: false }); })
      .catch(err => {
        if (id !== seq.current) return;               // stale — a newer request owns the UI
        const msg = err.name === "AbortError" ? "the request timed out" : err.message;
        setState(s => ({ ...s, error: msg, loading: false }));
      })
      .finally(() => clearTimeout(timer));
    return () => { ctl.abort(); clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, tick, ...(opts.deps ?? [])]);
  ...
}
```

and in `api()`, pass the signal through (`fetch(path, { ...init, headers, credentials: "same-origin", signal: init.signal })`) and add a default timeout there too, so non-hook callers are covered.

---

## WE-02 — P1 — Every screen polls, at its own interval, forever, including in a hidden tab

**Where:** nine `setInterval` sites (verified by grep):

| file | interval | what it refetches |
| --- | --- | --- |
| `app/clips/page.tsx:62` | 4 s | the whole import list |
| `app/clips/page.tsx:275` | 4 s | **each row separately**, on top of the above |
| `app/clips/page.tsx:434` | 1 s | a clock, to re-render elapsed time |
| `app/inspiration/page.tsx:26` | 3 s | targets |
| `components/channel-pipeline.tsx:30` | 4 s | jobs |
| `components/channel-pipeline.tsx:36` | 15 s | jobs **and** productions |
| `components/app-shell.tsx:226` | 30 s | notifications |
| `app/overview/page.tsx:34` | 180 s | analytics sync |
| `components/channel-overview.tsx:24` | ? | channel metrics |

None of them: pause when `document.hidden`, add jitter, back off after a failure, or stop after N consecutive errors. So a user who leaves the Clip Studio tab open overnight makes ~21,600 requests to `/api/clips` and, if one import is in flight, another ~21,600 to its status endpoint — from one tab. Ten tabs is 430,000. That is the load that makes the API's single-threaded FFmpeg job runner (CS-08) look like the problem.

It also cannot be fixed by lowering the interval, because the polling exists for a real reason: there is no push. Part 2's BE-17 shows the push channel already exists on the server and is unused.

**Fix, in order of value:**

1. **Consume the SSE stream that already exists.** One `EventSource('/api/notifications/stream')` in the app shell, and have Clip Studio's import events fan out through the same hub. Replace the 4 s poll with "refetch when an event for this import arrives," and keep a 60 s safety poll as a fallback.
2. **Until then, make one shared poller.** A single interval per data key, subscribed by every component that wants it:

```ts
const polls = new Map<string, { timer: number; subs: Set<() => void> }>();
export function usePoll(path: string, ms: number) {
  const { refresh, ...rest } = useApi(path);
  useEffect(() => {
    let entry = polls.get(path);
    if (!entry) {
      const timer = window.setInterval(() => {
        if (document.hidden) return;                 // no work for a tab nobody is looking at
        entry!.subs.forEach(fn => fn());
      }, ms);
      entry = { timer, subs: new Set() };
      polls.set(path, entry);
    }
    entry.subs.add(refresh);
    return () => { entry!.subs.delete(refresh); if (!entry!.subs.size) { clearInterval(entry!.timer); polls.delete(path); } };
  }, [path, ms, refresh]);
  return rest;
}
```

3. **Kill the per-row poll in `clips/page.tsx:275`.** The list already refreshes at the same 4 s; the row poll is pure duplication that multiplies by the number of rows in flight.

---

## WE-03 — P1 — The session cache is module-level, and the CSRF token never refreshes

**Where:** `apps/web/components/auth-gate.tsx:17` (`let meCache: any = null`), `:25-34`; `apps/web/lib/api.ts:6` (`let csrfToken: string | null = null`).

**What:** `meCache` was added to stop a "Loading studio…" flash on every client-side navigation, which is a real problem and a reasonable fix for it. The consequences were not followed through:

- **It is never invalidated except on explicit logout.** `clearAuthCache()` has exactly one caller (`app-shell.tsx:93`). So if a session expires, is revoked server-side, or the user's role is changed by an admin, every open tab keeps rendering `view` from the cache — including navigation links the role no longer permits — until a full reload. The page looks signed in and every action fails.
- **The cached render is optimistic by construction.** `const view = me || meCache` renders the *old* principal while the new `/api/auth/me` is in flight, and there is no visual distinction between "confirmed" and "remembered". For a UI whose whole job is to show a role-appropriate surface, that is the wrong default.
- **`csrfToken` is only set when `/api/auth/me` returns one.** The token is session-scoped; the session row is created at login and the CSRF token lives on it. If the session is refreshed or rotated server-side (a new row), the cached token is stale and **every mutation 403s with no recovery path** — the client never re-reads the token on a 403. The natural workaround (reload) is not discoverable.

**Fix:** make the cache a *stale-while-revalidate* with a real invalidator, and treat a CSRF 403 as a signal.

```tsx
let meCache: { at: number; data: any } | null = null;
const ME_TTL = 30_000;

export function AuthGate({ children }: { children: React.ReactNode }) {
  const { data: me, error, refresh } = useApi<any>("/api/auth/me");
  const fresh = meCache && Date.now() - meCache.at < ME_TTL ? meCache.data : null;
  const view = me ?? fresh;
  ...
}
```

and in `api()`:

```ts
if (res.status === 403 && data?.error === "csrf token invalid") {
  setCsrf(null);
  // one retry after refreshing the token, then give up loudly
  const me = await fetch("/api/auth/me", { credentials: "same-origin" }).then(r => r.json()).catch(() => null);
  if (me?.csrfToken) { setCsrf(me.csrfToken); /* retry once */ }
}
```

The rule to hold onto: **a cache that can outlive a privilege change must have a parser-visible expiry.** This one has none.

---

## WE-04 — P2 — Loading, error, and empty are three ad-hoc patterns, and errors show raw server text

**Where:** every page. Representative samples:

```tsx
// overview/page.tsx:142
{channelsLoading ? <p className="t-body-md text-[#8a8781]">Loading channels…</p> : …}
// overview/page.tsx:254
if (loading) return <p className="t-caption mt-4">loading…</p>;
// auth-gate.tsx:46
<span className="t-body-md">Loading studio…</span>
```

**What:** "loading…" appears in at least four casings (`Loading channels…`, `loading…`, `Loading studio…`, and a pulsing dot). Errors are rendered as `e.message` in a red box on twelve pages, and `e.message` is whatever the API returned — which per BE-18 can be the string `"23505"`, or a full FFmpeg command line. Empty states are hand-written 24 times ("No productions yet", "Nothing scheduled", …) with no shared shape, so none of them tell the user what to do next.

The compounding issue: **there is no distinction between "no data" and "not loaded yet"**. `useApi` returns `data: null, loading: false` both before the first fetch and after a fetch that legitimately returned nothing, so screens that check `!data` to show an empty state flash "Nothing here" for ~200 ms before data arrives. That flash is the single most user-visible symptom of the missing request lifecycle.

**Fix:** three tiny components and one rule.

```tsx
// components/states.tsx
export const Skeleton = ({ rows = 3 }: { rows?: number }) => (
  <div aria-busy="true" aria-live="polite" className="space-y-2">
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="h-9 rounded bg-[#1c180d] animate-pulse" />
    ))}
  </div>
);

export const ErrorBox = ({ error, onRetry }: { error: string; onRetry?: () => void }) => (
  <div role="alert" className="rounded-md border border-[#ff6b5e]/40 bg-[#ff6b5e]/10 p-3">
    <p className="t-body-md text-[#ff6b5e]">{friendly(error)}</p>
    {onRetry && <button onClick={onRetry} className="t-caption underline mt-1">try again</button>}
  </div>
);

export const Empty = ({ title, hint, action }: { title: string; hint: string; action?: React.ReactNode }) => (
  <div className="rounded-md border border-[#35322d] p-6 text-center">
    <p className="t-body-md">{title}</p>
    <p className="t-caption text-[#8a8781] mt-1">{hint}</p>
    {action}
  </div>
);
```

```ts
// map statuses to something a person can act on; never show a SQLSTATE or a command line
function friendly(msg: string) {
  if (/^\d{5}$/.test(msg)) return "That already exists.";
  if (/timed out/i.test(msg)) return "The server took too long. Try again.";
  if (/fetch|network/i.test(msg)) return "Can't reach the API. Is it running?";
  return msg.length > 160 ? msg.slice(0, 160) + "…" : msg;
}
```

Then the rule: `loading ? <Skeleton/> : error ? <ErrorBox onRetry={refresh}/> : !items.length ? <Empty/> : <List/>`. Thirty lines of code removes the flash, the casings and the raw internals at once.

---

## WE-05 — P2 — 505 hard-coded colours across 16 values: there is no theme

**Where:** `apps/web/app/**` and `apps/web/components/**` — measured: **505 hex literals**, 16 distinct:

| uses | colour | role (inferred) |
| --- | --- | --- |
| 93 | `#8a8781` | muted text |
| 59 | `#d9d9d9` | body text |
| 54 | `#ccff00` | accent |
| 51 | `#9bd94e` | success |
| 44 | `#35322d` | border |
| 38 | `#1c180d` | panel |
| 36 | `#ff6b5e` | error |
| 33 | `#4d4a46` | dim |
| 31 | `#110e08` | page |
| 18 | `#e8b35a` | warn |

Interesting asymmetry: typography **is** tokenised (`t-body-md`, `t-caption`, `t-headline-*` are used consistently), so someone made that decision deliberately and it held. Colour did not get the same treatment, and the drift is visible: `#ff6b5e` and `#ff6b6b` are both in use for error, `#16120c` and `#1c180d` are both panel, `#ff9f6e` exists once.

**Why it matters now, not later:** `#ccff00` on `#110e08` is a 17:1 contrast ratio, but `#8a8781` on `#110e08` is 4.4:1 — *below* the 4.5:1 minimum for body text. So the muted colour is used 93 times for text that fails WCAG AA. Nobody can audit that by eye across 505 literals, and nobody will fix it by find-and-replace either.

**Fix:** Tailwind v4 makes this a ten-minute change with a real payoff.

```css
/* app/globals.css */
@theme {
  --color-page:      #110e08;
  --color-panel:     #1c180d;
  --color-border:    #35322d;
  --color-body:      #d9d9d9;
  --color-muted:     #a8a49e;   /* was #8a8781 — raised to pass AA on --color-panel */
  --color-accent:    #ccff00;
  --color-success:   #9bd94e;
  --color-warn:      #e8b35a;
  --color-danger:    #ff6b5e;
}
```

Then `text-[#8a8781]` → `text-muted`, `bg-[#110e08]` → `bg-page`, 505 times, mechanically (`perl -pi -e` on the mapping table is safe because each value maps to exactly one role). Two of them merge (`#ff6b6b` → `danger`), and the muted colour gets fixed in one place, which fixes all 93 failures at once. After that, a light theme is a CSS file rather than a rewrite.

---

## WE-06 — P2 — Accessibility is close to absent: 22 ARIA attributes in 6,295 lines

**Where:** measured — `grep -c 'aria-\|role='` over `apps/web/app` + `apps/web/components` returns **22**. For comparison: 505 colour literals.

**What the 22 do not cover:**

- **Status is conveyed by colour alone.** `overview/page.tsx:123` renders a notification dot whose level is encoded as `bg-[#ff6b5e]` / `bg-[#e8b35a]` / `bg-[#9bd94e]` / `bg-[#4d4a46]` — four colours, no text, no `aria-label`, no icon. Same pattern for channel status (`chip-error` in `:201`) and every pipeline stage.
- **No `aria-live` on anything that changes asynchronously.** The clips page updates a list every 4 s, the pipeline every 4 s; a screen-reader user gets no announcement and cannot tell whether anything happened.
- **Icon-only buttons.** The bell, the close buttons, the step controls in the wizard — I could not find a single `aria-label` in the shell.
- **The 8-step wizard has no step semantics.** No `aria-current`, no `role="list"` on the step rail, no focus move on step change, and the Next button is the only way to advance — so keyboard users must tab through every field per step.
- **Form errors are not associated with inputs.** `error` is a page-level string, not `aria-describedby` on the field, so a keyboard/screen-reader user gets no indication of which field failed.

**Fix:** it is tempting to file this as a rewrite. It is not — four changes cover most of it:

```tsx
// 1. one visually-hidden label helper
export const srOnly = "sr-only absolute w-px h-px overflow-hidden [clip:rect(0,0,0,0)]";

// 2. status dots get text
<span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
<span className={srOnly}>{level}</span>

// 3. async regions announce
<section aria-live="polite" aria-busy={loading}>…</section>

// 4. icon buttons get names
<button aria-label="Notifications" aria-expanded={open}>…</button>
```

Then add `eslint-plugin-jsx-a11y` (with `recommended`), and — critically — make the lint step able to fail (Part 6). A rule nobody can fail is a suggestion.

---

## WE-07 — P2 — The 8-step wizard keeps everything in one component and loses it on reload

**Where:** `apps/web/app/channels/new/page.tsx` (708 lines); component `Wizard` holds `step`, `draft`, `busy`, `error`, plus three inline sub-components (`StepMode`, a provider form, a voice preview) in the same file.

**What:**

- **No draft persistence.** Eight steps, roughly thirty fields, several of them free text. A refresh, a session expiry (WE-03), or an accidental back-navigation loses all of it. There is no `localStorage`, no `beforeunload` guard (verified by grep).
- **Failure is all-or-nothing.** `POST /api/channels` is sent at the end. If step 8 fails validation server-side, the user is returned to a generic error with the wizard intact but no pointer to which of the thirty fields is wrong. The API's validation messages (e.g. `channels/service.mjs:241`'s engine-not-installed error) name a harness, not a field.
- **The mode catalog fetch swallows failures**: `api("/api/channels/niches").then(...).catch(() => {})` — a failing niches endpoint renders an empty step with no explanation. This is the pattern CS-11 and BE-19 are about, in the UI.
- **`provider_bindings` are collected in the wizard but the provider may not be configured yet**, so finishing the wizard can produce a channel whose required capabilities have no working engine — which `checkModeRequirements` will then report as broken on the overview. There is no pre-flight gate before step 8's submit.

**Fix, cheapest first:**

```tsx
// 1. persist the draft — 6 lines, removes the worst failure mode
useEffect(() => {
  const raw = localStorage.getItem("cca.channelDraft");
  if (raw) try { setDraft(JSON.parse(raw)); } catch {}
}, []);
useEffect(() => {
  const t = setTimeout(() => localStorage.setItem("cca.channelDraft", JSON.stringify(draft)), 400);
  return () => clearTimeout(t);
}, [draft]);
// clear it on successful create

// 2. pre-flight before submit
const reqs = await api(`/api/modes/${draft.mode_id}/requirements?costMode=${encodeURIComponent(draft.cost_mode)}`);
if (!reqs.satisfied) { setStep(STEPS.indexOf("Providers")); setError(reqs.missing.map(m => m.capability).join(", ") + " still need a provider"); return; }
```

and split the file: `StepIdentity.tsx`, `StepMode.tsx`, `StepFormats.tsx`… each taking `{ draft, set }`. 708 lines in one component is the reason a change to step 3 requires reading step 7.

---

## WE-08 — P3 — `next.config.mjs` hard-codes a tunnel hostname and trusts every `*.trycloudflare.com`

**Where:** `apps/web/next.config.mjs`.

```js
allowedDevOrigins: ['flyer-accommodation-accessory-forecasts.trycloudflare.com', '*.trycloudflare.com', 'localhost', '127.0.0.1'],
```

**What:** a specific, long-dead tunnel hostname is committed to the repo, next to a wildcard that matches any host anyone can create in ten seconds. `allowedDevOrigins` only affects the dev server's cross-origin check, so this is not a production hole — but it is the same wildcard as BE-09, in a second file, and it means **any** tunnel host is treated as first-party during development, which is exactly where sessions get minted and copied.

**Fix:**

```js
const devOrigins = (process.env.WEB_DEV_ORIGINS || 'localhost,127.0.0.1').split(',').map(s => s.trim());
```

and delete the committed hostname. If the sandbox needs the tunnel, it exports the variable.

# Part 4 — Integration gaps

These are the places where two parts that are individually correct disagree with each other. Each one produces a state the product cannot explain to its user.

---

## IN-01 — P1 — A dry-run publish is recorded as a real publication

**Where:** `apps/api/src/domain/publishing/planner.mjs:128-138`.

```js
if (dryRun) {
  await query({
    text: `UPDATE publish_targets SET status='published', published_at=now(),
           external_video_id=$1, external_url=$2, metadata=$3 WHERE id=$4`,
    values: [`dryrun_${Date.now()}`, null, JSON.stringify({ dryRun: true, adapter: adapter.platform }), targetId]
  });
  …notify('Dry-run publish completed')…
  return;
}
```

**What:** dry-run mode is supposed to prove the publish gate passes without touching the platform. Instead it writes **the same terminal state a real publish writes**, plus a synthetic id that looks exactly like a real one to every consumer:

- `publish_targets.status = 'published'` with `published_at = now()`
- `external_video_id = "dryrun_1723…"` — a value that will be treated as a platform video id by any future analytics sync
- `external_url = null` — the one field that would have given it away as fake
- **`productions.status` is not updated** (the real path sets it to `published`), so the two tables now disagree: the target says published, the production says approved.

Everything downstream reads these tables as truth: the calendar shows the slot as published, the analytics sync will try to fetch stats for a video id that does not exist, the notification says "Dry-run publish completed" and the publish gate reports success. `metadata.dryRun` is present and **nothing reads it** (grepped: no consumer).

**Why it matters:** this is the project's own rule — *"fail closed: simulated/placeholder output can never be approved or published"* — violated in the last 10 metres. The channel-level `dry_run` flag exists so an operator can rehearse safely; today rehearsing poisons the record.

**Fix:** give dry-run its own state, and make every consumer know about it.

```js
if (dryRun) {
  await query({
    text: `UPDATE publish_targets SET status='dry_run', published_at=NULL, external_video_id=NULL,
           metadata=$1 WHERE id=$2`,
    values: [JSON.stringify({ dryRun: true, adapter: adapter.platform, at: new Date().toISOString() }), targetId]
  });
  await notify({ … title: 'Dry run passed', message: `"${production.title}" passed every publish check for ${adapter.label}. Nothing was uploaded.` });
  return;
}
```

Then:
1. Add `'dry_run'` to the status vocabulary in the UI (`channel-calendar.tsx`, `channel-pipeline.tsx`) with a distinct chip — "rehearsed", not "published".
2. Make `executePublishTarget`'s early guard `['queued','scheduled'].includes(target.status)` the only entry, which already excludes `dry_run`.
3. Assert in a test: `dry-run sets status=dry_run and leaves external_video_id null` — this is exactly the kind of invariant that should be un-regressable.

---

## IN-02 — P1 — Approval creates publish targets for platforms that cannot publish, and reports them as created

**Where:** `apps/api/src/domain/publishing/planner.mjs:33-56` (`createPublishTargets`); `apps/api/src/domain/publishing/adapters.mjs:98-111` (three `stubAdapter`s).

**What:** `getPublishAdapter('tiktok')` returns a stub whose `publish()` throws a requirement message. Nothing checks `adapter.live` when **planning**. So:

1. A channel with TikTok selected, a production approved → `createPublishTargets` inserts `publish_targets(status='queued', platform='tiktok')`.
2. `approveProduction` returns `{ targets: [youtube, tiktok] }` and notifies *"2 publish target(s) created"*.
3. The production flips to `approved` — the review gate has been passed.
4. On the next scheduler tick the target is picked up, `executePublishTarget` finds no connected account → `failTarget('no tiktok account connected')` → `status='failed'`.
5. The user sees two chips: YouTube published, TikTok failed, and no explanation other than an error string. Most often the "failure" is that the platform was never available.

The UI is honest about the limitation at settings time (`settings/page.tsx:365` renders `"TikTok — Content Posting API app audit is required"` as a warn chip), which makes this purely a planning-time check that was skipped: the information needed to refuse the target is already in the process.

**Fix:** refuse at plan time, and tell the user which targets were skipped and why.

```js
for (const t of targets) {
  const adapter = getPublishAdapter(t.platform);
  if (!adapter)           { skipped.push({ platform: t.platform, reason: 'unknown platform' }); continue; }
  if (!adapter.live)      { skipped.push({ platform: t.platform, reason: adapter.requirement }); continue; }
  const account = await one({ … });
  if (!account)           { skipped.push({ platform: t.platform, reason: 'no connected account' }); continue; }
  …
}
return { created, skipped };
```

and surface it in the approval response and notification:

```js
title: 'Video approved',
message: `"${production.title}" approved — ${created.length} of ${targets.length} platforms will publish.` +
         (skipped.length ? ` Skipped: ${skipped.map(s => `${s.platform} (${s.reason})`).join('; ')}` : '')
```

The rule: **a target that cannot succeed should not be created.** A failed target is indistinguishable from a real failure, and it buries the ones that are.

---

## IN-03 — P2 — Two vocabularies for the same state: the API's clip stages are invisible to the client

**Where:** `apps/api/src/domain/clips/service.mjs` (stage machine), `apps/api/src/db/migrations/007_*.mjs` (`stage`, `source_type`), `apps/web/app/clips/page.tsx` (never reads `imp.stage` — verified by grep), `apps/api/src/http/routes/clips.mjs` (query params `min_duration`, `max_duration` in snake_case; every other router uses camelCase bodies).

**What:** the server models an import as a pipeline with stages (`queued → downloading → transcribing → cutting → done`, plus `failed`). The client renders two states: a spinner and an error. So a user watching a 12-minute import cannot tell whether it is still downloading (slow network), transcribing (CPU), or cutting (FFmpeg), and cannot tell whether it is stuck. The stage is already in the response of both `GET /api/clips` and `GET /api/clips/:id` — the client just does not look at it.

The same file also mixes conventions: clip uploads take `?count=5&min_duration=15&max_duration=60` in the query string while `POST /api/clips` takes `{ url, count, min_duration }` in the body, and every other endpoint in the API takes camelCase (`channelId`, `scheduledFor`, `visibility`). A client generated from the OpenAPI-in-someone's-head will get two of these three right.

**Fix:** one stage vocabulary, owned by the server and rendered by the client.

```ts
// apps/web/app/clips/page.tsx
const STAGE_LABEL: Record<string, string> = {
  queued:      'Queued',
  downloading: 'Downloading source',
  transcribing:'Reading the transcript',
  cutting:     'Cutting clips',
  done:        'Done',
  failed:      'Failed',
};
const STAGE_ORDER = ['queued', 'downloading', 'transcribing', 'cutting', 'done'];

// a real progress indicator instead of a spinner
<ol className="flex gap-2" aria-label="import progress">
  {STAGE_ORDER.map((s, i) => (
    <li key={s}
        aria-current={imp.stage === s ? 'step' : undefined}
        className={STAGE_ORDER.indexOf(imp.stage) >= i ? 'text-body' : 'text-muted'}>
      {STAGE_LABEL[s]}
    </li>
  ))}
</ol>
```

And normalise the inputs while you are there: accept both spellings at the boundary, and document one.

```js
const minDuration = Number(body.minDuration ?? body.min_duration) || 15;
```

---

## IN-04 — P2 — The MCP server cannot reach Clip Studio, and starts without credentials

**Where:** `apps/api/src/mcp/server.mjs` (225 lines, 10 tools).

**What:** the tool list is `list_channels`, `get_channel`, `create_channel`, `set_channel_mode`, `get_channel_analytics`, `list_channel_platforms`, `pipeline_status`, `generate`, `approve_production`, `publish_now`. There is **no clips tool** — no way for an agent to import a source, list clips, or read a transcript. Clip Studio is the feature the product's owner uses most, and it is the one surface the agent interface cannot touch.

Two smaller issues in the same file:

- **It runs without a token.** `if (!API_TOKEN) process.stderr.write('CCA_API_TOKEN is required…')` and then continues. Every call returns 401, but the server advertises its tools normally, so an MCP client shows a working tool list that fails on use. That is the same honesty problem as `publish_now` (BE-12), one layer down.
- **`publish_now` takes only `channel_id`** and returns a note listing approved production ids, with the description "schedules the queued publish targets for a production immediately" — it neither identifies the production nor schedules anything.

**Fix:**

```js
if (!API_TOKEN) {
  process.stderr.write('[cca-mcp] CCA_API_TOKEN is required (Settings → Users & access). Exiting.\n');
  process.exit(1);
}
```

and add the missing tools:

```js
{
  name: 'clips_status',
  description: 'Readiness of the clip toolchain (ffmpeg, yt-dlp, whisper) for the API host.',
  inputSchema: { type: 'object', properties: {} },
  run: () => api('/api/clips/status')
},
{
  name: 'list_clips',
  description: 'List clip imports and their clips, newest first.',
  inputSchema: { type: 'object', properties: { import_id: { type: 'string' } } },
  run: ({ import_id }) => import_id ? api(`/api/clips/${import_id}`) : api('/api/clips')
},
{
  name: 'create_clip_import',
  description: 'Start a clip import from a YouTube URL (5–60 s clips, 1–10 count).',
  inputSchema: {
    type: 'object',
    properties: {
      url: { type: 'string' }, count: { type: 'integer', minimum: 1, maximum: 10 },
      min_duration: { type: 'integer' }, max_duration: { type: 'integer' }
    },
    required: ['url']
  },
  run: (args) => api('/api/clips', 'POST', args)
},
{
  name: 'get_transcript',
  description: 'Read the transcript of an imported source (segments + full text).',
  inputSchema: { type: 'object', properties: { import_id: { type: 'string' } }, required: ['import_id'] },
  run: ({ import_id }) => api(`/api/clips/${import_id}/transcript`)
}
```

Note the last one needs a transcript endpoint that does not exist yet — see Part 7.

---

## IN-05 — P3 — The CLI reaches the content engine but not the studio

**Where:** `apps/cli/bin/cca.mjs` — commands: `login`, `logout`, `channel`, `channels`, `generate`, `publish`, `status`, `backup(s)`, `restore`, `idea`, `calendar`.

**What:** two gaps, both small:

- **No clips subcommand.** Given that Clip Studio is meant to be the primary workflow, `cca clips` is the natural first command a user would try.
- **`cca status` is `/api/channels` rendered**, not a studio summary — the help text calls it "studio summary".

**Fix:** the CLI is a thin API client with a clean `api()` helper, so this is genuinely cheap:

```js
case 'clips': {
  const [sub, arg] = rest;
  if (!sub || sub === 'list') {
    const { imports } = await api('/api/clips');
    for (const i of imports) console.log(`${i.id}  ${i.stage.padEnd(12)} ${i.clips?.length ?? 0} clips  ${i.source_url}`);
    break;
  }
  if (sub === 'add') {
    const res = await api('/api/clips', 'POST', { url: arg || die('usage: cca clips add <url>') });
    console.log(`✓ importing ${res.id} — poll with: cca clips show ${res.id}`);
    break;
  }
  if (sub === 'show') {
    const imp = await api(`/api/clips/${arg}`);
    console.log(`${imp.stage}: ${imp.clips.length} clips`);
    for (const c of imp.clips) console.log(`  ${c.start_s}s–${c.end_s}s  score ${Number(c.score).toFixed(2)}  ${c.title || c.caption || ''}`);
    break;
  }
  break;
}
```

---

## IN-06 — P3 — Notification payloads carry structured data that nothing uses for navigation

**Where:** `apps/api/src/domain/notifications/service.mjs` (`data` column); `apps/web/app/notifications/page.tsx:116` (links to the channel overview for every notification).

**What:** `notify()` accepts and stores a `data` object (`{ publishTargetId, productionId, importId, … }`) and every call site passes useful identifiers. The inbox discards them and links every notification to `/channels/<id>/overview`, so a "publish dead-lettered" notification takes you to the channel dashboard, not the publishing row it is about. The structured data exists precisely so this does not have to happen.

**Fix:** map type → destination in one place, and let a notification declare its target.

```tsx
// apps/web/app/notifications/page.tsx
function hrefFor(n: any) {
  const d = n.data || {};
  switch (n.type) {
    case 'publish_failed':
    case 'publish_succeeded':
    case 'job_dead':
      return d.production_id ? `/channels/${n.channel_id}/pipeline?production=${d.production_id}` : `/channels/${n.channel_id}/pipeline`;
    case 'review_required':
      return `/channels/${n.channel_id}/pipeline`;
    case 'clip_ready':
      return `/clips?import=${d.import_id}`;
    default:
      return `/channels/${n.channel_id}/overview`;
  }
}
```

That is four lines of UI that makes the notification list an inbox rather than a log.

# Part 5 — Security & tenancy register

Everything security-relevant in one table, so nothing from Parts 1–4 gets lost in prose, followed by the four findings that are not duplicates of earlier ones.

## 5.1 Register

| # | severity | finding | where | fix |
| --- | --- | --- | --- | --- |
| SEC-01 | **P0** | Any URL reaches `yt-dlp`; `http://169.254.169.254/…` and the API's own loopback routes are reachable (SSRF) | CS-03 | allowlist `https:`, resolve+block private ranges, `--no-playlist` |
| SEC-02 | **P0** | No per-channel authorization anywhere; `channelResolver()` is dead and defaults to `'default'` | BE-01 | membership table or explicit single-operator stance + role gates |
| SEC-03 | **P0** | Any user can mint a permanent `publish` token for any channel; `channel_ids` never enforced | BE-02 | `requireRole`, admin-only publish, expiry, enforce binding |
| SEC-04 | **P0** | Any user can repoint a provider's `base_url` and receive the decrypted API key | BE-03 | `requireRole('admin')` on provider writes + URL allowlist |
| SEC-05 | **P0** | Clip Studio routes are role-less; the cookie jar is instance-global and writable/clearable by a `viewer` | CS-04 | role gates, per-user jar |
| SEC-06 | **P1** | `deleteImport()` `rm -rf`s a directory derived from the row, after the row is gone | CS-02 | delete row last, verify containment with `path.relative` |
| SEC-07 | **P1** | 800 MB buffered in RAM per upload, options in the query string | CS-05 | stream to a temp file, `busboy`, options in the body |
| SEC-08 | **P1** | Webhook secrets stored plaintext while every other secret is encrypted | BE-05 | `secret_encrypted` + migration |
| SEC-09 | **P1** | `POST /api/admin/restore` `TRUNCATE`s with no validation, no snapshot, outside a transaction | BE-06 | validate + one transaction + pre-restore dump |
| SEC-10 | **P1** | Query-error logs dump parameter values (token hashes, scrubbed settings) | BE-08 | redact by shape |
| SEC-11 | **P1** | Dev encryption key / DB URL fallbacks; `isProd` fail-open on a missing `NODE_ENV` | BE-07 | throw in production, invert the default |
| SEC-12 | P2 | `*.trycloudflare.com` trusted as an origin by default | BE-09 | configure explicitly |
| SEC-13 | P2 | Unbounded in-memory rate-limit buckets; per-process only | BE-10 | sweep + cap, or move to Postgres |
| SEC-14 | P2 | `GET /api/settings` readable by `viewer`; `app_settings` is an arbitrary key/value store | BE-16 | `requireRole('admin')` + key allowlist |
| SEC-15 | P2 | `markRead(id)` has no ownership check | BE-17 | scope by `user_id` |
| SEC-16 | P2 | Media URLs base64-encode absolute server paths to the client | CS-10 | opaque id → DB lookup |
| SEC-17 | P2 | The pipeline imports from `harnesses/` and execs `python3` | BE-11 | real workspace package; Drop the Python |
| SEC-18 | P3 | Uploads named by client input with no content sniffing | CS-06 | random names, magic-byte check |
| SEC-19 | P3 | `x-filename` header trusted for the stored name | CS-06 | ignore it |

## 5.2 The four findings not covered above

### SEC-20 — P2 — There is no Content-Security-Policy, and the one header that looks like it is a no-op

**Where:** `apps/api/src/app.mjs:32`.

```js
res.setHeader('frame-ancestors', "'self'");
```

`frame-ancestors` is a **directive inside** `Content-Security-Policy`; it is not an HTTP header. Sent on its own, browsers ignore it entirely. So the API has no clickjacking protection from this line, and the Next app's `X-Frame-Options: SAMEORIGIN` (in `next.config.mjs`) is the only thing actually applied — and only to HTML responses served by Next, not to API responses.

There is also no CSP anywhere, which for a self-hosted app rendering user-controlled titles, captions, transcripts and channel names is the control that stops an injected string from becoming an injected script. React escapes by default, which is the main reason this has not bitten yet — but `dangerouslySetInnerHTML` is one commit away, and a single stored XSS in a self-hosted admin app is full takeover.

**Fix:**

```js
// app.mjs
res.setHeader('content-security-policy', [
  "default-src 'self'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",   // Tailwind injects; tighten with nonces later
  "connect-src 'self'",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; '));
```

and in `next.config.mjs`'s `headers()` the same, so both servers agree.

### SEC-21 — P2 — Sessions never rotate, and logout does not invalidate the other tab's copy

**Where:** `apps/api/src/http/routes/auth.mjs` (session creation), `apps/web/lib/api.ts` + `auth-gate.tsx` (WE-03).

**What:** the session model itself is sound — httpOnly `sid`, `SameSite=Lax`, `Secure` in production, SHA-256 of the token as the primary key, `expires_at` checked on every request. Three gaps:

- **No session rotation.** The session id lives for `sessionTtlHours` and is never replaced. Combined with the module-level `meCache` (WE-03), a stolen cookie is valid until it expires with nothing to notice it.
- **No "revoke everywhere".** There is no endpoint to invalidate a user's other sessions, and no list of active sessions. Changing a password (if it can be done at all from the UI — I could not find a route) would not invalidate anything.
- **Logout only deletes the cookie's own session**, which is correct, but the web app's `meCache` and any other tab keep rendering until they reload.

**Fix:** record `last_seen_at` on each authenticated request (one `UPDATE` per minute, not per request), expose `GET /api/sessions` + `DELETE /api/sessions/:id` for the current user and `DELETE /api/users/:id/sessions` for an admin, and rotate the session id on privilege change (role update, password change):

```js
// on any role change or password change
await query({ text: `DELETE FROM sessions WHERE user_id=$1`, values: [userId] });
```

Forcing a re-login after a privilege change is the cheapest possible defence against a demoted admin keeping their admin UI.

### SEC-22 — P2 — `express.raw({ limit: '800mb' })` is a DOS switch, and the process has no memory ceiling

**Where:** `apps/api/src/http/routes/clips.mjs:36` (CS-05 for the functional half).

**What:** two concurrent 800 MB uploads exceed the default Node heap and the process dies — taking every in-flight generation job with it, because jobs run in-process (CS-08). There is no `max-old-space-size` guidance, no `NODE_OPTIONS` in any start script, and no per-IP concurrency limit on the route. The `2mb` JSON limit next to it shows the intent was bounded payloads; this route was the exception.

**Fix:** CS-05's streaming upload removes the buffering, which removes the class. Until then, cap concurrency on the route:

```js
let active = 0;
const MAX_ACTIVE = 2;
router.post('/upload', requireRole('editor'), (req, res, next) => {
  if (active >= MAX_ACTIVE) return res.status(429).json({ error: 'another upload is in progress' });
  active++; res.on('close', () => active--);
  next();
}, express.raw(...), h(...));
```

and lower the limit to something a phone can produce (`200mb`) rather than something a phone cannot send.

### SEC-23 — P3 — Supply chain: `playwright` is a runtime dependency and nothing audits the tree

**Where:** root `package.json` (`"dependencies": { "playwright": "^1.65.2", "playwright-core": "^1.65.2" }`); `.github/workflows/ci.yml`.

**What:** Playwright is used by `scripts/qa/*.mjs` — developer verification scripts — and is declared as a **root production dependency**, which drags a browser download into every install, including a server image. It also means the dependency tree CI installs is larger than the one the product needs.

Nothing runs `npm audit`, there is no lockfile policy, no Dependabot/Renovate config, and the `lint` step cannot fail (Part 6). So a vulnerable transitive dependency is invisible: no gate would report it, and the one gate that could be added has `|| true` in front of it in spirit.

**Fix:** move `playwright` and `playwright-core` to `devDependencies`, add:

```yaml
      - name: Audit (high and above)
        run: npm audit --audit-level=high
```

with `continue-on-error: false`, and a Dependabot config for `npm` on a weekly cadence. If audit noise blocks merges, allowlist individual advisories by id — do not silence the step.

# Part 6 — Tests & CI

Everything in this part was produced by running the suite on a clean checkout of `master` (`ed50e60d`), on a machine where `ffmpeg`, `ffprobe`, `yt-dlp` and `python3` all resolve in `/usr/bin`. That sentence matters, because the first finding is that the suite does not pass.

```
$ node --test apps/api/test/*.test.mjs

contract.test.mjs    15 tests   11 pass   4 fail
features.test.mjs    12 tests   11 pass   1 fail
integration.test.mjs  6 tests    6 pass   0 fail      (when run alone)
```

---

## TE-01 — P1 — `master` is red: five deterministic failures, and two of them are "the test is right"

**Where:** `apps/api/test/contract.test.mjs:46, :144-149, :135-141`; `apps/api/test/features.test.mjs:305`.

**What:** four of the five failures are the test catching a real, deliberate product change that nobody propagated. One is a genuine bug.

| test | failure | verdict |
| --- | --- | --- |
| `mode manifest: 12 modes with valid harnesses` (`:46`) | `8 == 12` | **test is stale.** The manifest was consolidated to 8 modes; `AGENTS.md` still says "the 12 mode manifests". |
| `engine registry: each mode is its own engine` | expects `['stickman']`, gets something else | stale contract after consolidation |
| `getMode + getHarness lookups` (`:144`) | `getHarness('stickman_code','stickman_code')` is `null` | **real asymmetry:** `getMode()` resolves `MODE_ALIASES`, `getHarness()` does not |
| `captions: kinetic ASS generation` (`:135`) | expects `Dialogue: …00.10,00.60`, got `00.10,01.10` | the generator now emits one dialogue line per *segment*, not per word — a change with no test update |
| `backup/restore: full roundtrip` (`features:305`) | `Cannot read properties of undefined (reading 'length')` | **real bug**, or a test written against a different return shape |

The harness asymmetry is the one to fix first, because it is a live inconsistency rather than a stale assertion:

```js
// manifests.mjs — getMode aliases, getHarness does not
export function getHarness(modeId, harnessId) {
  const mode = getMode(modeId) || getMode(canonicalMode(modeId));   // ← add this
  return mode?.harnesses.find(h => h.id === harnessId) || null;
}

test('legacy mode ids resolve for both lookups', () => {
  for (const legacy of Object.keys(MODE_ALIASES)) {
    assert.ok(getMode(legacy), `getMode(${legacy})`);
    const target = getMode(legacy);
    assert.ok(getHarness(legacy, target.harnesses[0].id), `getHarness(${legacy})`);
  }
});
```

**And `AGENTS.md` must be corrected to say 8.** It is the file an agent reads first; today it states a count that is wrong and a capability model that has moved, which is the most expensive kind of stale documentation because it is trusted instruction.

---

## TE-02 — P1 — CI runs two of the three test files

**Where:** `.github/workflows/ci.yml:24-28`.

```yaml
run: |
  npm run db:migrate --check || true
  node --test apps/api/test/contract.test.mjs
  node --test apps/api/test/integration.test.mjs
```

`apps/api/test/features.test.mjs` — twelve tests, including **webhook delivery with HMAC and retry**, prompt-registry activation exclusivity, golden-sample regression detection, channel export/import roundtrip, retention pruning, and backup/restore — **is never executed in CI.** It is the single richest integration file in the repo and it is not gated. Its one failure (backup/restore) has therefore been invisible.

**Fix:**

```yaml
      - name: Contract + integration tests
        run: node --test apps/api/test/contract.test.mjs apps/api/test/features.test.mjs apps/api/test/integration.test.mjs
        env:
          NODE_ENV: test
```

One invocation, all three files, fail-fast. Then add the guard that stops this recurring:

```yaml
      - name: Guard: every test file is in CI
        run: |
          for f in apps/api/test/*.test.mjs; do
            grep -q "$(basename "$f")" .github/workflows/ci.yml || { echo "✘ $f is not run by CI"; exit 1; }
          done
```

---

## TE-03 — P1 — Two of the four CI steps cannot fail, and the linter that matters is missing

**Where:** `.github/workflows/ci.yml:22-26`.

```yaml
- name: Lint API
  run: npx eslint apps/api/src || true
- name: Contract + integration tests
  run: |
    npm run db:migrate --check || true
```

`|| true` makes both steps decorative. The lint step runs, prints problems, and passes. Worse, `npm run db:migrate --check` — a flag that the migrate script may not even accept — is suppressed, so a broken migration is reported as a successful step.

There is also **no web lint at all**: `apps/web` has a `lint` script (`next lint`) that CI never calls, no `jsx-a11y` plugin anywhere, and no `--max-warnings` threshold.

**Fix:**

```yaml
      - name: Lint (must pass)
        run: npx eslint apps/api/src --max-warnings=0
      - name: Lint web
        run: npm run lint -w apps/web
      - name: Migrations apply cleanly
        run: npm run db:migrate
```

If the current codebase has too many warnings for `--max-warnings=0` today, set the number to the current count and ratchet it down — but never to `true`. A check whose failure is ignored is not a check; it is a log line.

---

## TE-04 — P1 — The engine probe caches a false negative forever, which makes readiness lie and makes the suite flaky

**Where:** `apps/api/src/engines/registry.mjs:10-13` (`probeBinary`), `:82-100` (`cache`, `engineStatus`).

```js
function probeBinary(bin) {
  const res = spawnSync(bin, ['-version'], { timeout: 5000, encoding: 'utf8' });
  return res.status === 0 || /version|ffmpeg/i.test(String(res.stderr || ''));
}
const cache = new Map();     // ← result cached for the process lifetime, including failures
```

**What I observed, and it is worth stating precisely:**

- `node -e '…listEngines()…'` on this machine → `ffmpeg | true | null`. Correct.
- `node --test apps/api/test/*.test.mjs` (three files in parallel) → `mode switch` fails with **`engine "FFmpeg (built-in)" is not installed`**.
- `node --test apps/api/test/integration.test.mjs` (alone) → same test takes 3,992 ms and **passes**.

The only variable is machine load. `spawnSync` with a 5-second timeout under three parallel test processes plus a PGlite migration can exceed the timeout, `probeBinary` returns false, and `cache.set()` stores **`available: false` permanently**. From that moment the process believes FFmpeg is absent: mode switches are refused with a 400, channels cannot be created, and the readiness page reports a missing binary that is sitting in `/usr/bin`.

That is the *inverse* of CS-11 and it is worse. A false positive shows "ready" and fails later with a real error; a false negative makes the product refuse to work and tells the user to install software they already have, with no way to retry short of a restart.

**Fix:** never cache a negative from a probe that can fail for load reasons; distinguish "absent" from "did not answer".

```js
function probeBinary(bin) {
  const res = spawnSync(bin, ['-version'], { timeout: 15_000, encoding: 'utf8' });
  if (res.error?.code === 'ENOENT') return { available: false, reason: `${bin} is not on PATH`, permanent: true };
  if (res.error?.code === 'ETIMEDOUT' || res.signal) return { available: false, reason: `${bin} did not answer in time`, permanent: false };
  return { available: res.status === 0, reason: res.status === 0 ? null : `${bin} exited ${res.status}`, permanent: res.status !== 0 };
}

export function engineStatus(engineId, { refresh = false } = {}) {
  const hit = cache.get(engineId);
  if (!refresh && hit && (hit.available || hit.permanent)) return hit;   // only cache settled answers
  const r = ENGINES[engineId].probe();
  const entry = { id: engineId, label: ENGINES[engineId].label, available: r.available, reason: r.reason, at: Date.now() };
  if (r.available || r.permanent) cache.set(engineId, entry);           // do not cache "timed out"
  return entry;
}
```

and add a `POST /api/admin/engines/recheck` that calls `resetEngineCache()`, wired to a "recheck" button on the readiness page. Today the only remedy for a wrong readiness answer is restarting the process, which the UI does not tell anyone.

---

## TE-05 — P2 — The tenancy guard cannot fail for the reason it exists

**Where:** `.github/workflows/ci.yml:47-64`.

```sh
for table in productions generation_jobs content_ideas publish_targets cost_journal; do
  for f in $(grep -rl "$table" apps/api/src --include='*.mjs'); do
    if ! grep -q "channel_id" "$f"; then echo "✘ $f references $table without channel_id"; status=1; fi
  done
done
```

Three weaknesses, each sufficient on its own:

1. **File-level, not query-level.** A file that filters one query and forgets another passes. `grep -q channel_id` is satisfied by a comment.
2. **Five tables, not the scoped set.** `source_imports`, `source_clips`, `inspiration_targets`, `inspiration_briefs`, `inspiration_briefs`, `webhooks`, `api_tokens`, `notifications`, `platform_accounts`, `channel_provider_bindings` are all channel- or user-scoped and all unguarded.
3. **It does not check authorization**, which is the actual invariant (BE-01). A query can be perfectly scoped and still let the wrong user run it.

**Fix:** make the guard derive its own table list, and check the property that matters.

```python
# scripts/check-tenancy.mjs — run from CI
// 1. derive scoped tables from the migrations, not from a hand-written list
const scoped = new Set();
for (const file of await glob('apps/api/src/db/migrations/*.mjs')) {
  const src = await readFile(file, 'utf8');
  for (const m of src.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?(\w+) \(([\s\S]*?)\)`/g)) {
    if (/\bchannel_id\b|\buser_id\b/.test(m[2])) scoped.add(m[1]);
  }
}

// 2. every route file that takes a :channelId must import requireChannelAccess
for (const file of await glob('apps/api/src/http/routes/*.mjs')) {
  const src = await readFile(file, 'utf8');
  const takesChannel = /:channelId|body\?\.channelId|req\.body\.channelId/.test(src);
  if (takesChannel && !/requireChannelAccess|requireRole/.test(src)) fail(file, 'takes a channelId with no access check');
}

// 3. every SELECT/UPDATE/DELETE on a scoped table in a service must contain channel_id
//    (or a documented `/* unscoped: reason */` marker, so exceptions are visible and reviewable)
```

The escape hatch matters: an explicit, greppable `/* unscoped: instance-wide */` marker turns silent exemptions into a list you can review in a diff. The current design has the same effect by accident, with no list.

---

## TE-06 — P2 — Clip Studio has no test in `apps/api/test`, and the one E2E script asserts almost nothing

**Where:** `scripts/test-clips-pipeline.mjs` (the only clip coverage); `apps/api/test/` (no clip test).

**What:** the E2E script generates a 120-second video with `lavfi`, writes a hook-heavy VTT, and runs the pipeline. It requires `ffmpeg`, `yt-dlp` and a network or fixture path, so it can never run in CI as written. And it barely asserts: its fixture's first cue is literally `"Welcome back to the show everyone"` — the exact sentence CS-09 and the scoring deep-dive (§1.5) say should be penalised — and **nothing asserts that it is rejected or scored low**.

That means the single most consequential property of the product's headline feature — *the clips it picks are the good ones, not the intro* — is untested. Every scoring change (§1.5) can silently regress it.

**Fix:** make the scorer testable without FFmpeg by keeping it pure, then test the properties that matter.

```js
// apps/api/test/clips-scoring.test.mjs — no ffmpeg, no network, runs in CI
import { scoreSentence, buildSentences, pickClipWindows } from '../src/domain/clips/service.mjs';

const CUES = [
  { start: 0,   end: 6,  text: 'Welcome back to the show everyone' },          // intro
  { start: 6,   end: 12, text: 'Today we are talking about pricing' },          // housekeeping
  { start: 12,  end: 24, text: 'Here is why most founders get pricing wrong: they price on cost.' },
  { start: 24,  end: 36, text: 'The fix is to price on willingness to pay. That single change moved us from 2k to 40k MRR.' },
  { start: 36,  end: 48, text: 'So how do you find willingness to pay? You ask, in three specific ways.' },
  { start: 48,  end: 60, text: 'Now, a word from our sponsor.' },               // ad
  { start: 60,  end: 72, text: 'Thanks for watching, see you next time' },      // outro
];

test('the intro is not the top clip', () => {
  const picks = pickClipWindows({ sentences: buildSentences(CUES), count: 2, minDuration: 10, maxDuration: 30 });
  assert.ok(!picks.some(p => p.text.includes('Welcome back')), 'intro must not be selected');
});

test('the transcript is not one 220-character blob when there is punctuation', () => {
  const s = buildSentences(CUES);
  assert.ok(s.every(x => x.text.length < 200), 'splitting must respect sentence boundaries');
});

test('count is honoured or the shortfall is reported', () => {
  const picks = pickClipWindows({ sentences: buildSentences(CUES), count: 6, minDuration: 10, maxDuration: 30 });
  assert.equal(picks.length, 6, 'must return the requested count or say why not');
});

test('sponsor and outro segments are excluded', () => {
  const picks = pickClipWindows({ sentences: buildSentences(CUES), count: 5, minDuration: 10, maxDuration: 30 });
  assert.ok(!picks.some(p => /sponsor|thanks for watching/i.test(p.text)));
});
```

Those four tests would have caught four of the findings in §1.5 and Part 1 without touching a video file. They are the highest-value tests in the repository, per line.

---

## TE-07 — P2 — There are no frontend tests, and the QA scripts are manual

**Where:** `scripts/qa/site-audit.mjs`, `verify-qa2.mjs`, `verify-user.mjs`, `verify-v4.mjs` (Playwright); `apps/web` (no test file, no test runner, no `test` script).

**What:** the four Playwright scripts are real and useful — they log in, click through pages, and check for console errors. But they need a running API + web + database, hard-code credentials and selectors, are not run in CI, and are not assertions in the sense a failing build understands.

Consequence: nothing catches a frontend regression before a human sees it. WE-01 through WE-08 are all the kind of defect a single browser test would catch (a stuck spinner, a `loading…` flash, a 403 on mutation).

**Fix:** promote one script to a real smoke test and run it against the CI build.

```js
// apps/web/e2e/smoke.spec.ts — @playwright/test
test('every page renders without a console error', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', e => errors.push(String(e)));
  for (const path of ['/overview', '/clips', '/inspiration', '/settings/readiness', '/channels/new']) {
    await page.goto(path);
    await expect(page.getByText(/Loading studio…/)).toBeHidden({ timeout: 10_000 });
    await expect(page.getByRole('alert')).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});
```

Two assertions — no console errors, no error banner — would have caught the `23505` error rendering (BE-18), the stuck spinner (WE-01c) and the empty-niches step (WE-07).

---

## TE-08 — P3 — The lease test cannot test what its name says

**Where:** `apps/api/test/integration.test.mjs:126-152`.

**What:** the test is named "concurrent claims return exactly one winner," and then: claims sequentially, and its own comment admits the reason — *"embedded PGlite serializes handlers, so parallel firing is not meaningful here"*. So the atomicity property (`FOR UPDATE SKIP LOCKED`) is asserted nowhere, in an in-memory database that cannot express it.

Worse, the sequential version asserts **global** exclusivity: it inserts its own job, then asserts the next two claims return `null` — which is only true if no other queued `generate` job exists in the same database. It passed when run alone and failed when the files ran together, for exactly that reason. A test whose result depends on what other tests left behind is not a test.

**Fix:** scope the assertion to the job under test, and cover atomicity where it can actually be exercised.

```js
const a = await claim('w1');
assert.equal(a?.id, jid, 'the first claim takes this specific job');
const b = await claim('w2');
assert.equal(b?.id === jid ? 'taken' : 'other', 'other', 'the same job is never claimed twice');
```

and add a CI job against real Postgres for the one property PGlite cannot model:

```yaml
  lease-atomicity:
    services:
      postgres: { image: postgres:16, env: { POSTGRES_PASSWORD: postgres }, ports: ['5432:5432'], options: --health-cmd pg_isready }
    steps:
      - run: DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres node apps/api/test/lease.test.mjs
```

---

## TE-09 — P3 — `AGENTS.md`'s test command does not match CI, and nothing checks either

**Where:** `AGENTS.md` — *"Tests must pass: `node --test apps/api/test/*.test.mjs`"*.

**What:** that command runs three files; CI runs two. The instruction is right and CI is wrong (TE-02), and the divergence means "tests pass" means different things depending on who says it. Combined with TE-01, the sentence "tests must pass" is currently false on `master`, which is the worst state for an agent-facing rule: an agent that trusts it will assume green and ship red.

**Fix:** one script, referenced by both.

```json
// package.json
"scripts": { "test": "node --test apps/api/test/*.test.mjs" }
```

```yaml
      - name: Tests
        run: npm test
```

and a line in `AGENTS.md` that names the same command, plus the count of tests expected. When the number of test files changes, the guard in TE-02 fails the build.

# Part 7 — What to add next

Ordered by value per unit of work, with Clip Studio first because that is the surface you said must work first. Each entry states the user problem, the shape of the implementation, and the effort. Nothing here contradicts the mode-lock architecture: every new provider call goes through `capabilityAllowed()`, and everything stays deterministic unless explicitly upgraded.

## 7.1 Clip Studio — the five that turn it from a demo into a tool

### NF-01 — S — Show the cut: transcript, score breakdown, and a real reason

**The problem:** the current UI shows a card per clip with a score and two buttons. There is no way to answer "why this clip?" — and §1.5 shows the score is currently driven mostly by duration and window length, so the answer would be embarrassing if it were shown. Making it visible is what forces the scoring to improve.

**Shape:** a clip detail drawer, keyed off the transcript the import already stores.

```ts
// API: GET /api/clips/:id returns clip + breakdown
{ id, start_seconds, end_seconds, score, variant,
  breakdown: { hook: 2.4, pace: 3.0, position: -0.4, density: 1.8, penalty: 0 },
  transcript: [{ word, start, end }],
  neighbours: [{ id, start_seconds, score }] }
```

In the UI: the transcript rendered as sentences, the selected span highlighted, and the score broken into named contributions with a bar per term — the same numbers `scoreSentence` already computes, returned instead of thrown away. Clicking any sentence seeks a preview player to that timestamp.

**Why it pays:** it makes the scoring auditable, which is the precondition for NF-02 and NF-05. Right now every scoring decision is invisible, so none of them can be trusted or tuned.

---

### NF-02 — M — Burn captions and a hook title into the export

**The problem:** clips leave the tool as bare video. Every platform-native short has burned captions and a hook line — that is not a preference, it is the format. The user currently exports and then edits somewhere else, which is the whole reason a clip tool fails to stick.

**Shape:** the ASS generator already exists and is already tested (`apps/api/src/engines/captions.mjs:45 writeKineticAss`), and the pipeline already burns it into long-form videos. Clip Studio needs the same call, plus word timings for the clip's span:

```js
// domain/clips/service.mjs — after the cut
const events = cuesInRange(words, start, end);            // word-level, already parsed for scoring
const ass = writeKineticAss({ events, width: 1080, height: 1920, style: 'kinetic-pop' });
await run(BIN.ffmpeg, [
  '-y', '-i', clipAbs,
  '-vf', `subtitles=${assFile}:fontsdir=${fontDir},scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920`,
  '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', outAbs,
]);
```

Plus a `hook_text` column on `source_clips` (the first sentence, truncated to ~40 chars) drawn as a static title in the top safe area for the first 2.5 seconds. Expose it as a per-import toggle `burnCaptions: true` and a per-clip toggle.

**Why it pays:** it makes the export publishable with zero further editing — the difference between "a clip finder" and "a clip maker". It also reuses tested code, so the marginal risk is a filter graph, not a new subsystem.

**Watch:** YouTube auto-VTT has no punctuation and coarse timings (§1.5), so word-level karaoke will look wrong on auto-captions. Gate the style: `kinetic-pop` for real captions, `block` (line-level, 2–4 words) for auto-captions.

---

### NF-03 — M — Make the boundaries honest: word-timestamp splitting, and never return fewer clips than asked

**The problem:** two of §1.5's findings are user-visible bugs, not tuning issues. `buildSentences()` splits on 220 characters when there is no punctuation (every auto-caption), so a "sentence" can be 40 seconds of unrelated speech; and `pickClipWindows()` breaks early on overlap, so asking for 5 can return 3 with no explanation.

**Shape:** rebuild sentence segmentation on word timings with a pause threshold, and make the shortfall explicit.

```js
// split where the speaker paused, or where punctuation says so
function segmentsFromWords(words, { pauseSec = 0.45, maxSec = 18 } = {}) {
  const out = []; let cur = null;
  for (const w of words) {
    if (!cur) { cur = { start: w.start, end: w.end, text: w.word, words: [w] }; continue; }
    const gap = w.start - cur.end;
    const tooLong = w.end - cur.start > maxSec;
    if (gap >= pauseSec || tooLong || /[.!?]["')\]]?$/.test(cur.text)) {
      out.push(cur); cur = { start: w.start, end: w.end, text: w.word, words: [w] };
    } else { cur.end = w.end; cur.text += ' ' + w.word; cur.words.push(w); }
  }
  if (cur) out.push(cur);
  return out;
}
```

and on the shortfall, answer rather than shrug:

```js
return { clips, requested: count, delivered: clips.length,
         shortfallReason: clips.length < count
           ? `only ${candidateCount} non-overlapping spans of ${minDuration}s+ exist in this source`
           : null };
```

**Why it pays:** these are the two bugs that make output feel arbitrary. Fixing them improves every clip without touching the score, and the shortfall reason turns a silent disappointment into a fact the UI can show.

---

### NF-04 — M — Optional LLM rerank, behind the capability system

**The problem:** the heuristic scorer cannot tell "here is why pricing fails" from "here is why I like Mondays". Both are hook-shaped, dense and early. Semantic judgement is the one thing a language model is genuinely better at, and the product currently has none.

**Shape:** never replace the deterministic pass — use it to narrow, then rank. This keeps the tool working with zero providers configured, which is the project's stated posture.

```js
// manifests.mjs — a new optional capability on the clips mode
{ id: 'clips', capabilities: { text: 'optional', clips_rerank: 'optional' } }

// service.mjs — after pickClipWindows() returns 12 candidates, before trimming to `count`
let ranked = candidates;
if (capabilityAllowed(channel.mode_id, 'clips_rerank') && providerAvailable('text')) {
  const prompt = buildRerankPrompt({ niche: channel.niche, candidates: candidates.map(c => c.text) });
  const res = await callText({ prompt, json: true, timeoutMs: 20_000 });   // returns [{ index, score, reason }]
  ranked = mergeRerank(candidates, res);      // deterministic score × llm score, llm reason kept
} 
return ranked.slice(0, count);
```

Three rules that make this safe: (a) if the LLM call fails or times out, fall back to deterministic order and record `rerank: 'unavailable'` — never fail the import; (b) the LLM receives transcript text only, never a URL or a file path; (c) `mergeRerank` is a documented formula so a reranked result is still explainable in NF-01's breakdown.

**Why it pays:** it is the single biggest quality jump available, and the architecture already has the capability gate, the prompt registry and the provider registry needed to do it honestly.

---

### NF-05 — S — Feed the picks back: a "good clip" signal that tunes the weights

**The problem:** after every import the user rejects 4 of 5 clips and the tool learns nothing. The next import makes the same mistakes.

**Shape:** a `clip_feedback` table (`clip_id, user_id, signal ∈ {good, bad}, reason`), captured by a thumbs control on each clip. Then a nightly aggregate per channel:

```sql
-- per-channel weight drift, bounded so it cannot run away
UPDATE channels SET clip_weights = jsonb_object_agg(term, least(3.0, greatest(-3.0, w)))
FROM (SELECT channel_id, term,
             AVG(CASE signal WHEN 'good' THEN 1 ELSE -1 END) AS w
      FROM clip_feedback f JOIN source_clips c ON c.id = f.clip_id
      GROUP BY channel_id, term) s;
```

`pickClipWindows` multiplies each term by `channel.clip_weights[term] ?? 1`. Start with all weights at 1.0, so behaviour is identical until enough signal exists (guard at, say, 20 signals per term).

**Why it pays:** it is the cheapest personalisation possible — no model, no training, fully explainable — and it makes the tool feel like it is learning, which is what keeps people using it.

---

### NF-21 — S — Make a clip a *post*, not a file

**The problem:** `source_clips` stores `video_path`, `score`, `hook_reason` and `transcript_text`. It has no `title`, no `caption`, no hashtags, and the transcript is stored per-clip rather than per-import. So a clip cannot be described, scheduled or published without going back to the source video, and the "clip" ends at a file in `data/`. That is the difference between a clipper and a posting tool, and it is the biggest product hole in the feature.

**Shape:** one migration, and the fields the publish path already expects.

```sql
ALTER TABLE source_imports ADD COLUMN transcript jsonb;         -- full word/segment list, once per import
ALTER TABLE source_clips   ADD COLUMN title text,
                           ADD COLUMN caption text,
                           ADD COLUMN hashtags text[],
                           ADD COLUMN hook_text text,            -- first line, for the burned title
                           ADD COLUMN publish_target_id text REFERENCES publish_targets(id);

CREATE UNIQUE INDEX ON source_imports (video_id) WHERE video_id IS NOT NULL;  -- stop re-downloading the same source
```

Generate `title`/`caption` deterministically from the top-scoring sentences first (no provider needed), then let `clips_rerank` from NF-04 improve them when a text provider exists. `hashtags` come from the channel's niche terms — the wizard already collects them.

The payoff is NF-20: `source_clips.publish_target_id` turns "publish this clip" into a row in `publish_targets`, which the existing planner, adapters and scheduler already know how to handle.

**Why it pays:** every other Clip Studio improvement makes the cut better. This one is what makes the cut *go somewhere*.

---

## 7.2 Studio-wide

### NF-06 — M — A jobs surface: see, cancel, retry

**The problem:** CS-08 and BE-14 mean work happens invisibly. There is a `jobs` table with status, attempts, `last_error` and `locked_by`, and no UI. When a generation dies, the user sees a channel stuck in "generating" and has no lever.

**Shape:** `GET /api/admin/jobs?status=running|dead&type=generate|publish`, a table with status / type / channel / attempts / age / last error, and three actions: `POST /api/admin/jobs/:id/retry` (reset to `queued`), `POST /api/admin/jobs/:id/cancel` (`status='cancelled'` + signal the runner), `POST /api/admin/jobs/:id/dead-letter`. Cancel needs the runner-side half CS-07 asks for — an `AbortController` keyed by job id.

**Why it pays:** it is the operator's only window into the queue, and it turns two invisible failure modes into one screen.

---

### NF-07 — S — Readiness that can be rechecked, and says how to fix a gap

**The problem:** `settings/readiness` tells you FFmpeg is missing (TE-04 shows it can be wrong) and there is no button to recheck, no command to copy for installing what is missing.

**Shape:** a per-engine row with `installed | missing` + reason + a copyable install command, backed by the `POST /api/admin/engines/recheck` from TE-04.

```js
const HINTS = {
  ffmpeg: 'apt install ffmpeg  ·  brew install ffmpeg',
  ytdlp:  'pipx install yt-dlp  ·  npm i -g yt-dlp',
  whisper:'pip install -U openai-whisper',
  blender:'apt install blender',
  manim:  'pip install manim',
};
```

**Why it pays:** it converts "engine not installed" — the single most common setup failure, and the one that currently produces a bare 400 — into a solved problem.

---

### NF-08 — M — Webhook delivery log with replay

**The problem:** BE-05: deliveries fail with no retries and no visibility. A subscriber whose endpoint was down for 30 seconds loses the event silently.

**Shape:** the outbox from BE-05, plus `GET /api/webhooks/:id/deliveries` (status, attempts, response code, next attempt) and `POST /api/webhooks/:id/deliveries/:deliveryId/replay`. Replay creates a new delivery row rather than mutating the old one, so the log stays append-only.

**Why it pays:** webhooks are the integration surface. Without replay and a log, "we sent it" is unverifiable and every integration bug becomes an argument.

---

### NF-09 — S — Cost actually shown

**The problem:** `cost_journal` and `monthly_budget_cap` / `per_video_cap` exist in the schema and the wizard collects them. Nothing shows spend against cap until it is exceeded.

**Shape:** a channel-overview card: month-to-date spend, cap, forecast at current rate, and the five most expensive productions. The API already records journal entries per generation — this is a `SUM` and a card.

**Why it pays:** a budget cap nobody can see is a tripwire nobody can avoid.

---

### NF-10 — M — Prompt A/B against golden samples

**The problem:** BE-04 shows prompt overrides can silently degrade output, and the repo already ships `golden_samples` with a deterministic runner and an exclusivity-tested versioning model (`features.test.mjs`). None of it is reachable from the UI, and nothing compares two active prompts.

**Shape:** activate two templates for the same `(mode, stage)` with a traffic split, run both against the stored golden samples, and show a diff of outputs plus the judgement column. The registry already stores versions and enforces one active per slot; this adds a `variant` dimension and a comparison view.

**Why it pays:** it turns prompt editing from a risky guess into a measurable change, using infrastructure that already exists and is already tested.

---

## 7.3 Platform & engineering

| # | effort | item | why |
| --- | --- | --- | --- |
| NF-11 | M | **`packages/contracts`** — one source of TS types for API responses and requests, consumed by `apps/web` | the web app is `any` throughout; BE-18, IN-03 and WE-04 are all symptoms of no shared types |
| NF-12 | S | **Request IDs + structured logs** — `req.id`, JSON log lines, `ref` in error responses (BE-18) | nothing today correlates a user complaint with a log line |
| NF-13 | M | **OpenAPI spec generated from the routers**, with a CI check that it matches reality | the API has ~80 endpoints and two client implementations (web, MCP) plus a CLI, each guessing shapes |
| NF-14 | S | **`GET /health` that checks the DB**, plus `/health/ready` for worker liveness | today `/health` returns `ok: true` with the database down |
| NF-15 | M | **Encrypted, scheduled backups with a verify step** (BE-06) | the current dump is plaintext and the restore is unvalidatable |
| NF-16 | S | **Token management UI** — list own tokens, see `last_used_at`, revoke; admin sees all (BE-02) | a leaked token is currently revocable only by its creator |
| NF-17 | M | **Channel templates** — save a channel's config as a template, create a new channel from it | the 8-step wizard is long; most channels differ only in niche and mode |
| NF-18 | S | **Light theme via tokens** (WE-05) — after the tokenisation pass, this is one CSS file | the tokenisation is the work; the theme is nearly free once it exists |
| NF-19 | M | **Transcript search across imports** — `tsvector` on the transcript, a search box in Clip Studio | the transcripts are already stored; finding "that quote about pricing" is the natural next question |
| NF-20 | S | **Clip → publish target** — a "publish this clip" action that reuses `publish_targets` with a `clip_id` reference | closes the loop from source video to published short without leaving the tool |

# Part 8 — The plan

Three phases. The ordering is not by severity alone — it is by **what unblocks what**, with two constraints on top:

- Your requirement was that **Clip Studio works first**, so it is not deferred to "after the platform is fixed." Its P0s are in week one and its functional repair is in weeks 3–6.
- Several Clip Studio findings are the *same bug* as a platform finding (CS-01 is BE-01, CS-04 is BE-02's sibling). Fixing the platform mechanism once fixes both, so those are sequenced together rather than twice.

Every phase ends with an acceptance test that is a command, not an opinion.

---

## 8.1 Phase 1 — weeks 1–2: stop the bleeding, get green

**Goal:** nothing in this codebase can destroy data or be exploited by a logged-in `viewer`, and `npm test` passes so the next change is trustworthy.

| # | finding | change | depends on |
| --- | --- | --- | --- |
| 1 | TE-01 | Fix the 5 red tests: correct `AGENTS.md` to 8 modes, fix `getHarness()` alias resolution, update the ASS and backup/restore assertions | — |
| 2 | TE-02 | Run all three test files in CI, and add the guard that fails when a test file is not referenced | 1 |
| 3 | TE-03 | Remove both `\|\| true`; add web lint and an `npm audit` step | 1 |
| 4 | CS-03 | Restrict `parseYouTubeUrl` to `https:`, resolve the host and reject private/link-local/metadata ranges, add `--no-playlist` | — |
| 5 | CS-01 | Migration `008`: add `channel_id` + `created_by` to `source_imports` and `source_clips`, backfill from the instance default channel, and put every clip query behind `channel_id` | — |
| 6 | CS-04 | `requireRole('editor')` on every mutating clip route; `admin` on `/cookies`; move the jar to per-user | 5 |
| 7 | TE-05 | Replace the 5-table grep with the migration-derived guard, covering all 25 scoped tables | — |
| 8 | CS-02 | Delete the DB row last; containment check via `path.relative` | 5 |
| 9 | SEC-04 / BE-02 / BE-03 | `requireRole('admin')` on provider writes and token minting; expiry on tokens; enforce `channel_ids` | 7 |
| 10 | TE-04 | Do not cache a probe that timed out; add `POST /api/admin/engines/recheck` | — |

**Why `TE-01` is number one.** It is a two-hour fix and every subsequent item is verified by the suite. Doing it last means eleven changes land against a red baseline and nobody can tell which one broke what.

**Why `CS-01` and `CS-04` are adjacent.** `channel_id` without a role check still lets a viewer delete another channel's imports; a role check without `channel_id` still lets any editor see everything. They are one change in two commits.

**Acceptance:**

```bash
npm test                                  # 33 tests, 0 failures
node scripts/check-tenancy.mjs            # 0 violations
curl -s -o /dev/null -w '%{http_code}' -b viewer.jar -X DELETE localhost:4000/api/clips/xyz   # 403
curl -s -X POST localhost:4000/api/clips -H 'content-type: application/json' \
  -b editor.jar -d '{"url":"http://169.254.169.254/latest/meta-data/"}'                      # 400, rejected before yt-dlp
```

---

## 8.2 Phase 2 — weeks 3–6: make Clip Studio actually work

**Goal:** the feature you use is honest about what it is doing, cannot wedge the API, and its output is publishable without leaving the tool.

This is where the user-visible work is. Ordered so each item is independently shippable.

| # | finding | change | why now |
| --- | --- | --- | --- |
| 1 | CS-08 | Move imports to the existing `jobs` table; a worker pool with a concurrency cap of 1; a reaper on boot | the single biggest reliability win — no more fire-and-forget in the request process |
| 2 | BE-14 | Lease renewal (heartbeat every 60 s) — required before long jobs are queue-managed | 1 |
| 3 | CS-07 | `AbortController` per import; `POST /api/clips/:id/cancel`; validate `count`/durations against real bounds; options in the body | 1, 2 |
| 4 | CS-05 | Stream uploads to a temp file (`busboy`), then `rename`; drop the limit to 200 MB | removes the OOM class entirely |
| 5 | CS-09 | Write clip rows **after** each cut succeeds; a failed import is `failed`, not `done` with no clips | stops a half-import looking finished |
| 6 | IN-03 | Render the stage machine in the UI (`queued → downloading → transcribing → cutting → done`) | the payoff for 1/3/5 — the user can finally see where time goes |
| 7 | CS-11 | `/api/clips/status` probes with the real binary and returns exit codes; the UI shows the install command | turns the most common setup failure into a solved problem |
| 8 | WE-01 | `useApi` gets abort + timeout + sequence numbers | one hook, and the stuck-spinner class is gone everywhere |
| 9 | WE-02 | Kill the per-row poll; one shared poller that pauses on `document.hidden` | removes ~40% of the API's baseline load |
| 10 | NF-03 | Word-timestamp sentence splitting, explicit shortfall reporting | the two bugs that make output feel arbitrary |
| 11 | NF-02 | Burn captions from the existing, tested `writeKineticAss` | makes exports publishable — the "clip maker" jump |
| 12 | NF-01 | Clip detail: transcript, selected span, score breakdown | makes 10 and the §1.5 tuning auditable |

**Deliberately *not* here:** NF-04 (LLM rerank). It multiplies the quality of whatever the deterministic scorer produces, so it should come after §1.5's fixes land — otherwise you pay to rerank a bad candidate set.

**Acceptance:**

```bash
# an import is visible, cancellable, and stage-accurate
curl -X POST localhost:4000/api/clips -d '{"url":"https://youtu.be/…","count":5}' | jq -r .id
curl localhost:4000/api/clips/$ID | jq '.stage'            # downloading → transcribing → cutting
curl -X POST localhost:4000/api/clips/$ID/cancel           # 200; stage becomes cancelled within 2 s
curl localhost:4000/api/clips/$ID | jq '.clips | length'   # 0 — no phantom rows

# the API survives the thing that used to kill it
for i in 1 2 3 4; do curl -T big.mp4 "localhost:4000/api/clips/upload?count=3" & done; wait
# process RSS stays flat; no import fails with a 500

# and the output is publishable
ffprobe -v error -show_entries stream=codec_type -of csv clips/xxx.mp4   # has burned-in subtitle stream
```

---

## 8.3 Phase 3 — weeks 7–12: make it durable

**Goal:** the system tells the truth when it fails, and the failures are visible without reading logs.

| # | finding | change |
| --- | --- | --- |
| 1 | IN-01 | Dry-run gets its own `dry_run` state; nothing downstream reads it as published |
| 2 | IN-02 | Refuse publish targets whose adapter is not live, and report what was skipped and why |
| 3 | BE-05 | `secret_encrypted` for webhooks + an outbox with retry (NF-08 gives it a log) |
| 4 | BE-18 | Error envelope: a code, a message a person can act on, and a `ref` request id (NF-12) |
| 5 | BE-15 | Rate-limit and cost-cap the inspiration LLM routes |
| 6 | BE-17 | Consume the SSE hub that already exists; delete it if not |
| 7 | WE-03 | Expiring principal cache + CSRF refresh-on-403 |
| 8 | WE-04/05/06 | Shared skeleton/error/empty components, colour tokens, `jsx-a11y` with a failing lint step |
| 9 | WE-07 | Draft persistence in the wizard, plus a pre-flight requirement check before submit |
| 10 | BE-04 | Fix prompt override semantics (a name is not a system prompt) |
| 11 | BE-06 / SEC-09 | Transactional restore with a pre-restore dump and validation (NF-15) |
| 12 | NF-06 / NF-07 | A jobs surface (cancel/retry/dead-letter) and recheckable readiness |

**Acceptance:**

```bash
# a dead job is visible and actionable
curl localhost:4000/api/admin/jobs?status=dead | jq 'length'     # > 0 after a forced failure
curl -X POST localhost:4000/api/admin/jobs/$ID/retry             # back to queued, attempt preserved

# the publish record never lies
curl localhost:4000/api/channels/$C/calendar | jq '[.slots[] | select(.status=="published" and .external_url==null)] | length'   # 0

# and the suite covers the class, not the instance
npm test    # every finding above that is a behaviour has at least one test naming it
```

---

## 8.4 What I would not do

Four things that look like improvements and are not worth the budget now:

- **Migrate off Express or off the hand-rolled `useApi`.** The API surface is 9k lines and stable; a framework migration buys nothing the findings above need. `useApi` needs a lifecycle, not a replacement.
- **Add a state manager to the web app.** WE-01/02/03 are request-lifecycle and shared-cache problems. React Query would solve them, but so does 60 lines in `lib/api.ts`, and the six-thousand-line app does not have the churn that makes a library pay for itself.
- **Replace the heuristic scorer with an LLM.** §1.5 shows the heuristics have specific, fixable defects. Fixing them is cheaper and keeps the tool working with zero providers — which is the product's stated posture. Rerank on top (NF-04), never instead.
- **Build multi-tenancy properly (per-user `users_channels`).** BE-01's real gap is *authorization*, not *tenancy*. This is a single-operator studio with role-differentiated users, and an honest `requireRole` model plus `channel_id` scoping closes the hole. If it becomes multi-tenant later, that is a migration, not today's bug.

---

## 8.5 The one change I would make if I could only make one

**Extend the tenancy guard to derive its table list from the migrations, and make it check authorization rather than string presence** (TE-05).

Not because it is the most severe finding — CS-03 and CS-04 are worse today. Because of what it prevents: every P0 in this document, in one way or another, got in because a rule was enforced by a human remembering. CS-01 and CS-04 exist because `source_imports` was not in a hand-written list of five tables, in a schema of twenty-five scoped tables. BE-01 exists because no code path ever asked "may this user touch this channel."

A file-content grep cannot express either rule. A guard that derives its own scope from the schema, and checks that every channel-taking route imports an access check, can. It is a day of work, it fails the build rather than the user, and it closes the entire class rather than the four instances found here.

# Appendix

## A.1 Method

Everything below was read in full, not sampled: `apps/api/src` (every directory — `http/`, `domain/`, `pipeline/`, `workers/`, `engines/`, `security/`, `db/migrations/`, `mcp/`), `apps/web` (`app/`, `components/`, `lib/`, config), `apps/cli`, `packages/*`, `apps/api/test`, `scripts/`, `.github/workflows/`.

```
$ git log -1 --format='%h %s'      # ed50e60d, clean tree
$ find apps/api/src -name '*.mjs' | xargs wc -l | tail -1     # ~9,004
$ find apps/web -name '*.tsx' -o -name '*.ts' | xargs wc -l | tail -1   # ~6,658
$ node --test apps/api/test/*.test.mjs        # 33 tests: 28 pass, 5 fail
                                              # (+2 that pass or fail depending on load — TE-04)
$ node --test apps/api/test/integration.test.mjs   # 6/6 when run alone
$ which ffmpeg ffprobe yt-dlp python3         # all present in /usr/bin
```

Measurements quoted in the findings (505 hex literals, 22 ARIA attributes, 9 `setInterval` sites, 25 scoped tables, 5 guarded tables, 10 MCP tools, 8 modes) were produced by grep/node over the tree at that commit, not estimated.

## A.2 Distribution

| | P0 | P1 | P2 | P3 | total |
|---|---|---|---|---|---|
| Part 1 — Clip Studio, backend (§1.2–1.5) | 5 | 4 | 2 | — | 11 |
| Part 1 — Clip Studio, UI (§1.6, `CS-U*`) | — | 2 | 3 | — | 5 |
| Part 2 — Backend & API | 2 | 8 | 8 | 1 | 19 |
| Part 3 — Web app | — | 3 | 4 | 1 | 8 |
| Part 4 — Integration | — | 2 | 2 | 2 | 6 |
| Part 6 — Tests & CI | — | 4 | 3 | 2 | 9 |
| **total** | **7** | **23** | **22** | **6** | **58** |

Plus the 23-row security register (Part 5, almost all duplicates of the above, consolidated so nothing is missed) and 21 feature proposals (Part 7).

The distribution is the honest headline: **seven findings are P0, and five of them are in Clip Studio.** That is not because Clip Studio is badly written — it is because it was built last, by the same conventions, at the one point where the conventions had stopped being checked.

## A.3 Findings I checked and deliberately did not raise

An audit that only adds is not an audit. These were investigated, looked wrong at first read, and turned out to be fine or much smaller than they appeared.

| candidate | why it looked bad | what the code actually does |
| --- | --- | --- |
| Upload filename → path traversal | `x-filename` becomes a directory name | `safeName()` runs `[^\w.-]+ → _`, which blocks `/`, `\` and `..`. Still P2 for other reasons (CS-06: no content sniffing, client-controlled name) but **not** a traversal. |
| `?count=500` renders 500 clips | the route passes `Number(count)` straight through | the job re-clamps to `Math.min(10, …)` before doing any work. Downgraded from P1 to a validation gap inside CS-07. |
| Publish targets are created twice | `schedulerTick` re-enqueues every tick | `publishIdempotencyKey(production, platform, account)` plus an `existing` check means the second insert is skipped. The duplicate *enqueue* is real but harmless — it is `executePublishTarget`'s guard that masks it. |
| Dry-run lies about publishing | writes `status='published'` | it does — but I initially suspected it also wrote a bogus `productions.status`. It does not; the production stays `approved`. The finding (IN-01) is real and is *worse* for the inconsistency, not for a second write. |
| Sessions are stored in plaintext | the cookie is opaque | the `sessions.id` is `tokenHash(token)` — SHA-256 at rest, `expires_at` checked per request. Solid. Only rotation is missing (SEC-21). |
| CSRF is unenforced | the token is client-supplied | `sameSite: 'lax'` + origin check + per-session token compared in middleware. The gap is client-side staleness (WE-03), not server-side absence. |
| Media URLs are guessable | they are base64 in the URL | they are HMAC-signed with an expiry (`media/storage.mjs`) — genuinely good. The finding (CS-10) is only that the payload contains an absolute server path, and that the containment check is a string prefix rather than `path.relative`. |
| `/health` is unauthenticated | obvious hardening gap | it is registered before `requireAuth` **and** returns `ok: true` unconditionally, so it cannot even report a dead database. That is a real finding, but it belongs to NF-14, not a security register entry. |
| `probeBinary` is the readiness bug | TE-04 | the deeper problem is `probeModule` at `registry.mjs:15`: `try { return !!require.resolve?0:0, false; } catch { return false; }` — a comma expression that **always returns `false`**. It is currently unused, so it does nothing; wire it to an engine and that engine becomes permanently "not installed" with no error anywhere. This is the shape TE-04 describes, already written down as dead code. |

## A.4 Reproducing each P0 in under a minute

For a report this size, being checkable matters more than being long. Each of these is one command against a running instance.

```bash
# CS-01 — any viewer sees every import on the instance
curl -s -b viewer.jar localhost:4000/api/clips | jq '.imports | length'          # != 0 for a viewer

# CS-02 — delete removes files outside the row
# (inspect first: the path is derived from a row that is deleted before the rm)
grep -n 'rm' apps/api/src/domain/clips/service.mjs | head

# CS-03 — SSRF
curl -s -X POST localhost:4000/api/clips -H 'content-type: application/json' \
  -b editor.jar -d '{"url":"http://169.254.169.254/latest/meta-data/"}' | jq .id
sleep 20 && curl -s localhost:4000/api/clips/$ID | jq '.stage, .error'           # it fetched

# CS-04 — a viewer rewrites the instance cookie jar
curl -s -X DELETE -b viewer.jar localhost:4000/api/clips/cookies -w '%{http_code}'   # 200

# CS-05 — buffering: watch RSS while uploading
/usr/bin/time -v curl -T 400mb.mp4 "localhost:4000/api/clips/upload?count=3" 2>&1 | grep Maximum
# or simply: two concurrent uploads and watch the process die

# BE-01 — no authorization layer exists to call
grep -rn "channelResolver" apps/api/src | grep -v middleware    # 0 call sites

# BE-02 — any user mints a permanent publish token for anyone's channel
curl -s -X POST localhost:4000/api/users/me/tokens -b viewer.jar \
  -H 'content-type: application/json' -d '{"name":"x","scopes":["publish"]}' | jq '.token' | head -c 12
```

## A.5 Cross-reference: which Part 1 finding is also a Part 2 finding

So you do not fix the same thing twice:

| Clip Studio | Platform equivalent | note |
| --- | --- | --- |
| CS-01 (no ownership) | BE-01 (no authorization) | one mechanism, two surfaces — fix the guard first (TE-05) |
| CS-04 (role-less routes) | BE-02 (tokens), BE-03 (providers) | same missing `requireRole` |
| CS-05 (800 MB buffer) | SEC-22 (no memory ceiling) | streaming fixes the class |
| CS-08 (in-process jobs) | BE-14 (leases), NF-06 (jobs UI) | the queue already exists; imports do not use it |
| CS-09 (phantom clips) | IN-01 (dry-run state) | both are "the record states an outcome that did not happen" |
| CS-11 (readiness lies) | TE-04 (cached false negative) | the same probe, two directions of wrong |

## A.6 Closing note

The four rules at the top of this document — capability lock, encrypted secrets, fail-closed, `channel_id` tenancy — are the right rules, and roughly two of them are enforced by construction. The work is to move the other two from convention to construction, and Clip Studio is where both of them are currently absent.

If you fix only §8.1, the product becomes safe. If you then fix §8.2, it becomes the tool you actually wanted. Everything in §8.3 is worth doing and none of it is urgent.
