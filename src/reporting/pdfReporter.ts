import { chromium } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs/promises';

/**
 * Renders an existing HTML report to PDF using the same Chromium engine, so no
 * additional heavyweight dependency is required. This is the immutable, formal
 * audit deliverable. See docs/08-reporting.md and
 * https://playwright.dev/docs/api/class-page#page-pdf
 */
export async function htmlToPdf(htmlPath: string, pdfPath: string): Promise<void> {
  await fs.mkdir(path.dirname(pdfPath), { recursive: true });
  const absoluteHtml = path.resolve(htmlPath);

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`file://${absoluteHtml}`, { waitUntil: 'networkidle' });
    await page.pdf({
      path: pdfPath,
      format: 'A4',
      printBackground: true,
      margin: { top: '16mm', bottom: '16mm', left: '12mm', right: '12mm' },
    });
  } finally {
    await browser.close();
  }
}
