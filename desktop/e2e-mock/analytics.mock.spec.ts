import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ANALYTICS_NOW } from '@yawar/shared/testing/analytics';
import { _electron, expect, type ElectronApplication, type Page } from '@playwright/test';
import { analyticsBackend } from '../../web/e2e-mock/analyticsBackend';
import { test } from '../../web/e2e-mock/fixtures';
import { mockBackend } from '../../web/e2e-mock/mockBackend';

// The indicators (ms-analytics) in the Electron window, against the simulated service written from the contract. The same flows
// run in the browser (web/e2e-mock/analytics.mock.spec.ts) and in the phone profile (mobile/e2e-mock).
const APP = 'http://localhost:5180';

let userData: string;
let app: ElectronApplication;
let page: Page;

test.beforeEach(async () => {
  userData = await mkdtemp(path.join(tmpdir(), 'yawar-e2e-mock-'));
  const args = [`--user-data-dir=${userData}`];
  // The sandbox helper of the npm download is not set up on Linux runners.
  if (process.platform === 'linux') args.push('--no-sandbox');
  app = await _electron.launch({ args: [...args, '.'] });
  page = await app.firstWindow();
});

test.afterEach(async () => {
  await app.close();
  await rm(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

/** The services are routed once the window exists, so the first load is repeated with them in place. */
async function open(to: string, roles: string[]) {
  await page.clock.setFixedTime(ANALYTICS_NOW);
  await mockBackend(app.context(), roles, APP);
  const api = await analyticsBackend(app.context(), { origin: APP });
  await page.goto(`${APP}${to}`);
  return api;
}
const tile = (name: string) => page.getByRole('main').locator('dt', { hasText: name }).locator('xpath=following-sibling::dd');

test('logistics reads the indicators in the window and walks a chart with the keyboard', async () => {
  const api = await open('/staff/analytics', ['logistics']);

  await expect(page.getByRole('heading', { level: 1, name: 'Tablero de indicadores' })).toBeVisible();
  await expect(tile('Donaciones registradas')).toHaveText('37');
  await expect(page.getByRole('table', { name: 'Unidades en riesgo de caducar' })).toBeVisible();
  await page.getByRole('group', { name: /^Donaciones por semana\./ }).focus();
  await page.keyboard.press('End');
  await expect(page.getByText('Semana del 11 de enero de 2027: 9 donaciones')).toBeVisible();
  expect(api.log().sort()).toEqual(['GET /dashboard', 'GET /expiry-risk']);
});

test('recruitment keeps the period in the address of the window, and never asks for the units at risk', async () => {
  const api = await open('/staff/analytics', ['recruitment']);
  await expect(tile('Donaciones registradas')).toHaveText('37');

  await page.getByLabel('Desde').fill('2026-12-28');
  await page.getByLabel('Hasta').fill('2027-01-06');
  await page.getByRole('button', { name: 'Aplicar' }).click();

  await expect(page).toHaveURL(`${APP}/staff/analytics?desde=2026-12-28&hasta=2027-01-06`);
  await expect(tile('Donaciones registradas')).toHaveText('16');
  expect(api.log()).toEqual(['GET /dashboard', 'GET /dashboard?from=2026-12-28&to=2027-01-06']);
});

test('the administrator trains the fictitious data in the window and sees the outcome', async () => {
  await page.clock.setFixedTime(ANALYTICS_NOW);
  await mockBackend(app.context(), ['administrator'], APP);
  const api = await analyticsBackend(app.context(), { origin: APP, runReads: 0, outcome: 'KEPT_CURRENT' });
  await page.goto(`${APP}/staff/analytics/forecast?datos=ficticios`);

  await expect(page.getByText('Estas cifras son de demostración: no describen la red real.')).toBeVisible();
  await page.getByRole('button', { name: 'Entrenar el modelo' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Entrenar', exact: true }).click();

  await expect(page.getByText('La versión 5 no reemplazó a la vigente.')).toBeVisible();
  await expect(page.getByRole('status').getByText(/^Versión vigente: 3, /)).toBeVisible();
  expect(api.writes().map(({ path: called, body }) => `${called} ${JSON.stringify(body)}`)).toEqual(['/api/v1/analytics/models/train {"dataset":"DEMO"}']);
});

test('the auditor prepares a report in the window: a period that cannot be asked is refused before anything is sent', async () => {
  await page.clock.setFixedTime(ANALYTICS_NOW);
  await mockBackend(app.context(), ['auditor'], APP);
  const api = await analyticsBackend(app.context(), { origin: APP });
  await page.goto(`${APP}/staff/analytics`);
  await page.getByRole('link', { name: 'Descargar un reporte' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Reportes de indicadores' })).toBeFocused();
  await expect(page.getByLabel('Desde')).toHaveValue('2026-12-13');
  await page.getByLabel('Hasta').fill('2026-12-01');
  await page.getByRole('button', { name: 'Descargar el reporte' }).click();
  await expect(page.getByText('La fecha inicial no puede ser posterior a la final.')).toBeVisible();

  await page.getByRole('radio', { name: 'Datos ficticios' }).click();
  await expect(page.getByText('El reporte saldrá con cifras de demostración: no describen la red real.')).toBeVisible();
  expect(api.log().filter((call) => call.includes('/reports'))).toEqual([]);
});
