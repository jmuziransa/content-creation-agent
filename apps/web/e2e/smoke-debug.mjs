import { chromium } from 'playwright';
const WEB_URL = 'http://127.0.0.1:3000';
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('response', res => { 
  if (res.status() >= 400) console.log('BAD:', res.status(), res.request().method(), res.url());
});
page.on('console', m => { if (m.type() === 'error') console.log('CONSOLE-ERR:', m.text().slice(0, 200)); });

await page.goto('http://127.0.0.1:3000/login', { waitUntil: 'domcontentloaded' });
await page.fill('input[type="email"]', 'owner@studio.local');
await page.fill('input[type="password"]', 'studio-demo-2026');
await page.click('button:has-text("Sign in")');
await page.waitForURL(/\/overview/, { timeout: 20000 });
await page.waitForTimeout(2000);
console.log('=== After login, checking overview ===');
page.on('response', res => { 
  if (res.status() >= 400) console.log('BAD:', res.status(), res.request().method(), res.url());
});
await page.waitForTimeout(3000);
await browser.close();
console.log('Done');
