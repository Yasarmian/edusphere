import { expect, test } from '@playwright/test';
import { signIn, WEBSITE } from './helpers';

/** Runs in the "mobile" project (Pixel 7 viewport). */
test('website and dashboard have no horizontal overflow on a phone', async ({ page }) => {
  for (const url of [WEBSITE, `${WEBSITE}/admissions`, `${WEBSITE}/contact`]) {
    await page.goto(url);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, url).toBeLessThanOrEqual(1);
  }
  await signIn(page, 'superadmin');
  for (const path of ['/', '/students', '/finance']) {
    await page.goto(path);
    await expect(page.locator('main')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, path).toBeLessThanOrEqual(1);
  }
});
