import { defineConfig, devices } from '@playwright/test';

/**
 * Browser end-to-end tests. Start PostgreSQL, the API (4000), website (3000) and dashboard (3001)
 * with the demo seed loaded, then:  pnpm test:e2e
 * Set CHROME_PATH to use an installed Chrome instead of Playwright's bundled browser.
 */
const launchOptions = process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] } : {};

export default defineConfig({
  testDir: './specs',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  outputDir: 'test-results',
  use: {
    baseURL: process.env.DASHBOARD_URL ?? 'http://localhost:3001',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    timezoneId: 'Asia/Karachi',
    locale: 'en-PK',
    launchOptions,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], launchOptions } },
    { name: 'mobile', use: { ...devices['Pixel 7'], launchOptions }, testMatch: /responsive\.spec\.ts/ },
  ],
});
