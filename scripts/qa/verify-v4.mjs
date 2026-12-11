// verify-v4.mjs — QA report v4 verification: readiness button fit, Clip
// Studio progress bar (incl. reload persistence), channel Content library,
// Overview note visibility. Plus a live end-to-end content-library walk.
import { chromium } from "playwright";
import { createRequire } from "node:module";
import fs from "node:fs";

const BASE = process.env.BASE_URL || "http://127.0.0.1:3000";
const require = createRequire("/home/z/my-project/content-creation-agent/package.json");
const pg = require("pg");
let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => {
  if (cond) { pass++; console.log(`PASS  ${name}${extra ? " — " + extra : ""}`); }
  else { fail++; console.log(`FAIL  ${name}${extra ? " — " + extra : ""}`); }
};
const SHOTS = "./qa-shots/qa-v4";
fs.mkdirSync(SHOTS, { recursive: true });

// ── synthetic running import (stage=download) so the progress UI can be
// verified without waiting on YouTube's bot-check timing ──────────────
const db = new pg.Client({ connectionString: "postgres://postgres:postgres@localhost:5433/postgres" });
await db.connect();
const impId = "imp_audit_progress";
await db.query(`DELETE FROM source_imports WHERE id=$1`, [impId]);
await db.query(
  `INSERT INTO source_imports (id, source_url, video_id, status, stage, options, source_type)
   VALUES ($1, 'https://www.youtube.com/watch?v=progressTest', 'progressTest', 'processing', 'download', '{}', 'url')`,
  [impId]
);

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();

// login
await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
await page.getByRole("button", { name: "Fill demo credentials" }).click();
await page.getByRole("button", { name: "Sign in" }).click();
await page.waitForURL("**/overview", { timeout: 20000 });
ok("login: demo sign-in works", true);

// ── v4-P4: overview notes fully visible (no clipping inside their box) ─
await page.locator(".card .t-caption", { hasText: "Estimated revenue" }).first().waitFor({ timeout: 10000 });
const notes = await page.evaluate(() => {
  const out = [];
  for (const el of document.querySelectorAll(".card .t-caption")) {
    if (el.scrollHeight > el.clientHeight + 2 || el.scrollWidth > el.clientWidth + 2) {
      out.push(`${el.textContent?.slice(0, 40)}…`);
    }
  }
  return out;
});
ok("overview: KPI helper notes fully visible (no clipped text)", notes.length === 0, notes.join("; ") || "all fit");
ok("overview: revenue note reads cleanly",
  (await page.locator("text=estimate — sync refines it").count()) >= 1);
await page.screenshot({ path: `${SHOTS}/01-overview.png` });

// ── v4-P2: progress bar on a running import, incl. reload persistence ──
await page.goto(`${BASE}/clips`, { waitUntil: "networkidle" });
await page.waitForTimeout(800);
const progressBar = page.locator('[role="progressbar"]').first();
ok("clips: progress bar visible on running import", await progressBar.isVisible().catch(() => false));
const stageText = await page.locator("text=Stage 4/7 — Downloading video…").count();
ok("clips: stage stepper shows 'Stage 4/7 — Downloading video…'", stageText >= 1);
const elapsed = await page.locator("text=/elapsed/").count();
ok("clips: elapsed time shown", elapsed >= 1);
const stepperDots = await page.locator(".animate-pulse").count();
ok("clips: current stage pulses", stepperDots >= 1);
// navigate away and come back — progress must still be there (DB-backed)
await page.goto(`${BASE}/overview`, { waitUntil: "networkidle" });
await page.goto(`${BASE}/clips`, { waitUntil: "networkidle" });
await page.waitForTimeout(800);
ok("clips: progress survives navigate-away + return",
  await page.locator('[role="progressbar"]').first().isVisible().catch(() => false));
await page.screenshot({ path: `${SHOTS}/02-clips-progress.png` });
// clean up the synthetic row (leave the UI honest)
await db.query(`DELETE FROM source_imports WHERE id=$1`, [impId]);

// ── v4-P1: readiness button label fits inside its pill ────────────────
await page.goto(`${BASE}/settings/readiness`, { waitUntil: "networkidle" });
const btnFits = await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll("button")).find(x => /Run verified check/.test(x.textContent || ""));
  if (!b) return null;
  return b.scrollWidth <= b.clientWidth + 1 && b.scrollHeight <= b.clientHeight + 1;
});
ok("readiness: 'Run verified check' label fits the button (no overflow)", btnFits === true);
await page.screenshot({ path: `${SHOTS}/03-readiness.png` });

// ── v4-P3: channel Content library ─────────────────────────────────────
const channels = await page.evaluate(async () => {
  const r = await fetch("/api/channels", { credentials: "same-origin" });
  return (await r.json()).channels;
});
const wif = channels.find(c => c.name === "What If Lab");
await page.goto(`${BASE}/channels/${wif.id}/content`, { waitUntil: "networkidle" });
await page.waitForTimeout(600);
ok("content: tab renders with library header", (await page.locator("text=every video this channel has produced").count()) >= 1);
const cards = await page.locator(".card .aspect-\\[9\\/16\\], .card .aspect-video").count();
ok("content: production cards with thumbnails", cards >= 3, `${cards} cards`);
ok("content: status chips present",
  (await page.locator(".chip", { hasText: "published" }).count()) >= 1);
ok("content: platform chips present",
  (await page.locator(".chip", { hasText: "youtube" }).first().isVisible().catch(() => false)));
// filters work (scope to CARD chips — filter buttons share the .chip class)
await page.locator("button.chip", { hasText: "Scheduled" }).first().click();
await page.waitForTimeout(300);
const cardChips = await page.locator(".card .chip").allInnerTexts();
const schedCards = cardChips.filter(t => t.includes("scheduled")).length;
const reviewLeft = cardChips.filter(t => t.includes("in review")).length;
ok("content: Scheduled filter isolates scheduled items", schedCards >= 1 && reviewLeft === 0,
  `cards show: ${cardChips.join(", ")}`);
await page.screenshot({ path: `${SHOTS}/04-content-library.png` });

// View dialog opens (reused ReviewDialog) and the video is playable —
// scope to the card action button (getByRole name-matching is substring,
// so a bare "View" also matches the channel "Overview" tab)
await page.locator("button.chip", { hasText: "All" }).first().click();
await page.waitForTimeout(300);
await page.locator(".card .btn-ghost", { hasText: "View" }).first().click();
await page.waitForTimeout(1500);
ok("content: View dialog opens with the production",
  (await page.locator("video").count()) >= 1);
await page.screenshot({ path: `${SHOTS}/05-content-dialog.png` });
await page.keyboard.press("Escape");

// the failed-publish demo item shows its error on Money Curiosities
const mc = channels.find(c => c.name === "Money Curiosities");
await page.goto(`${BASE}/channels/${mc.id}/content`, { waitUntil: "networkidle" });
ok("content: failed publish surfaces in library",
  (await page.locator(".chip", { hasText: "failed" }).count()) >= 1);

// thumbnails actually load (signed media URLs resolve)
const thumbOk = await page.evaluate(async () => {
  const img = document.querySelector(".card img");
  if (!img) return false;
  await img.decode().catch(() => {});
  return img.complete && img.naturalWidth > 0;
});
ok("content: thumbnails load via signed media URLs", thumbOk);

// ── API shape check ─────────────────────────────────────────────────────
const apiShape = await page.evaluate(async (id) => {
  const r = await fetch(`/api/channels/${id}/content`, { credentials: "same-origin" });
  const d = await r.json();
  return d;
}, wif.id);
ok("content: API returns items + counts",
  Array.isArray(apiShape.items) && apiShape.items.length >= 3 && apiShape.counts.total >= 3,
  `${apiShape.items?.length} items, statuses: ${[...new Set(apiShape.items?.map(i => i.display_status))].join(", ")}`);

await browser.close();
await db.end();
console.log(`\n${pass}/${pass + fail} checks passed`);
process.exit(fail ? 1 : 0);
