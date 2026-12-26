import { COLD_NOW } from '@yawar/shared/testing/coldChain';
import { expect, type Page } from '@playwright/test';
import { test } from '../../web/e2e-mock/fixtures';
import { coldChainBackend } from '../../web/e2e-mock/coldChainBackend';
import { mockBackend } from '../../web/e2e-mock/mockBackend';

// The cold chain (HU-14, YAW-249) in the phone profile of the Android bundle, against the simulated ms-cold-chain written from
// the published contract (web/e2e-mock/coldChainBackend.ts). The same flows run in the browser (web/e2e-mock/
// coldChain.mock.spec.ts) and in the desktop window (desktop/e2e-mock/coldChain.mock.spec.ts).
const ORIGIN = 'http://localhost:4174';
const RED = 'Glóbulos rojos 1, banco de sangre';
const NBSP = '\u00a0';

/** Signs in (this build has no silent check) as logistics and opens the screen from the dashboard card. */
async function openColdChain(page: Page, roles = ['logistics']) {
  await page.clock.setFixedTime(COLD_NOW);
  await mockBackend(page, roles, ORIGIN);
  const api = await coldChainBackend(page, { origin: ORIGIN });
  await page.goto('/staff');
  await page.getByRole('main').getByRole('button', { name: 'Iniciar sesión' }).click();
  return api;
}

const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('the panel with an open excursion: cards on the phone, the unit with its chart and its table, nothing overflows', async ({ page }) => {
  const api = await openColdChain(page);
  await page.getByRole('link', { name: 'Cadena de frío' }).tap();
  await expect(page.getByRole('heading', { level: 1, name: 'Cadena de frío' })).toBeVisible();
  await expect(page.locator('.cold-status')).toHaveText('4 unidades: 1 en rango, 2 en excursión, 1 sin datos.');
  // One DOM: cards on a phone, never the table.
  await expect(page.getByRole('table')).toHaveCount(0);
  const card = page.getByRole('region', { name: 'Excursiones abiertas' }).getByRole('article', { name: RED });
  await expect(card).toContainText('En excursión desde hoy 09:02');
  expect(await fits(page)).toBe(true);

  await card.getByRole('link', { name: `Ver detalle de ${RED}` }).tap();

  const figure = page.getByRole('figure', { name: `Temperatura de ${RED}, las últimas 6 horas` });
  await expect(figure).toBeVisible();
  await expect(figure).toContainText(`Rango permitido 2–6${NBSP}°C`);
  expect(await fits(page)).toBe(true);
  const first = page.getByRole('table', { name: /^Lecturas de temperatura de / }).getByRole('row').nth(1);
  // The newest 5-minute bucket: the one that started at 09:55.
  await expect(first).toContainText('09:55');
  await expect(first).toContainText('Sobre el rango');
  expect(api.violations()).toEqual([]);
});

test('a tapped reading stays on the chart after the finger is lifted, and goes with a tap elsewhere', async ({ page }) => {
  await openColdChain(page);
  await page.getByRole('link', { name: 'Cadena de frío' }).tap();
  await page.getByRole('region', { name: 'Excursiones abiertas' }).getByRole('link', { name: `Ver detalle de ${RED}` }).tap();

  const figure = page.getByRole('figure', { name: `Temperatura de ${RED}, las últimas 6 horas` });
  const tip = figure.locator('.chart__tip');
  await figure.locator('.chart__hit').tap();
  await expect(tip).toContainText(/\d,\d\u00a0°C/);
  // The browser sends the leave right after the tap: the tooltip must still be there once the page has settled.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await expect(tip).toBeVisible();

  await page.getByRole('heading', { level: 1 }).tap();
  await expect(tip).toHaveCount(0);
});

test('the donor cannot open the cold chain: after signing in, the not-authorised page, and no request is sent', async ({ page }) => {
  await page.clock.setFixedTime(COLD_NOW);
  await mockBackend(page, ['donor'], ORIGIN);
  const api = await coldChainBackend(page, { origin: ORIGIN });
  await page.goto('/staff/cold-chain');
  // This build has no silent check: the guard asks to sign in, and the sign-in brings the person back to this address.
  await page.getByRole('main').getByRole('button', { name: 'Iniciar sesión' }).tap();

  await expect(page.getByRole('heading', { level: 1, name: 'Acceso no autorizado' })).toBeVisible();
  expect(api.calls).toHaveLength(0);
});
