import { expect, test } from '@playwright/test';
import { API, WEBSITE, watchErrors } from './helpers';

test.describe('Public website', () => {
  test('home page renders database content and switches to Urdu (RTL)', async ({ page, context }) => {
    const check = watchErrors(page);
    const site = await (await page.request.get(`${API}/api/v1/public/site`)).json();
    await page.goto(WEBSITE);
    await expect(page.locator('header')).toContainText(site.data.settings.siteName);
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await context.addCookies([{ name: 'lang', value: 'ur', url: WEBSITE }]);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ur');
    check();
  });

  test('main pages load without errors', async ({ page }) => {
    const check = watchErrors(page);
    for (const path of ['/about', '/news', '/events', '/gallery', '/faculty', '/programs', '/admissions', '/fee-structure', '/results', '/contact', '/faqs', '/downloads', '/careers']) {
      const res = await page.goto(`${WEBSITE}${path}`);
      expect(res?.status(), path).toBeLessThan(400);
      await expect(page.locator('main'), path).not.toContainText('Something went wrong');
    }
    check();
  });

  test('online admission: apply, receive an application number, then track it', async ({ page }) => {
    const check = watchErrors(page);
    const cycles = (await (await page.request.get(`${API}/api/v1/admissions/public/cycles`)).json()).data as Array<{ id: string; title: string; eligibility: { minAgeYears?: number; maxAgeYears?: number } | null }>;
    const cycle = cycles.find((c) => c.eligibility?.minAgeYears != null) ?? cycles[0];
    test.skip(!cycle, 'No open admission cycle in this database');
    const age = (cycle.eligibility?.minAgeYears ?? 5) + 0.5;
    const dob = new Date(Date.now() - age * 365.25 * 86_400_000).toISOString().slice(0, 10);
    const suffix = Date.now().toString().slice(-7);
    await page.goto(`${WEBSITE}/admissions/apply`);
    await page.getByLabel('Apply for').selectOption(cycle.id);
    await page.getByLabel('First name').fill('Ayaan');
    await page.getByLabel('Last name').fill(`Test${suffix}`);
    await page.getByLabel("Father's name").fill('Imran Ahmed');
    await page.getByLabel('Gender').selectOption('MALE');
    await page.getByLabel('Date of birth').fill(dob);
    await page.getByLabel('Mobile number').fill(`0300${suffix}`);
    await page.getByLabel('Guardian name').fill('Imran Ahmed');
    await page.getByLabel('Guardian mobile').fill(`0300${suffix}`);
    await page.getByRole('button', { name: 'Submit application' }).click();
    const appNo = page.locator('.font-mono').first();
    await expect(appNo).toHaveText(/\w+-\d{4}-\d+/);
    const no = (await appNo.textContent())!.trim();
    const pin = (await page.locator('.font-mono').nth(1).textContent())!.trim();
    expect(pin).toMatch(/^\d{6}$/);
    await page.goto(`${WEBSITE}/admissions/status`);
    await page.getByLabel('Application number').fill(no);
    await page.getByLabel('6-digit PIN').fill(pin);
    await page.getByRole('button', { name: /check/i }).click();
    await expect(page.getByText(`Ayaan Test${suffix}`)).toBeVisible();
    await expect(page.getByText('Submitted')).toBeVisible();
    check();
  });

  test('contact form validates and submits', async ({ page }) => {
    await page.goto(`${WEBSITE}/contact`);
    await page.getByLabel(/name/i).first().fill('Sana Khan');
    await page.getByLabel(/email/i).first().fill('sana@example.com');
    await page.getByLabel(/subject/i).fill('Visit request');
    await page.getByLabel(/message/i).fill('We would like to visit the campus next week.');
    await page.getByRole('button', { name: /send|submit/i }).click();
    await expect(page.locator('main')).toContainText(/thank|received|sent/i);
  });
});
