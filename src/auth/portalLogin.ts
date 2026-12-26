import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { env } from '../config/env.js';

/**
 * One-time interactive capture of the Azure Portal session (SSO + MFA) into a
 * reusable storageState file. Subsequent headless runs reuse this state so the
 * pipeline never has to script credentials.
 *
 * Usage:  npm run auth:capture
 *
 * See docs/03-authentication.md and https://playwright.dev/docs/auth
 */
export async function capturePortalSession(): Promise<void> {
  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext();
  const page = await context.newPage();

  console.log('Opening portal.azure.com — complete login + MFA in the browser window...');
  await page.goto('https://portal.azure.com');

  // Wait until the portal shell is fully loaded (global search box present).
  await page.waitForURL(/portal\.azure\.com/, { timeout: env.portalLoginTimeoutMs });
  await page
    .getByRole('button', { name: /Search resources, services, and docs/i })
    .or(page.getByPlaceholder(/Search resources, services, and docs/i))
    .first()
    .waitFor({ state: 'visible', timeout: 120_000 });

  const dir = path.dirname(env.portalStorageState);
  fs.mkdirSync(dir, { recursive: true });
  await context.storageState({ path: env.portalStorageState });

  console.log(`Session captured -> ${env.portalStorageState}`);
  await browser.close();
}

// Allow running directly: `tsx src/auth/portalLogin.ts`
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  capturePortalSession().catch((err) => {
    console.error('Failed to capture portal session:', err);
    process.exit(1);
  });
}
