import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright configuration for the evidence-generation and E2E compliance runs.
 *
 * The `workers` setting is the primary concurrency lever for evidence capture.
 * Keep it conservative to respect Azure Portal rate limits (see docs/10-scalability.md).
 */
export default defineConfig({
  testDir: './tests',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 1,
  workers: process.env.CI ? 2 : 4,
  reporter: [
    ['list'],
    ['html', { outputFolder: 'output/reports/playwright', open: 'never' }],
  ],
  use: {
    baseURL: 'https://portal.azure.com',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    storageState: process.env.PORTAL_STORAGE_STATE ?? './.auth/state.json',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
