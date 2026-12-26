import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { buildReport } from '../src/reporting/ReportModel.js';
import { redactReport } from '../src/reporting/redact.js';
import { writeHtmlReport } from '../src/reporting/htmlReporter.js';
import { htmlToPdf } from '../src/reporting/pdfReporter.js';
import type { Finding } from '../src/model/Finding.js';

/**
 * Offline browser tests: render a masked report from synthetic findings in real
 * Chromium, then convert it to PDF. No Azure or portal session required.
 */
test.use({ storageState: { cookies: [], origins: [] } });

const SUB = '11111111-2222-3333-4444-555555555555';
const resourceId = `/subscriptions/${SUB}/resourceGroups/rg/providers/microsoft.storage/storageAccounts/synthacct`;

const findings: Finding[] = [
  {
    resourceId,
    resourceName: 'synthacct',
    resourceType: 'microsoft.storage/storageAccounts',
    subscriptionId: SUB,
    ruleId: 'STG-TLS-001',
    ruleDescription: 'Minimum TLS version must be 1.2',
    field: 'minTlsVersion',
    expected: 'TLS1_2',
    actual: 'TLS1_0',
    status: 'fail',
  },
  {
    resourceId,
    resourceName: 'synthacct',
    resourceType: 'microsoft.storage/storageAccounts',
    subscriptionId: SUB,
    ruleId: 'SUB-ID-001',
    ruleDescription: 'Resource is in the expected subscription',
    field: 'subscriptionId',
    expected: SUB,
    actual: SUB,
    status: 'pass',
    sensitive: true,
  },
];

test('renders a masked HTML report in Chromium and converts it to PDF', async ({ page }, testInfo) => {
  const htmlPath = testInfo.outputPath('compliance.html');
  const pdfPath = testInfo.outputPath('compliance.pdf');
  await writeHtmlReport(redactReport(buildReport(findings, [SUB])), htmlPath);

  await page.goto(pathToFileURL(htmlPath).href);

  await expect(page.getByRole('heading', { name: 'TrustLens Compliance Evidence Report' })).toBeVisible();
  await expect(page.locator('.card.fail .n')).toHaveText('1');
  await expect(page.locator('.card.pass .n')).toHaveText('1');
  const failRow = page.locator('tr.fail');
  await expect(failRow).toContainText('STG-TLS-001');
  await expect(failRow).toContainText('TLS1_0');
  await expect(failRow.locator('.badge')).toHaveText('FAIL');
  await expect(page.getByText('are masked per policy')).toBeVisible();
  expect(await page.content()).not.toContain(SUB);
  await testInfo.attach('report', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });

  await htmlToPdf(htmlPath, pdfPath);
  const pdf = await fs.readFile(pdfPath);
  expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
});
