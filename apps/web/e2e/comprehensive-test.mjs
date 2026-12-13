import { chromium } from 'playwright';

const WEB_URL = 'http://127.0.0.1:3001';
const EMAIL = 'owner@studio.local';
const PASSWORD = 'studio-demo-2026';

const defects = [];
const visitedUrls = new Set();

function logDefect(category, severity, description, url, details = '') {
  defects.push({ category, severity, description, url, details, timestamp: new Date().toISOString() });
  console.log(`\n[${severity}] ${category}: ${description}`);
  if (details) console.log(`  Details: ${details}`);
  console.log(`  URL: ${url}`);
}

async function checkPage(page, url, description) {
  if (visitedUrls.has(url)) return;
  visitedUrls.add(url);
  
  const errors = [];
  page.on('console', msg => {
    if (msg.type() === 'error') {
      errors.push(`Console Error: ${msg.text()}`);
    }
  });
  page.on('pageerror', err => {
    errors.push(`Page Error: ${err.message}`);
  });
  
  const failedRequests = [];
  page.on('response', response => {
    if (response.status() >= 400) {
      failedRequests.push(`${response.status()} ${response.request().method()} ${response.url()}`);
    }
  });
  
  try {
    await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(1000);
    
    // Check for common issues
    const title = await page.title();
    const bodyText = await page.locator('body').innerText().catch(() => '');
    
    if (errors.length > 0) {
      errors.forEach(e => logDefect('Console/JS Error', 'high', e, url));
    }
    
    if (failedRequests.length > 0) {
      failedRequests.forEach(r => logDefect('Failed Request', 'high', r, url));
    }
    
    // Check for empty content
    if (!bodyText || bodyText.trim().length < 10) {
      logDefect('Empty Content', 'medium', 'Page appears to have little or no content', url, `Title: ${title}`);
    }
    
    // Check for error states
    if (bodyText.toLowerCase().includes('error') || bodyText.toLowerCase().includes('failed') || bodyText.toLowerCase().includes('500') || bodyText.toLowerCase().includes('404')) {
      logDefect('Possible Error State', 'medium', 'Page contains error-like text', url, bodyText.substring(0, 200));
    }
    
    console.log(`✓ ${description}: ${url} (${errors.length} errors, ${failedRequests.length} failed requests)`);
    return { errors, failedRequests, title, bodyText };
  } catch (e) {
    logDefect('Navigation Error', 'critical', `Failed to load page: ${e.message}`, url);
    return { errors: [e.message], failedRequests: [], title: '', bodyText: '' };
  }
}

async function testAllButtons(page, url, context) {
  const buttons = await page.locator('button, a[role="button"], input[type="button"], input[type="submit"]').all();
  console.log(`  Found ${buttons.length} interactive elements on ${url}`);
  
  for (let i = 0; i < buttons.length; i++) {
    const btn = buttons[i];
    try {
      const isVisible = await btn.isVisible().catch(() => false);
      const isEnabled = await btn.isEnabled().catch(() => true);
      const text = (await btn.innerText().catch(() => '') || await btn.getAttribute('aria-label').catch(() => '') || await btn.getAttribute('title').catch(() => '') || 'unnamed').trim().substring(0, 50);
      
      if (!isVisible || !isEnabled) continue;
      
      // Try clicking
      const beforeUrl = page.url();
      try {
        await btn.click({ timeout: 5000, trial: false });
        await page.waitForTimeout(500);
        
        const afterUrl = page.url();
        if (afterUrl !== beforeUrl) {
          console.log(`  ✓ Click "${text}" navigated to ${afterUrl}`);
          // Check the new page
          await checkPage(page, afterUrl, `Button click: ${text}`);
        } else {
          // Check for modals, dropdowns, toasts
          const hasModal = await page.locator('[role="dialog"], [role="alertdialog"], .modal, [data-modal]').count().catch(() => 0);
          const hasToast = await page.locator('[role="alert"], .toast, .notification').count().catch(() => 0);
          if (hasModal > 0 || hasToast > 0) {
            console.log(`  ✓ Click "${text}" opened modal/toast`);
          } else {
            console.log(`  → Click "${text}" (no navigation, no modal)`);
          }
        }
        
        // Go back if we navigated
        if (page.url() !== beforeUrl) {
          await page.goBack().catch(() => {});
          await page.waitForTimeout(300);
        }
      } catch (e) {
        logDefect('Button Click Error', 'medium', `Button "${text}" threw: ${e.message}`, page.url());
      }
    } catch (e) {
      // Skip buttons that error during inspection
    }
  }
}

async function runComprehensiveTest() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  
  // Track all console errors
  const allErrors = [];
  page.on('console', msg => {
    if (msg.type() === 'error') allErrors.push(msg.text());
  });
  page.on('pageerror', err => allErrors.push(err.message));
  
  try {
    console.log('=== Starting Comprehensive Test ===\n');
    
    // 1. Login
    console.log('--- 1. Login ---');
    await page.goto(`${WEB_URL}/login`, { waitUntil: 'networkidle' });
    await page.fill('input[type="email"]', 'owner@studio.local');
    await page.fill('input[type="password"]', 'studio-demo-2026');
    await page.click('button:has-text("Sign in")');
    await page.waitForURL(/\/overview/, { timeout: 20000 });
    console.log('✓ Logged in successfully');
    
    // 2. Overview page
    console.log('\n--- 2. Overview Page ---');
    await checkPage(page, `${WEB_URL}/overview`, 'Overview');
    await testAllButtons(page, page.url(), 'overview');
    
    // 3. Channels page
    console.log('\n--- 3. Channels Page ---');
    await checkPage(page, `${WEB_URL}/channels`, 'Channels List');
    await testAllButtons(page, page.url(), 'channels');
    
    // 4. Navigate to first channel
    console.log('\n--- 4. Channel Detail Pages ---');
    const channelLinks = await page.locator('a[href^="/channels/"]').all();
    const channelUrls = [];
    for (const link of channelLinks) {
      const href = await link.getAttribute('href');
      if (href && href.match(/\/channels\/[^/]+$/)) {
        channelUrls.push(`${WEB_URL}${href}`);
      }
    }
    
    // Test first channel's pages
    if (channelUrls.length > 0) {
      const baseChannelUrl = channelUrls[0].replace(/\/overview$/, '');
      
      const channelPages = [
        { url: `${baseChannelUrl}/overview`, name: 'Channel Overview' },
        { url: `${baseChannelUrl}/pipeline`, name: 'Pipeline' },
        { url: `${baseChannelUrl}/calendar`, name: 'Calendar' },
        { url: `${baseChannelUrl}/content`, name: 'Content Library' },
        { url: `${baseChannelUrl}/engagement`, name: 'Engagement' },
        { url: `${baseChannelUrl}/analytics`, name: 'Analytics' },
        { url: `${baseChannelUrl}/settings`, name: 'Channel Settings' },
      ];
      
      for (const { url, name } of channelPages) {
        console.log(`\n--- ${name} ---`);
        await checkPage(page, url, name);
        await testAllButtons(page, page.url(), name.toLowerCase().replace(' ', '-'));
      }
    }
    
    // 5. Clips page
    console.log('\n--- 5. Clip Studio ---');
    await checkPage(page, `${WEB_URL}/clips`, 'Clip Studio');
    await testAllButtons(page, page.url(), 'clips');
    
    // 6. Inspiration page
    console.log('\n--- 6. Inspiration ---');
    await checkPage(page, `${WEB_URL}/inspiration`, 'Inspiration');
    await testAllButtons(page, page.url(), 'inspiration');
    
    // 7. Notifications page
    console.log('\n--- 7. Notifications ---');
    await checkPage(page, `${WEB_URL}/notifications`, 'Notifications');
    await testAllButtons(page, page.url(), 'notifications');
    
    // 8. Settings pages
    console.log('\n--- 8. Settings Pages ---');
    const settingsPages = [
      { url: `${WEB_URL}/settings`, name: 'General Settings' },
      { url: `${WEB_URL}/settings/providers`, name: 'Providers' },
      { url: `${WEB_URL}/settings/prompts`, name: 'Prompt Registry' },
      { url: `${WEB_URL}/settings/readiness`, name: 'Readiness' },
      { url: `${WEB_URL}/settings/users`, name: 'Users' },
      { url: `${WEB_URL}/settings/audit`, name: 'Audit Log' },
    ];
    
    for (const { url, name } of settingsPages) {
      console.log(`\n--- ${name} ---`);
      await checkPage(page, url, name);
      await testAllButtons(page, page.url(), name.toLowerCase().replace(' ', '-'));
    }
    
    // 9. Test forms and inputs
    console.log('\n--- 10. Form Validation Tests ---');
    await testFormValidation(page);
    
    // 10. Test navigation from sidebar
    console.log('\n--- 11. Sidebar Navigation ---');
    await testSidebarNavigation(page);
    
  } catch (e) {
    console.error('Test error:', e);
    logDefect('Test Framework Error', 'critical', `Test framework threw: ${e.message}`, page.url());
  } finally {
    await browser.close();
  }
  
  // Summary
  console.log('\n=== DEFECT SUMMARY ===');
  if (defects.length === 0) {
    console.log('✓ No defects found!');
  } else {
    const bySeverity = {};
    for (const d of defects) {
      bySeverity[d.severity] = (bySeverity[d.severity] || 0) + 1;
    }
    console.log(`Total: ${defects.length} defects`);
    for (const [sev, count] of Object.entries(bySeverity)) {
      console.log(`  ${sev}: ${count}`);
    }
    
    // Group by category
    const byCategory = {};
    for (const d of defects) {
      if (!byCategory[d.category]) byCategory[d.category] = [];
      byCategory[d.category].push(d);
    }
    
    console.log('\n--- Defects by Category ---');
    for (const [cat, items] of Object.entries(byCategory)) {
      console.log(`\n${cat} (${items.length}):`);
      for (const d of items) {
        console.log(`  [${d.severity}] ${d.description}`);
        console.log(`    URL: ${d.url}`);
        if (d.details) console.log(`    Details: ${d.details}`);
      }
    }
  }
  
  return defects;
}

async function testFormValidation(page) {
  // Test login form validation
  await page.goto(`${WEB_URL}/login`, { waitUntil: 'networkidle' });
  
  // Test empty submit
  await page.click('button[type="submit"]');
  await page.waitForTimeout(500);
  const errorVisible = await page.locator('[role="alert"], .error, .text-error').isVisible().catch(() => false);
  if (!errorVisible) {
    logDefect('Form Validation', 'medium', 'Login form allows empty submit', page.url());
  } else {
    console.log('  ✓ Login form rejects empty submit');
  }
  
  // Test invalid email
  await page.fill('input[type="email"]', 'not-an-email');
  await page.fill('input[type="password"]', 'password123');
  await page.click('button[type="submit"]');
  await page.waitForTimeout(500);
  const invalidEmailError = await page.locator('text=/invalid email/i').isVisible().catch(() => false);
  if (!invalidEmailError) {
    logDefect('Form Validation', 'medium', 'Login form accepts invalid email format', page.url());
  } else {
    console.log('  ✓ Login form rejects invalid email');
  }
}

async function testSidebarNavigation(page) {
  // Test main navigation links
  const navLinks = [
    { selector: 'a[href="/overview"]', name: 'Overview' },
    { selector: 'a[href="/channels"]', name: 'Channels' },
    { selector: 'a[href="/clips"]', name: 'Clip Studio' },
    { selector: 'a[href="/notifications"]', name: 'Notifications' },
    { selector: 'a[href="/inspiration"]', name: 'Inspiration' },
    { selector: 'a[href="/settings"]', name: 'Settings' },
  ];
  
  for (const { selector, name } of navLinks) {
    try {
      const link = page.locator(selector).first();
      if (await link.isVisible().catch(() => false)) {
        const beforeUrl = page.url();
        await link.click();
        await page.waitForTimeout(500);
        await checkPage(page, page.url(), `Sidebar: ${name}`);
        console.log(`  ✓ ${name} navigation works`);
      }
    } catch (e) {
      logDefect('Sidebar Navigation', 'medium', `${name} navigation failed: ${e.message}`, page.url());
    }
  }
}

await runComprehensiveTest();
process.exit(defects.some(d => d.severity === 'critical' || d.severity === 'high') ? 1 : 0);
