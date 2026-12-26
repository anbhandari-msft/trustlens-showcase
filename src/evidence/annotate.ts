import { Page, Locator } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Draws a colored outline + label around a value using a DOM overlay, then
 * screenshots. DOM-overlay is preferred over pixel-coordinate math because it
 * is resilient to layout/zoom changes. The color conveys status at a glance —
 * red for a failing check, green for a passing one. See docs/07-evidence-annotation.md.
 */
export async function highlightAndCapture(
  page: Page,
  locator: Locator,
  message: string,
  outputPath: string,
  color = '#e81123',
): Promise<void> {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });

  await locator.scrollIntoViewIfNeeded({ timeout: 5_000 });

  await locator.evaluate(
    (el, { msg, color }) => {
      const rect = el.getBoundingClientRect();

      const box = document.createElement('div');
      box.className = 'compliance-annotation';
      box.style.cssText = `
      position: fixed; z-index: 2147483647; pointer-events: none;
      left: ${rect.left - 4}px; top: ${rect.top - 4}px;
      width: ${rect.width + 8}px; height: ${rect.height + 8}px;
      border: 3px solid ${color}; border-radius: 4px;
      box-shadow: 0 0 0 3px ${color}40;`;

      const label = document.createElement('div');
      label.className = 'compliance-annotation';
      label.textContent = msg;
      label.style.cssText = `
      position: fixed; z-index: 2147483647; pointer-events: none;
      left: ${rect.left - 4}px; top: ${Math.max(0, rect.top - 28)}px;
      background: ${color}; color: #fff; font: 12px/16px 'Segoe UI', sans-serif;
      padding: 2px 6px; border-radius: 3px; white-space: nowrap;`;

      document.body.append(box, label);
    },
    { msg: message, color },
  );

  await page.screenshot({ path: outputPath });

  await page.evaluate(() =>
    document.querySelectorAll('.compliance-annotation').forEach((n) => n.remove()),
  );
}
