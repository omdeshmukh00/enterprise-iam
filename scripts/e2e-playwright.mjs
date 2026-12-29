import fs from 'fs';
import path from 'path';

function loadSimpleEnv(envPath) {
  if (!fs.existsSync(envPath)) return {};
  const result = {};
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    result[key] = val;
  }
  return result;
}

const idpEnv = loadSimpleEnv(path.resolve(process.cwd(), 'apps/identity-server/.env'));

async function runE2E() {
  const { chromium } = await import('playwright');

  const adminEmail = (process.env.INITIAL_ADMIN_EMAIL || idpEnv.INITIAL_ADMIN_EMAIL || 'admin@example.com').trim();
  const adminPassword = (process.env.INITIAL_ADMIN_PASSWORD || idpEnv.INITIAL_ADMIN_PASSWORD || 'ChangeMeImmediately').trim();

  const browser = await chromium.launch({ headless: true });
  const consoleErrors = [];
  const pageErrors = [];

  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const page = await context.newPage();

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        // Ignore expected HTTP 401/403 status log during intentional unauthorized checks
        if (!text.includes('401') && !text.includes('403') && !text.includes('status of 4')) {
          consoleErrors.push(text);
        }
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(String(err));
    });

    // 1. Landing Page (:3001)
    console.log('1. Checking SaaS Landing Page (http://localhost:3001)...');
    await page.goto('http://localhost:3001', { waitUntil: 'networkidle' });
    await page.getByText('Authentication for every application.').waitFor({ timeout: 10000 });
    const bgColor = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    if (bgColor !== 'rgb(246, 246, 246)') {
      throw new Error(`Expected #F6F6F6 body background, got ${bgColor}`);
    }

    // Check mobile responsive viewport on landing
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByText('Authentication for every application.').waitFor({ timeout: 5000 });
    await page.setViewportSize({ width: 1440, height: 900 });

    // 2. Standalone Superadmin Portal Login (:3000) — strictly separated from :3001 & :3002
    console.log('2. Testing Standalone Superadmin Portal (:3000) + Developer Dashboard (:3002)...');
    await page.goto('http://localhost:3000', { waitUntil: 'networkidle' });
    await page.waitForURL((u) => u.origin === 'http://localhost:3000' && u.pathname === '/login', {
      timeout: 15000,
    });
    await page.getByText('Superadmin Console').waitFor({ timeout: 10000 });
    await page.locator('#superadmin-email').fill(adminEmail);
    await page.locator('#superadmin-password').fill(adminPassword);
    await page.locator('button[type="submit"]').click();
    await page.waitForURL((u) => u.origin === 'http://localhost:3000' && u.pathname === '/', {
      timeout: 15000,
    });
    await page.getByText('Role:').waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: 'Database health' }).click();
    await page.getByText('PostgreSQL').first().waitFor({ timeout: 10000 });
    await page.getByText('MongoDB').first().waitFor({ timeout: 10000 });

    // Superadmin directory tab: create a temporary VIEWER and remove cleanly
    await page.getByRole('button', { name: 'Superadmin directory' }).click();
    await page.getByText('Isolated Superadmin Directory').waitFor({ timeout: 10000 });
    const tempOpEmail = `pw_viewer_${Date.now()}@example.com`;
    await page.getByRole('button', { name: 'Add superadmin user' }).click();
    await page.locator('input[placeholder="First name"]').fill('Playwright');
    await page.locator('input[placeholder="Last name"]').fill('Viewer');
    await page.locator('input[placeholder="operator@company.com"]').fill(tempOpEmail);
    await page.locator('input[placeholder*="Strong password"]').fill('ViewerPass123!');
    await page.getByRole('button', { name: 'Save directory user' }).click();
    await page.getByText(tempOpEmail).waitFor({ timeout: 10000 });
    const opRow = page.locator('tr', { hasText: tempOpEmail });
    await opRow.getByRole('button', { name: 'Remove' }).click();
    await page.waitForTimeout(1000);

    // Confirm :3000 session does NOT automatically authenticate :3002 (Developer Dashboard)
    await page.goto('http://localhost:3002/apps', { waitUntil: 'networkidle' });
    await page.waitForURL(/localhost:3001\/login/, { timeout: 15000 });
    await page.locator('input[placeholder*="Email" i], input[type="email"]').first().fill(adminEmail);
    await page.locator('input[type="password"]').first().fill(adminPassword);
    await page.locator('button[type="submit"]').click();
    await page.waitForURL((u) => u.origin === 'http://localhost:3002', { timeout: 15000 });

    // Verify Developer Dashboard Apps Grid (:3002/apps)
    await page.getByRole('heading', { name: 'Applications' }).waitFor({ timeout: 10000 });
    await page.getByText('Neon').first().waitFor({ timeout: 10000 });

    // Check Landing Page becomes Auth-Aware (no Admin Console leak to regular user session)
    await page.goto('http://localhost:3001', { waitUntil: 'networkidle' });
    await page.getByRole('link', { name: /Dashboard/i }).waitFor({ timeout: 10000 });

    // 3. Onboarding Workflow (/apps/new - Screenshots 2, 3, 4) & Overview (Screenshot 5)
    console.log('3. Testing Dedicated /apps/new Onboarding + Live Preview...');
    const e2eAppName = `Playwright B2B ${Date.now().toString().slice(-4)}`;
    await page.goto('http://localhost:3002/apps/new', { waitUntil: 'networkidle' });
    const nameInput = page.locator('input[placeholder="My Application"]');
    await nameInput.fill(e2eAppName);
    await page.getByText(`Sign in to ${e2eAppName}`).waitFor({ timeout: 5000 });

    await page.getByRole('button', { name: /B2B/i }).click();
    await page.getByRole('button', { name: 'Next' }).click();

    // Step 2: Customize options + live preview
    await page.getByText('Customize options').waitFor({ timeout: 5000 });
    await page.getByRole('switch', { name: 'Username' }).click();
    await page.getByText('Email address or username').waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Next' }).click();

    // Step 3: B2B Organization setup
    await page.getByText('Organizations are enabled').waitFor({ timeout: 5000 });
    await page.getByText('Setup your organization').waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Create application' }).click();

    await page.waitForURL(/\/apps\/[^/]+\/overview/, { timeout: 20000 });
    await page.getByText('Add authentication to your app').waitFor({ timeout: 10000 });

    // Test framework switcher & Copy key button + Ctrl+K Navigation Search
    await page.getByRole('button', { name: /Express\.js/i }).click();
    await page.getByText('express').first().waitFor({ timeout: 5000 });
    await page.keyboard.press('Control+k');
    await page.locator('input[placeholder="Jump to a section..."]').fill('credentials');
    await page.keyboard.press('Enter');
    await page.waitForURL(/\/credentials/, { timeout: 10000 });
    await page.getByRole('heading', { name: 'API credentials' }).waitFor({ timeout: 5000 });

    // Clean up created test application via Settings -> Delete
    await page.getByRole('link', { name: 'Settings' }).click();
    await page.waitForURL(/\/settings/, { timeout: 10000 });
    await page.getByRole('button', { name: 'Delete application' }).click();
    await page.getByRole('button', { name: 'Delete permanently' }).click();
    await page.waitForURL(/\/apps$/, { timeout: 15000 });

    // 4. Connected Applications Honest State (:3002/connected)
    await page.goto('http://localhost:3002/connected', { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: 'Connected applications', exact: true }).waitFor({ timeout: 10000 });

    // 5. Genuine B2B Multi-Portal SSO + HRM Denied + Isolated Logout (Employee X)
    console.log('4. Testing Neon Employee X SSO (:5173 -> :5175 Allowed -> :5174 Denied -> Isolated Logout)...');
    const empContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const empPage = await empContext.newPage();
    empPage.on('pageerror', (err) => pageErrors.push(String(err)));

    await empPage.goto('http://localhost:5173', { waitUntil: 'networkidle' });
    await empPage.getByRole('link', { name: 'Sign in with IdentityHub' }).click();
    await empPage.waitForURL(/localhost:3001\/sso\/login/, { timeout: 15000 });
    await empPage.getByText('Sign in to Neon').waitFor({ timeout: 10000 });

    await empPage.locator('input[placeholder*="Email" i], input[type="email"]').first().fill('finance@neon.example.com');
    await empPage.locator('input[type="password"]').first().fill('NeonUser123!');
    await empPage.locator('button[type="submit"]').click();

    // Lands logged into Neon Employee Portal (:5173)
    await empPage.waitForURL(/localhost:5173/, { timeout: 15000 });
    await empPage.getByText('Employee X').first().waitFor({ timeout: 10000 });

    // Visiting Neon Finance (:5175) auto-logs in silently without credentials prompt!
    await empPage.goto('http://localhost:5175', { waitUntil: 'networkidle' });
    await empPage.waitForURL(/localhost:5175/, { timeout: 15000 });
    await empPage.getByText('Employee X').first().waitFor({ timeout: 10000 });

    // Visiting Neon HRM (:5174) MUST show Access Denied UI cleanly!
    await empPage.goto('http://localhost:5174', { waitUntil: 'networkidle' });
    await empPage.getByText(/don't have permission to access Neon HRM/i).waitFor({ timeout: 15000 });

    // Visiting Restricted Superadmin Console (:3000) as ordinary USER stays on isolated :3000/login (NEVER :3001)
    await empPage.goto('http://localhost:3000', { waitUntil: 'networkidle' });
    await empPage.waitForURL((u) => u.origin === 'http://localhost:3000' && u.pathname === '/login', {
      timeout: 15000,
    });
    await empPage.getByText('Superadmin Console').waitFor({ timeout: 10000 });

    // Isolated logout on Finance (:5175) preserves Employee Portal (:5173) session!
    await empPage.goto('http://localhost:5175', { waitUntil: 'networkidle' });
    await empPage.getByRole('button', { name: /Sign out \(Neon Finance\)/i }).click();
    await empPage.waitForURL(/localhost:5175\/\?logged_out=1/, { timeout: 10000 });

    await empPage.goto('http://localhost:5173', { waitUntil: 'networkidle' });
    await empPage.getByText('Employee X').first().waitFor({ timeout: 10000 });

    await empContext.close();
    await context.close();

    if (pageErrors.length > 0) {
      throw new Error(`Uncaught browser pageerrors: ${pageErrors.join(' | ')}`);
    }
    if (consoleErrors.length > 0) {
      console.warn('Browser console errors observed:', consoleErrors);
    }

    console.log('✅ PLAYWRIGHT E2E VERIFICATION PASSED ALL FLOWS!');
  } finally {
    await browser.close();
  }
}

runE2E().catch((err) => {
  console.error('❌ PLAYWRIGHT E2E FAILED:', err);
  process.exit(1);
});
