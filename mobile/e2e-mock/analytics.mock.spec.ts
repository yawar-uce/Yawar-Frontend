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

test('logistics reads a forecast on the phone, real first and fictitious under its notice', async ({ page }) => {
  const api = await signIn(page, ['logistics']);
  await page.getByRole('link', { name: 'Indicadores' }).tap();
  await page.getByRole('link', { name: 'Ver el pronóstico de demanda' }).tap();

  await expect(page.getByRole('status').getByText(/^Versión vigente: 2, /)).toBeVisible();
  await page.getByLabel('Tipo y componente').selectOption({ label: 'O+ · Glóbulos rojos' });
  await expect(page.getByRole('figure', { name: 'Demanda semanal de O+ · Glóbulos rojos' })).toBeVisible();
  expect(await fits(page)).toBe(true);

  await page.getByRole('radio', { name: 'Datos ficticios' }).tap();
  await expect(page.getByText('Estas cifras son de demostración: no describen la red real.')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Error del pronóstico' }).getByRole('columnheader')).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Entrenar el modelo' })).toHaveCount(0);
  expect(await fits(page)).toBe(true);
  expect(api.writes()).toEqual([]);
});

test('recruitment asks for a report on the phone: the form fits and one request leaves', async ({ page }) => {
  const api = await signIn(page, ['recruitment']);
  await page.getByRole('link', { name: 'Indicadores' }).tap();
  await page.getByRole('link', { name: 'Descargar un reporte' }).tap();

  await expect(page.getByRole('heading', { level: 1, name: 'Reportes de indicadores' })).toBeVisible();
  expect(await fits(page)).toBe(true);
  await page.getByRole('radio', { name: 'PDF (para imprimir)' }).tap();

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar el reporte' }).tap();
  expect((await downloading).suggestedFilename()).toBe('yawar-indicadores-2026-12-13-2027-01-11.pdf');
  await expect(page.getByText('Reporte descargado: yawar-indicadores-2026-12-13-2027-01-11.pdf')).toBeVisible();
  expect(await fits(page)).toBe(true);
  expect(api.log().filter((call) => call.includes('/reports'))).toEqual(['GET /reports?format=pdf&from=2026-12-13&to=2027-01-11']);
});
