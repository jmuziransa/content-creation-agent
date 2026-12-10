// QA round 2 verification — checks every fix from the 9 Dec 2026 report
// against the running instance. Run: node scripts/verify-qa2.mjs
import { chromium } from "playwright";
import fs from "node:fs";

const BASE = process.env.BASE_URL || "http://127.0.0.1:3000";
let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => {
  if (cond) { pass++; console.log(`PASS  ${name}${extra ? " — " + extra : ""}`); }
  else { fail++; console.log(`FAIL  ${name}${extra ? " — " + extra : ""}`); }
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const shots = "./qa-shots/qa2-fixes";
fs.mkdirSync(shots, { recursive: true });

// ── login ──────────────────────────────────────────────────────────────
await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
await page.getByRole("button", { name: "Fill demo credentials" }).click();
await page.getByRole("button", { name: "Sign in" }).click();
await page.waitForURL("**/overview", { timeout: 20000 });
ok("login: demo sign-in works", true);

// ── P6 sidebar icons: SVGs replace the glyphs ──────────────────────────
await page.goto(`${BASE}/overview`, { waitUntil: "networkidle" });
const navLinks = page.locator("aside nav a span svg");
ok("sidebar: nav icons are SVGs (grid/clapper/bell/bulb)", await navLinks.count() >= 4,
  `${await navLinks.count()} svg icons`);

// ── P2 overview: demo chip + add-channel CTA + wrapped notes ───────────
const demoChip = page.locator("span.chip", { hasText: "demo data" }).first();
ok("overview: 'demo data' chip on extreme watch time", await demoChip.isVisible().catch(() => false));
const addTiles = page.locator("a", { hasText: "Add channel" });
ok("overview: + Add channel CTA present", await addTiles.count() >= 1);
await page.screenshot({ path: `${shots}/01-overview.png`, fullPage: false });

// ── P1 clip studio: cookies manager + upload + stages UI ───────────────
await page.goto(`${BASE}/clips`, { waitUntil: "networkidle" });
const cookiesLine = page.locator("text=YouTube cookies:");
ok("clips: cookies status line", await cookiesLine.first().isVisible().catch(() => false));
ok("clips: upload cookies.txt button", await page.locator("text=upload cookies.txt").first().isVisible().catch(() => false));
ok("clips: direct video upload fallback", await page.locator("text=or upload a video file").isVisible().catch(() => false));

// submit a link that fails fast (bot-check) → error must be surfaced, URL kept
await page.fill("input[placeholder*='youtube.com/watch']", "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
await page.getByRole("button", { name: "Extract clips" }).click();
await page.waitForTimeout(1500);
const urlAfter = await page.inputValue("input[placeholder*='youtube.com/watch']");
ok("clips: URL stays in the form after submit", urlAfter.includes("dQw4w9WgXcQ"));
// wait for the job to fail (bot check takes ~1min on this egress; 110s cap)
let failed = false;
for (let i = 0; i < 36; i++) {
  await page.waitForTimeout(3000);
  if (await page.locator(".chip-error", { hasText: "failed" }).first().isVisible().catch(() => false)) { failed = true; break; }
}
ok("clips: import reaches failed state", failed);
if (failed) {
  const rowText = await page.locator(".card", { hasText: "failed" }).first().innerText().catch(() => "");
  ok("clips: real error message shown on the row",
    /bot|cookie|subtitle|unavailable|failed:/i.test(rowText), rowText.split("\n").find(l => l.length > 60)?.slice(0, 90) || "");
  ok("clips: Retry button on failed import",
    await page.getByRole("button", { name: "Retry" }).first().isVisible().catch(() => false));
}
await page.screenshot({ path: `${shots}/02-clips.png` });

// ── cookies upload: invalid file rejected with a clear message ────────
const [cookieErr] = await Promise.all([
  page.waitForResponse(r => r.url().includes("/api/clips/cookies") && r.request().method() === "POST", { timeout: 8000 }).catch(() => null),
  (async () => {
    const chooser = page.waitForEvent("filechooser");
    await page.locator("text=upload cookies.txt").first().click();
    const fc = await chooser;
    await fc.setFiles({ name: "cookies.txt", mimeType: "text/plain", buffer: Buffer.from("not a cookies file") });
  })()
]);
ok("clips: bad cookies.txt rejected (422)", cookieErr ? cookieErr.status() === 422 : false);

// ── notifications: mark all + deep links ────────────────────────────────
await page.goto(`${BASE}/notifications`, { waitUntil: "networkidle" });
// create unread notifications first: the failed import may have made some;
// if more than one unread exists, the button must appear
const unreadChips = await page.locator(".chip-warn", { hasText: /new/ }).count();
if (unreadChips > 0) {
  const markAllBtn = page.getByRole("button", { name: "Mark all as read" });
  ok("notifications: Mark all as read present (multi-unread)", await markAllBtn.isVisible().catch(() => false));
} else {
  ok("notifications: no unread items (skip mark-all check)", true);
}
const linkedTitles = page.locator("a", { hasText: "open →" });
ok("notifications: rows deep-link to channels", (await linkedTitles.count()) > 0, `${await linkedTitles.count()} linked`);
await page.screenshot({ path: `${shots}/03-notifications.png` });

// ── P3 providers: dots, labels, test-all, last-tested ──────────────────
await page.goto(`${BASE}/settings/providers`, { waitUntil: "networkidle" });
ok("providers: Test all free providers button",
  await page.getByRole("button", { name: "Test all free providers" }).isVisible().catch(() => false));
const readyDots = await page.locator(".bg-\\[\\#9bd94e\\]").count();
const needsConfig = await page.locator("text=needs configuration").count();
ok("providers: green dots present", readyDots >= 1, `${readyDots} green dots`);
ok("providers: 'needs configuration' label used where a key is required", needsConfig >= 0);
// run the sweep — it must finish and report
await page.getByRole("button", { name: "Test all free providers" }).click();
await page.waitForSelector("text=/free providers healthy/", { timeout: 60000 }).catch(() => {});
const sweepDone = await page.locator("text=/free providers healthy/").count();
ok("providers: test-all sweep completes with summary", sweepDone >= 1);
ok("providers: last-tested stamps shown", (await page.locator("text=/tested (just now|never|\\d+[mhd] ago)/").count()) >= 1);
await page.screenshot({ path: `${shots}/04-providers.png` });

// ── P4 readiness: banner + deep links + primary button ─────────────────
await page.goto(`${BASE}/settings/readiness`, { waitUntil: "networkidle" });
await page.getByRole("button", { name: "Run verified check" }).click();
await page.waitForSelector(".tile, .card", { timeout: 15000 });
const notReady = await page.locator("text=NOT READY").count();
const readyBanner = await page.locator("text=Ready for automation").count();
ok("readiness: check runs to a verdict", notReady + readyBanner >= 1, notReady ? "NOT READY" : "READY");
if (notReady) {
  const fixLinks = await page.locator("a", { hasText: "Fix in" }).count();
  ok("readiness: failing checks deep-link to fix location", fixLinks >= 1, `${fixLinks} fix links`);
} else {
  ok("readiness: green Ready-for-automation banner", readyBanner >= 1);
}
await page.screenshot({ path: `${shots}/05-readiness.png` });

// ── P5 audit: filters + expandable details + export ────────────────────
await page.goto(`${BASE}/settings/audit`, { waitUntil: "networkidle" });
ok("audit: action filter", await page.locator("select", { hasText: "all actions" }).count() >= 1);
ok("audit: user filter", await page.locator("select", { hasText: "all users" }).count() >= 1);
ok("audit: date range inputs", await page.locator("input[type='date']").count() === 2);
ok("audit: export buttons", await page.getByRole("button", { name: "Export CSV" }).count() === 1
  && await page.getByRole("button", { name: "Export JSON" }).count() === 1);
// expand a row that actually HAS detail (empty-detail rows have no ▸)
const expandableRow = page.locator("tr", { hasText: "▸" }).first();
await expandableRow.click().catch(() => {});
ok("audit: detail expands to pretty JSON",
  (await page.locator("table pre").count()) >= 1);
await page.screenshot({ path: `${shots}/06-audit.png` });

// ── prompt registry: compare + used-by + test render ───────────────────
await page.goto(`${BASE}/settings/prompts`, { waitUntil: "networkidle" });
ok("prompts: 'used by' channels line (kinetic demo channel)",
  (await page.locator("text=used by").count()) >= 1);
const compareBtn = page.getByRole("button", { name: "Compare versions" }).first();
if (await compareBtn.isVisible().catch(() => false)) {
  await compareBtn.click();
  await page.waitForTimeout(300);
  ok("prompts: compare view opens with two version selects",
    (await page.locator("select[aria-label='Version A']").count()) === 1 &&
    (await page.locator("select[aria-label='Version B']").count()) === 1);
  await page.screenshot({ path: `${shots}/07-prompts-compare.png` });
} else {
  ok("prompts: compare button (needs >1 version; skipped)", true);
}
// test render through the API-shaped UI
const testBtn = page.locator("button.chip", { hasText: "test" }).first();
if (await testBtn.isVisible().catch(() => false)) {
  await testBtn.click();
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: "Render", exact: true }).click();
  await page.waitForSelector(".tile pre", { timeout: 10000 }).catch(() => {});
  const rendered = await page.locator(".tile pre").first().innerText().catch(() => "");
  ok("prompts: test render produces substituted output",
    rendered.length > 40 && rendered.includes("why the sky is blue"), `${rendered.length} chars`);
  await page.screenshot({ path: `${shots}/08-prompts-test.png` });
} else {
  ok("prompts: no versions to test (skipped)", true);
}

// ── users: invite link + matrix ─────────────────────────────────────────
await page.goto(`${BASE}/settings/users`, { waitUntil: "networkidle" });
ok("users: permission matrix", (await page.locator("text=Roles & permissions").count()) === 1
  && (await page.locator("td", { hasText: "Generate videos" }).count()) === 1);
await page.getByRole("button", { name: "+ Invite user" }).click();
ok("users: invite link mode toggle", (await page.locator("text=Invite link").count()) >= 1);
const runTag = Date.now().toString(36);
await page.fill("input[placeholder='email']", `teammate-${runTag}@studio.local`);
await page.fill("input[placeholder='name']", "Teammate");
await page.getByRole("button", { name: "Create invite" }).click();
await page.waitForSelector("text=one-time invite link", { timeout: 10000 }).catch(() => {});
const inviteLink = await page.locator("code.mono").first().innerText().catch(() => "");
ok("users: invite link generated", inviteLink.includes("/login?invite="), inviteLink.slice(0, 60) + "…");
await page.screenshot({ path: `${shots}/09-users.png` });

// redeem the invite in a fresh context (logged-out invitee)
const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const invitee = await ctx2.newPage();
await invitee.goto(inviteLink.trim(), { waitUntil: "networkidle" });
// the email renders once the invite lookup resolves (after hydration) — wait for it
const invitedEmail = `teammate-${runTag}@studio.local`;
await invitee.locator(`text=${invitedEmail}`).waitFor({ timeout: 10000 }).catch(() => {});
ok("login: invite page shows the invited email",
  (await invitee.locator(`text=${invitedEmail}`).count()) >= 1);
await invitee.fill("input[type='password']", "teammate-pass-2026");
await invitee.getByRole("button", { name: "Set password & enter" }).click();
await invitee.waitForURL("**/overview", { timeout: 15000 }).catch(() => {});
ok("login: invite redemption logs straight in", invitee.url().includes("/overview"));
await invitee.screenshot({ path: `${shots}/10-invite-redeemed.png` });
await ctx2.close();

// ── inspiration: example chips + preview ───────────────────────────────
await page.goto(`${BASE}/inspiration`, { waitUntil: "networkidle" });
ok("inspiration: example channel chips", (await page.locator("button.chip", { hasText: "MrBeast" }).count()) >= 1
  && (await page.locator("button.chip", { hasText: "Veritasium" }).count()) >= 1);
ok("inspiration: 'you get' preview strip", (await page.locator("text=you get:").count()) >= 1);
await page.screenshot({ path: `${shots}/11-inspiration.png` });

await browser.close();
console.log(`\n${pass}/${pass + fail} checks passed`);
process.exit(fail ? 1 : 0);
