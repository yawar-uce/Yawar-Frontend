import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { COLD_NOW } from '@yawar/shared/testing/coldChain';
import { _electron, expect, type ElectronApplication, type Page } from '@playwright/test';
import { test } from '../../web/e2e-mock/fixtures';
import { coldChainBackend } from '../../web/e2e-mock/coldChainBackend';
import { mockBackend } from '../../web/e2e-mock/mockBackend';

// The cold chain (HU-14, YAW-249) in the Electron window, against the simulated ms-cold-chain written from the published
// contract (web/e2e-mock/coldChainBackend.ts). The same flows run in the browser (web/e2e-mock/coldChain.mock.spec.ts) and in the
// phone profile (mobile/e2e-mock/coldChain.mock.spec.ts).
const APP = 'http://localhost:5180';
const RED = 'Glóbulos rojos 1, banco de sangre';
const NBSP = '\u00a0';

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
async function open(roles = ['logistics']) {
  await page.clock.setFixedTime(COLD_NOW);
  await mockBackend(app.context(), roles, APP);
  const api = await coldChainBackend(app.context(), { origin: APP });
  await page.goto(`${APP}/staff/cold-chain`);
  return api;
}

test('the panel with an open excursion: the open one first, then the unit with its chart and its table', async () => {
  const api = await open();
  await expect(page.getByRole('heading', { level: 1, name: 'Cadena de frío' })).toBeFocused();
  await expect(page.locator('.cold-status')).toHaveText('4 unidades: 1 en rango, 2 en excursión, 1 sin datos.');
  const card = page.getByRole('region', { name: 'Excursiones abiertas' }).getByRole('article', { name: RED });
  await expect(card).toContainText('En excursión desde hoy 09:02');

  await card.getByRole('link', { name: `Ver detalle de ${RED}` }).click();

  await expect(page.getByRole('heading', { level: 2, name: `Detalle de ${RED}` })).toBeFocused();
  const figure = page.getByRole('figure', { name: `Temperatura de ${RED}, las últimas 6 horas` });
  await expect(figure).toBeVisible();
  await expect(figure).toContainText(`Rango permitido 2–6${NBSP}°C`);
  await figure.getByRole('group').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.cold-status')).toHaveText(`09:55, promedio 7,7${NBSP}°C, mínimo 7,6${NBSP}°C, máximo 7,8${NBSP}°C, por encima del rango`);
  const first = page.getByRole('table', { name: /^Lecturas de temperatura de / }).getByRole('row').nth(1);
  await expect(first).toContainText('09:55');
  await expect(first).toContainText('Sobre el rango');
  expect(api.violations()).toEqual([]);
});

test('the administrator cannot open the cold chain: the not-authorised page, and no request is sent', async () => {
  const api = await open(['administrator']);

  await expect(page.getByRole('heading', { level: 1, name: 'Acceso no autorizado' })).toBeVisible();
  expect(api.calls).toHaveLength(0);
});
