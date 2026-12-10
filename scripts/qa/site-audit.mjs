// site-audit.mjs — walk EVERY page of the studio and report issues:
// JS/console errors, failed backend requests, horizontal overflow at 1440px
// and 375px, clipped elements and broken images. Run against a live stack.
import { chromium } from "playwright";
import fs from "node:fs";

const BASE = process.env.BASE_URL || "http://127.0.0.1:3000";
const SHOTS = "./qa-shots/audit-v4";
fs.mkdirSync(SHOTS, { recursive: true });

const issues = [];   // { page, kind, detail }
const okPages = [];
let shotN = 0;

async function auditPage(ctx, path, label, opts = {}) {
  const page = await ctx.newPage();
  const errors = [], badReqs = [];
  page.on("pageerror", e => errors.push(`pageerror: ${String(e).slice(0, 160)}`));
  page.on("console", m => { if (m.type() === "error") errors.push(`console: ${m.text().slice(0, 160)}`); });
  page.on("response", r => {
    const u = r.url();
    if (r.status() >= 400 && !u.includes("favicon")) badReqs.push(`${r.status()} ${u.replace(BASE, "")}`);
  });
  try {
    await page.goto(`${BASE}${path}`, { waitUntil: "networkidle", timeout: 30000 });
  } catch (e) {
    issues.push({ page: path, kind: "nav", detail: `navigation failed: ${String(e).slice(0, 120)}` });
    await page.close();
    return;
  }
  await page.waitForTimeout(700);

  // runtime checks in page context
  const findings = await page.evaluate(() => {
    const out = [];
    const doc = document.scrollingElement;
    if (doc.scrollWidth > window.innerWidth + 1) {
      out.push(`horizontal overflow: page is ${doc.scrollWidth}px wide at ${window.innerWidth}px viewport`);
    }
    // clipped elements: visible elements poking past the right edge —
    // EXCEPT inside a horizontally scrollable ancestor that itself fits
    // the viewport (tab bars with overflow-x-auto are legit on mobile)
    const offenders = [];
    for (const el of document.querySelectorAll("body *")) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.right > window.innerWidth + 8 && r.left >= 0) {
        const cs = getComputedStyle(el);
        if (cs.position === "fixed" || cs.display === "none") continue;
        // walk ancestors: scrollable container that fits → reachable, skip
        let a = el.parentElement, scrollable = false;
        while (a && a !== document.body) {
          const acs = getComputedStyle(a);
          if (/(auto|scroll)/.test(acs.overflowX)) {
            const ar = a.getBoundingClientRect();
            if (ar.right <= window.innerWidth + 8) { scrollable = true; break; }
          }
          a = a.parentElement;
        }
        if (scrollable) continue;
        offenders.push(`${el.tagName.toLowerCase()}.${String(el.className).split(" ").slice(0, 2).join(".")} right=${Math.round(r.right)}px`);
        if (offenders.length >= 4) break;
      }
    }
    if (offenders.length) out.push(`clipped elements: ${offenders.join(" | ")}`);
    // broken images
    const brokenImgs = [];
    for (const img of document.querySelectorAll("img")) {
      if (img.complete && img.naturalWidth === 0 && !img.src.includes("favicon")) {
        brokenImgs.push(img.src.split("/").pop()?.slice(0, 40) || "img");
        if (brokenImgs.length >= 3) break;
      }
    }
    if (brokenImgs.length) out.push(`broken images: ${brokenImgs.join(", ")}`);
    // empty main content (suspicious blank pages)
    const main = document.querySelector("main") || document.body;
    if (main && main.innerText.trim().length < 10) out.push("page appears blank (<10 chars of text)");
    return out;
  });

  for (const f of findings) issues.push({ page: path, kind: "layout", detail: f });
  for (const e of [...new Set(errors)]) issues.push({ page: path, kind: "js", detail: e });
  for (const r of [...new Set(badReqs)]) issues.push({ page: path, kind: "http", detail: r });

  if (opts.shot) {
    shotN++;
    await page.screenshot({ path: `${SHOTS}/${String(shotN).padStart(2, "0")}-${label}.png` });
  }
  if (!findings.length && !errors.length && !badReqs.length) okPages.push(path);
  await page.close();
}

const browser = await chromium.launch();

// ── pass 1: logged-in desktop ────────────────────────────────────────────
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const login = await ctx.newPage();
await login.goto(`${BASE}/login`, { waitUntil: "networkidle" });
await login.getByRole("button", { name: "Fill demo credentials" }).click();
await login.getByRole("button", { name: "Sign in" }).click();
await login.waitForURL("**/overview", { timeout: 20000 });
await login.close();

// discover channels
const probe = await ctx.newPage();
await probe.goto(`${BASE}/overview`, { waitUntil: "networkidle" });
const channels = await probe.evaluate(async () => {
  const r = await fetch("/api/channels", { credentials: "same-origin" });
  const d = await r.json();
  return (d.channels || []).map(c => ({ id: c.id, name: c.name }));
});
await probe.close();
console.log(`channels discovered: ${channels.map(c => c.name).join(", ")}`);

const pages = [
  ["/overview", "overview", true],
  ["/clips", "clips", true],
  ["/notifications", "notifications", false],
  ["/inspiration", "inspiration", true],
  ["/channels/new", "channels-new", true],
  ["/settings", "settings-hub", false],
  ["/settings/providers", "providers", false],
  ["/settings/prompts", "prompts", false],
  ["/settings/readiness", "readiness", true],
  ["/settings/users", "users", false],
  ["/settings/audit", "audit", false]
];
for (const ch of channels) {
  for (const [slug, , shot] of [
    ["overview", true], ["content", true], ["pipeline", false],
    ["calendar", false], ["engagement", false], ["settings", false]
  ]) {
    pages.push([`/channels/${ch.id}/${slug}`, `ch-${slug}`, shot]);
  }
}
for (const [p, label, shot] of pages) await auditPage(ctx, p, label, { shot });
await ctx.close();

// ── pass 2: public pages, logged out ────────────────────────────────────
const pub = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await auditPage(pub, "/", "landing", { shot: true });
await auditPage(pub, "/login", "login", { shot: false });
await auditPage(pub, "/channels/xyz/overview", "bad-channel-404", { shot: false });
await pub.close();

// ── pass 3: mobile 375px — overflow only ─────────────────────────────────
const mob = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
const mlogin = await mob.newPage();
await mlogin.goto(`${BASE}/login`, { waitUntil: "networkidle" });
await mlogin.getByRole("button", { name: "Fill demo credentials" }).click();
await mlogin.getByRole("button", { name: "Sign in" }).click();
await mlogin.waitForURL("**/overview", { timeout: 20000 });
await mlogin.close();
for (const p of ["/overview", "/clips", "/notifications", "/inspiration", "/channels/new",
  "/settings", "/settings/providers", "/settings/prompts", "/settings/readiness",
  "/settings/users", "/settings/audit",
  ...(channels.flatMap(c => ["overview", "content", "pipeline", "calendar", "engagement", "settings"].map(s => `/channels/${c.id}/${s}`)))]) {
  await auditPage(mob, p, "mobile", { shot: false });
}
await mob.close();
await browser.close();

// ── report ───────────────────────────────────────────────────────────────
console.log(`\n==== AUDIT REPORT — ${okPages.length + issues.length ? okPages.length : 0} clean pages, ${issues.length} issues ====`);
for (const i of issues) console.log(`[${i.kind}] ${i.page}\n    ${i.detail}`);
if (!issues.length) console.log("no issues found");
fs.writeFileSync(`${SHOTS}/audit-report.txt`, issues.map(i => `[${i.kind}] ${i.page} — ${i.detail}`).join("\n") || "no issues found");
process.exit(0);
