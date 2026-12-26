import { Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Captures a plain (un-annotated) screenshot of the current blade.
 * Used as a fallback when the specific value cannot be located.
 */
export async function captureBlade(page: Page, outputPath: string): Promise<void> {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  await page.screenshot({ path: outputPath, fullPage: true });
}
