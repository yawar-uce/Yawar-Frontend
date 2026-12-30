import { ANALYTICS_NOW } from '@yawar/shared/testing/analytics';
import type { AnalyticsData } from '@yawar/shared/testing/analyticsBackend';
import { expect, type Page } from '@playwright/test';
import { analyticsBackend } from '../../web/e2e-mock/analyticsBackend';
import { test } from '../../web/e2e-mock/fixtures';
import { mockBackend } from '../../web/e2e-mock/mockBackend';

// The indicators (ms-analytics) in the phone profile of the Android bundle, against the simulated service written from the
// contract. The same flows run in the browser (web/e2e-mock) and in the desktop window (desktop/e2e-mock).
const ORIGIN = 'http://localhost:4174';

/** Signs in (this build has no silent check) with the roles and lands on the panel. */
async function signIn(page: Page, roles: string[], data: AnalyticsData = {}) {
  await page.clock.setFixedTime(ANALYTICS_NOW);
  await mockBackend(page, roles, ORIGIN);
  const api = await analyticsBackend(page, { origin: ORIGIN, ...data });
  await page.goto('/staff');
  await page.getByRole('main').getByRole('button', { name: 'Iniciar sesión' }).tap();
  return api;
}
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const tile = (page: Page, name: string) => page.getByRole('main').locator('dt', { hasText: name }).locator('xpath=following-sibling::dd');

test('logistics reads the indicators on the phone: the charts fit and their values open as a table', async ({ page }) => {
  const api = await signIn(page, ['logistics']);
  await page.getByRole('link', { name: 'Indicadores' }).tap();

  await expect(tile(page, 'Donaciones registradas')).toHaveText('37');
  await expect(page.getByRole('table', { name: 'Unidades en riesgo de caducar' })).toBeVisible();
  expect(await fits(page)).toBe(true);

  const figure = page.getByRole('figure', { name: 'Donaciones por semana' });
  await figure.locator('.chart__hit').tap();
  await expect(figure.getByText(/^Semana del .+: \d+ donaciones$/)).toBeVisible();
  await figure.getByText('Ver los valores en una tabla').tap();
  await expect(figure.getByRole('table', { name: 'Donaciones por semana' }).getByRole('row')).toHaveCount(7);
  expect(await fits(page)).toBe(true);
  expect(api.log().sort()).toEqual(['GET /dashboard', 'GET /expiry-risk']);
});

test('recruitment sees «Sin datos» on the phone while the service has heard nothing', async ({ page }) => {
  const api = await signIn(page, ['recruitment'], { empty: true });
  await page.getByRole('link', { name: 'Indicadores' }).tap();

  await expect(page.getByText('Todavía no hay datos')).toBeVisible();
  await expect(page.getByRole('main').locator('dd', { hasText: /^Sin datos$/ })).toHaveCount(14);
  expect(await fits(page)).toBe(true);
  expect(api.log()).toEqual(['GET /dashboard']);
});
