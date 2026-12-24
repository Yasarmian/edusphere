import { expect, test } from '@playwright/test';
import { firstLogin, signIn, watchErrors } from './helpers';

test.describe('Administration', () => {
  test('super admin dashboard shows live KPIs and charts', async ({ page }) => {
    const check = watchErrors(page);
    await signIn(page, 'superadmin');
    await expect(page.getByText(/students/i).first()).toBeVisible();
    await expect(page.locator('.recharts-surface').first()).toBeVisible();
    check();
  });

  test('student list searches, opens a profile and exports', async ({ page }) => {
    const check = watchErrors(page);
    await signIn(page, 'superadmin');
    await page.goto('/students');
    const firstRow = page.locator('tbody tr').first();
    await expect(firstRow).toBeVisible();
    const regNo = (await firstRow.locator('td').nth(1).textContent())?.trim() ?? '';
    await page.getByPlaceholder(/search/i).first().fill(regNo.slice(0, 12));
    await expect(page.locator('tbody tr').first()).toContainText(regNo.slice(0, 12));
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: /export/i }).click();
    await page.getByRole('menuitem', { name: /csv/i }).click();
    expect((await download).suggestedFilename()).toMatch(/\.csv$/);
    await page.locator('tbody tr').first().press('Enter');   // rows open with the keyboard as well as the mouse
    await expect(page).toHaveURL(/\/students\/[0-9a-f-]{36}/);
    check();
  });

  test('accountant sees finance but not user administration', async ({ page }) => {
    await signIn(page, 'accountant');
    await page.goto('/finance');
    await expect(page.locator('main')).not.toContainText("don't have access");
    await page.goto('/admin/users');
    await expect(page.locator('main')).toContainText(/don't have access/i);
  });

  test('website manager edits a page in the page builder and sees the revision', async ({ page }) => {
    const check = watchErrors(page);
    await signIn(page, 'webmanager');
    await page.goto('/website/pages');
    await page.getByRole('link', { name: /about/i }).first().click();
    await expect(page.getByRole('button', { name: /save/i })).toBeDisabled();
    const seo = page.getByLabel('SEO description');
    const value = `About our institution – updated ${Date.now()}`;
    await seo.fill(value);
    await page.getByRole('button', { name: /^save$/i }).click();
    await expect(page.getByText(/saved/i).first()).toBeVisible();
    await page.getByRole('button', { name: /history/i }).click();
    await expect(page.getByText(/version \d+/i).first()).toBeVisible();
    check();
  });
});

test.describe('Portals', () => {
  test('parent sees only linked children, fees and results', async ({ page }) => {
    const check = watchErrors(page);
    await signIn(page, firstLogin('PARENT'));
    await page.goto('/portal');
    await expect(page.getByText(/attendance/i).first()).toBeVisible();
    await page.goto('/portal/fees');
    await expect(page.getByRole('heading', { name: 'Challans' })).toBeVisible();
    await page.goto('/portal/results');
    await expect(page.locator('main')).not.toContainText('Something went wrong');
    // even the staff list only ever returns this parent's own children (scope enforced by the API)
    const kids = (await (await page.request.get('/api/v1/portal/children')).json()).data as Array<{ registrationNo: string }>;
    await page.goto('/students');
    await expect(page.locator('tbody tr')).toHaveCount(kids.length);
    for (const k of kids) await expect(page.locator('tbody')).toContainText(k.registrationNo);
    expect((await page.request.get('/api/v1/finance/journals')).status()).toBe(403);
    check();
  });

  test('student applies for leave from the portal', async ({ page }) => {
    await signIn(page, firstLogin('STUDENT'));
    await page.goto('/portal/requests');
    await page.getByRole('button', { name: /apply for leave/i }).click();
    const d = new Date(Date.now() + 40 * 86_400_000 + Math.floor(Math.random() * 200) * 86_400_000).toISOString().slice(0, 10);
    await page.getByRole('textbox', { name: 'From', exact: true }).fill(d);
    await page.getByRole('textbox', { name: 'To', exact: true }).fill(d);
    await page.getByRole('textbox', { name: 'Reason' }).fill('Family wedding out of the city');
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(page.getByRole('cell', { name: 'Family wedding out of the city' }).first()).toBeVisible();
  });
});
