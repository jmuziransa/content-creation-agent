import { chromium } from 'playwright';
const WEB_URL = process.env.WEB_URL || 'http://127.0.0.1:3000';
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const bad = [];
page.on('response', res => {
  if (res.status() >= 400) bad.push(`${res.status()} ${res.request().method()} ${res.url()}`);
});
page.on('console', m => { if (m.type() === 'error') console.log('CONSOLE-ERR:', m.text().slice(0, 200)); });
page.on('pageerror', e => console.log('PAGE-ERR:', String(e).slice(0, 300)));

await page.goto(`${WEB_URL}/login`, { waitUntil: 'domcontentloaded' });
await page.fill('input[type="email"]', 'owner@studio.local');
await page.fill('input[type="password"]', 'studio-demo-2026');
await page.click('button:has-text("Sign in")');
await page.waitForURL(/\/overview/, { timeout: 20000 });
console.log('== overview loaded, statuses so far ==');
bad.forEach(b => console.log('  ', b));
bad.length = 0;

// walk the nav like a user: every page, letting each settle
const routes = ['/overview', '/channels', '/notifications', '/settings', '/settings/providers',
  '/settings/prompts', '/settings/readiness', '/settings/users', '/inspiration', '/clip-studio'];
for (const r of routes) {
  bad.length = 0;
  await page.goto(`${WEB_URL}${r}`, { waitUntil: 'networkidle', timeout: 30000 }).catch(e => console.log(`NAV-FAIL ${r}: ${String(e).slice(0, 120)}`));
  await page.waitForTimeout(400);
  console.log(`== ${r} ==`);
  if (!bad.length) console.log('   clean');
  bad.forEach(b => console.log('  ', b));
}

// per-channel pages of the first channel
const chHref = await page.evaluate(() => {
  const a = [...document.querySelectorAll('a[href*="/channels/"]')].map(a => a.getAttribute('href')).find(h => /\/channels\/[^/]+$/.test(h || ''));
  return a;
});
console.log('first channel link:', chHref);
if (chHref) {
  const id = chHref.split('/').pop();
  for (const suffix of ['', '/pipeline', '/calendar', '/engagement', '/analytics', '/library', '/settings']) {
    bad.length = 0;
    await page.goto(`${WEB_URL}${chHref}${suffix}`, { waitUntil: 'networkidle', timeout: 30000 }).catch(e => console.log(`NAV-FAIL ${chHref}${suffix}: ${String(e).slice(0, 120)}`));
    await page.waitForTimeout(400);
    console.log(`== ${chHref}${suffix} ==`);
    if (!bad.length) console.log('   clean');
    bad.forEach(b => console.log('  ', b));
  }
}
await browser.close();
