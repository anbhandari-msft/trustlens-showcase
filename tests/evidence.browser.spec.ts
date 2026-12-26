import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import { redactFrames } from '../src/evidence/redactDom.js';
import { highlightAndCapture } from '../src/evidence/annotate.js';

/**
 * Offline browser tests: real Chromium against a synthetic, portal-like page.
 * No Azure, no portal session — an empty storage state overrides the config's
 * `.auth/state.json` default.
 */
test.use({ storageState: { cookies: [], origins: [] } });

const SUB = '11111111-2222-3333-4444-555555555555';
const TENANT = '22222222-3333-4444-5555-666666666666';
const EMAIL = 'synthuser1985@example.com';

test.describe('redactFrames — in-page masking before screenshots', () => {
  test('masks GUIDs and emails in text, input values, and child iframes', async ({ page }) => {
    await page.setContent(`
      <main>
        <p id="sub">Subscription ${SUB}</p>
        <input id="owner" value="${EMAIL}" />
        <iframe srcdoc="<p id='inner'>Tenant ${TENANT}</p>"></iframe>
      </main>`);

    await redactFrames(page);

    await expect(page.locator('#sub')).toHaveText('Subscription 11111111-****-****-****-********5555');
    await expect(page.locator('#owner')).toHaveValue('synth********@e******.com');
    await expect(page.frameLocator('iframe').locator('#inner')).toHaveText(
      'Tenant 22222222-****-****-****-********6666',
    );
    const text = await page.locator('body').innerText();
    expect(text).not.toContain(SUB);
  });
});

test.describe('highlightAndCapture — annotated evidence screenshot', () => {
  test('writes a PNG and removes the overlay afterwards', async ({ page }, testInfo) => {
    await page.setContent(`
      <section>
        <h2>Configuration</h2>
        <label>Minimum TLS version</label> <span id="tls">Version 1.0</span>
      </section>`);
    const out = testInfo.outputPath('storage-tls.png');

    await highlightAndCapture(page, page.locator('#tls'), 'Expected TLS1_2, actual TLS1_0', out);

    const png = await fs.readFile(out);
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    await expect(page.locator('.compliance-annotation')).toHaveCount(0);
    await testInfo.attach('annotated-evidence', { path: out, contentType: 'image/png' });
  });
});
