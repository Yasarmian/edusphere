import { expect, type Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const WEBSITE = process.env.WEBSITE_URL ?? 'http://localhost:3000';
export const API = process.env.API_URL ?? 'http://localhost:4000';

/**
 * Credentials come from E2E_<NAME>_USER / E2E_<NAME>_PASSWORD, or from the git-ignored
 * DEV_CREDENTIALS.md written by the development seed. Nothing is hard-coded here.
 */
export function cred(login: string): { user: string; password: string } {
  const key = login.toUpperCase().replace(/[^A-Z0-9]/g, '_');
  if (process.env[`E2E_${key}_PASSWORD`]) return { user: process.env[`E2E_${key}_USER`] ?? login, password: process.env[`E2E_${key}_PASSWORD`]! };
  const file = join(__dirname, '..', '..', '..', 'DEV_CREDENTIALS.md');
  if (!existsSync(file)) throw new Error('DEV_CREDENTIALS.md not found: run the development seed or set E2E_* variables');
  const row = readFileSync(file, 'utf8').split('\n').find((l) => l.includes(`| \`${login}\` |`));
  const pw = row?.split('|')[3]?.trim().replace(/`/g, '');
  if (!pw) throw new Error(`No development credential for ${login}`);
  return { user: login, password: pw };
}

/** First guardian and student logins listed by the seed (their usernames are generated). */
export function firstLogin(role: 'PARENT' | 'STUDENT'): string {
  const file = join(__dirname, '..', '..', '..', 'DEV_CREDENTIALS.md');
  const row = readFileSync(file, 'utf8').split('\n').find((l) => l.startsWith(`| ${role} |`));
  if (!row) throw new Error(`No ${role} in DEV_CREDENTIALS.md`);
  return row.split('|')[2].trim().replace(/`/g, '');
}

export async function signIn(page: Page, login: string) {
  const c = cred(login);
  await page.goto('/login');
  await page.getByLabel('Username, email or phone').fill(c.user);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(c.password);
  await page.getByRole('button', { name: /sign in/i }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

/** Fails the test on uncaught page errors (React crashes, failed hydration). */
export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return () => expect(errors, errors.join('\n')).toEqual([]);
}
