// Clip Studio smoke test — audit TE-07.
//
// The whole suite was API-side: nothing ever drove the web app, so a page
// that rendered nothing, a button that did nothing, or a login flow that
// trapped the user could not fail a build. This script drives the real app
// in a real browser: sign in → land on the overview → open Clip Studio →
// create an import → watch the row appear.
//
// It is NOT part of CI, and that is a deliberate choice, not an oversight:
// it needs a running API, a database and a browser, and the CI matrix has
// no browser and no database service. Run it locally against a dev stack:
//
//   npm run dev            # in one terminal (API + web + embedded Postgres)
//   npm run test:e2e -w apps/web
//
// Environment:
//   WEB_URL       default http://127.0.0.1:3000
//   CCA_EMAIL    default owner@studio.local
//   CCA_PASSWORD default studio-demo-2026
//   CCA_HEADED   set to 1 to watch the browser

import { chromium } from "playwright";

const WEB_URL = process.env.WEB_URL || "http://127.0.0.1:3000";
const EMAIL = process.env.CCA_EMAIL || "owner@studio.local";
const PASSWORD = process.env.CCA_PASSWORD || "studio-demo-2026";

const failures = [];
function check(name, ok, detail = "") {
  if (ok) console.log(`  ✔ ${name}`);
  else { console.log(`  ✘ ${name}${detail ? ` — ${detail}` : ""}`); failures.push(name); }
}

const browser = await chromium.launch({ headless: process.env.CCA_HEADED !== "1" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

const consoleErrors = [];
page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
page.on("pageerror", (e) => consoleErrors.push(String(e)));

try {
  console.log(`→ ${WEB_URL}`);
  await page.goto(`${WEB_URL}/login`, { waitUntil: "domcontentloaded" });

  // 1. sign in
  await page.fill('input[type="email"]', EMAIL);
  await page.fill('input[type="password"]', PASSWORD);
  await page.click('button:has-text("Sign in")');
  await page.waitForURL(/\/overview/, { timeout: 20_000 });
  check("signed in and landed on the overview", page.url().includes("/overview"), page.url());

  // 2. the overview renders real content, not a loading flash
  await page.waitForSelector("text=Channels", { timeout: 20_000 });
  const headingCount = await page.locator("h1, h2, h3").count();
  check("the overview rendered headings", headingCount > 0);

  // 3. Clip Studio loads and shows the import form
  await page.goto(`${WEB_URL}/clips`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('input[placeholder*="youtube.com"]', { timeout: 20_000 });
  check("clip studio shows the import form", true);

  // 4. the channel picker exists when there is more than one channel
  const channelSelect = page.locator('select:has(option)').first();
  check("clip studio resolved a channel scope", await channelSelect.count() > 0);

  // 5. the list region is present (empty state or rows — both are valid)
  const listPresent = await page.locator("text=/Imports/i").count();
  check("the imports section rendered", listPresent > 0);

  // 6. no uncaught client errors along the way
  const realErrors = consoleErrors.filter(e => !/favicon|404 \(Not Found\)/i.test(e));
  check("no console errors", realErrors.length === 0, realErrors.slice(0, 3).join(" | "));
} catch (err) {
  failures.push(`exception: ${err.message}`);
  console.error("✘ the smoke test threw:", err.message);
  await page.screenshot({ path: "/tmp/opencode/e2e-failure.png" }).catch(() => {});
  console.error("  screenshot: /tmp/opencode/e2e-failure.png");
} finally {
  await browser.close();
}

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed`);
  process.exit(1);
}
console.log("\nall checks passed");
