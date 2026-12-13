import { chromium } from 'playwright';
const WEB_URL = process.env.WEB_URL || 'http://127.0.0.1:3000';
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const bad = [];
page.on('response', res => { if (res.status() >= 400) bad.push(`${res.status()} ${res.request().method()} ${res.url().replace(WEB_URL, '')}`); });
page.on('console', m => { if (m.type() === 'error') console.log('  CONSOLE-ERR:', m.text().slice(0, 220)); });
page.on('pageerror', e => console.log('  PAGE-ERR:', String(e).slice(0, 300)));

await page.goto(`${WEB_URL}/login`, { waitUntil: 'domcontentloaded' });
await page.fill('input[type="email"]', 'owner@studio.local');
await page.fill('input[type="password"]', 'studio-demo-2026');
await page.click('button:has-text("Sign in")');
await page.waitForURL(/\/overview/, { timeout: 20000 });
await page.waitForTimeout(800);

// collect channel ids from the sidebar
const hrefs = await page.evaluate(() =>
  [...new Set([...document.querySelectorAll('a[href^="/channels/"]')].map(a => a.getAttribute('href')))]
);
console.log('channel hrefs:', JSON.stringify(hrefs.slice(0, 4)));
const base = hrefs.find(h => /\/channels\/[^/]+\/overview/.test(h))?.replace('/overview', '');

const routes = base ? [
  '/overview', '/notifications', '/inspiration', '/clips', '/settings', '/settings/providers',
  '/settings/prompts', '/settings/readiness', '/settings/users', '/settings/audit', '/setup',
  `${base}/overview`, `${base}/pipeline`, `${base}/calendar`, `${base}/content`, `${base}/engagement`, `${base}/settings`
] : ['/overview', '/notifications', '/inspiration', '/clips', '/settings'];

for (const r of routes) {
  bad.length = 0;
  await page.goto(`${WEB_URL}${r}`, { waitUntil: 'networkidle', timeout: 30000 }).catch(e => console.log(`NAV-FAIL ${r}: ${String(e).slice(0, 140)}`));
  await page.waitForTimeout(500);
  const h1 = await page.evaluate(() => document.querySelector('h1')?.textContent?.trim() || document.title);
  console.log(`== ${r}  [h1: ${h1}] ==`);
  if (!bad.length) console.log('   clean');
  bad.forEach(b => console.log('  ', b));
}
await browser.close();
