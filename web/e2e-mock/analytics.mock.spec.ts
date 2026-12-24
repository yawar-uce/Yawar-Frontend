import { ANALYTICS_NOW } from '@yawar/shared/testing/analytics';
import type { AnalyticsData } from '@yawar/shared/testing/analyticsBackend';
import { expect, type Page } from '@playwright/test';
import { expectNoSeriousA11yViolations } from './a11y';
import { analyticsBackend } from './analyticsBackend';
import { test } from './fixtures';
import { mockBackend } from './mockBackend';
import { chooseTheme } from './themeToggle';

// The indicators (ms-analytics): recruitment, logistics, administration and audit read them; the units at risk of expiring are
// not for recruitment. The simulated service (analyticsBackend.ts) follows contracts/ms-analytics.openapi.yaml and every body it
// serves is checked against it (fixtures.ts).

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const LAST_30_DAYS = 'Del 13 de diciembre de 2026 al 11 de enero de 2027';

async function setup(page: Page, roles: string[], data: AnalyticsData = {}) {
  await page.clock.setFixedTime(ANALYTICS_NOW);
  await mockBackend(page, roles);
  return analyticsBackend(page, data);
}

const h1 = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const main = (page: Page) => page.getByRole('main');
const tile = (page: Page, name: string) => main(page).locator('dt', { hasText: name }).locator('xpath=following-sibling::dd');
const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const asked = (api: { log: () => string[] }, path: string) => api.log().filter((call) => call.startsWith(`GET ${path}`));

test('logistics: opens the indicators from the panel, reads them and walks a chart with the keyboard', async ({ page }) => {
  const api = await setup(page, ['logistics']);
  await page.goto('/staff');
  await page.getByRole('link', { name: 'Indicadores' }).click();

  await expect(h1(page, 'Tablero de indicadores')).toBeFocused();
  await expect(page.getByRole('status').getByText(LAST_30_DAYS)).toBeVisible();
  await expect(tile(page, 'Donaciones registradas')).toHaveText('37');
  await expect(tile(page, 'Tasa de caducidad')).toHaveText('7,5 %');
  await expect(page.getByText(/^Datos desde el \d/)).toBeVisible();
  await expect(page.getByText(/^Actualizado el \d/)).toBeVisible();
  await expect(page.getByRole('table', { name: 'Unidades en riesgo de caducar' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver las existencias en el inventario' })).toHaveAttribute('href', '/staff/inventory');
  await expect(main(page)).not.toContainText(UUID);
  await expectNoSeriousA11yViolations(page);

  // One line per week, drawn to the width of its container; the keyboard walks it and the line under it says the week.
  const figure = page.getByRole('figure', { name: 'Donaciones por semana' });
  await expect(figure.locator('.chart__line')).toHaveCount(1);
  expect((await figure.locator('.chart__svg').boundingBox())?.width).toBeGreaterThan(500);
  const chart = page.getByRole('group', { name: /^Donaciones por semana\. 6 semanas, 37 donaciones en total\./ });
  await chart.focus();
  await page.keyboard.press('ArrowRight');
  await expect(figure.getByText('Semana del 7 de diciembre de 2026: 4 donaciones')).toBeVisible();
  await page.keyboard.press('End');
  await expect(figure.getByText('Semana del 11 de enero de 2027: 9 donaciones')).toBeVisible();
  await expect(figure.locator('.chart__crosshair')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(figure.locator('.chart__crosshair')).toHaveCount(0);

  // The same values, in a table.
  await figure.getByText('Ver los valores en una tabla').click();
  await expect(figure.getByRole('table', { name: 'Donaciones por semana' }).getByRole('row')).toHaveCount(7);
  await expectNoSeriousA11yViolations(page);

  expect(api.log().sort()).toEqual(['GET /dashboard', 'GET /expiry-risk']);
});

test('recruitment: reads the indicators, and the units at risk are never asked for', async ({ page }) => {
  const api = await setup(page, ['recruitment']);
  await page.goto('/staff/analytics');

  await expect(tile(page, 'Donaciones registradas')).toHaveText('37');
  await expect(page.getByText('Unidades en riesgo de caducar')).toHaveCount(0);
  // Recruitment has no inventory: the sentence stays, the link does not.
  await expect(page.getByText(/El stock con el que se opera es el del inventario\./)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver las existencias en el inventario' })).toHaveCount(0);
  expect(api.log()).toEqual(['GET /dashboard']);
});

test('administrator: the period and the point live in the address, and a wrong period is never asked for', async ({ page }) => {
  const api = await setup(page, ['administrator']);
  await page.goto('/staff/analytics');
  await expect(tile(page, 'Donaciones registradas')).toHaveText('37');

  await page.getByLabel('Punto').selectOption({ label: 'Cruz Roja Quito' });
  await expect(page).toHaveURL(/\?punto=[0-9a-f-]{36}$/);
  await expect(page.getByText(/La demanda, las excursiones y las campañas son de toda la red\./)).toBeVisible();
  // Half of each week of the network, rounded down: 2 + 4 + 0 + 3 + 4 + 4.
  await expect(tile(page, 'Donaciones registradas')).toHaveText('17');

  await page.getByLabel('Desde').fill('2026-12-28');
  await page.getByLabel('Hasta').fill('2027-01-06');
  await page.getByRole('button', { name: 'Aplicar' }).click();
  await expect(page).toHaveURL(/desde=2026-12-28&hasta=2027-01-06/);
  await expect(page.getByRole('status').getByText('Del 28 de diciembre de 2026 al 6 de enero de 2027')).toBeVisible();
  await expect(tile(page, 'Donaciones registradas')).toHaveText('7');

  // A reload and the back button keep what the address says.
  await page.reload();
  await expect(page.getByLabel('Desde')).toHaveValue('2026-12-28');
  await expect(page.getByLabel('Punto')).not.toHaveValue('');
  await expect(tile(page, 'Donaciones registradas')).toHaveText('7');

  const before = asked(api, '/dashboard').length;
  await page.getByLabel('Desde').fill('2027-01-06');
  await page.getByLabel('Hasta').fill('2026-12-28');
  await page.getByRole('button', { name: 'Aplicar' }).click();
  await expect(page.getByText('La fecha inicial no puede ser posterior a la final.')).toBeVisible();
  await page.getByLabel('Desde').fill('2026-12-28');
  await page.getByLabel('Hasta').fill('2027-01-12');
  await page.getByRole('button', { name: 'Aplicar' }).click();
  await expect(page.getByText('El período no puede incluir días que todavía no llegan.')).toBeVisible();
  await page.getByLabel('Desde').fill('2026-01-01');
  await page.getByLabel('Hasta').fill('2027-01-06');
  await page.getByRole('button', { name: 'Aplicar' }).click();
  await expect(page.getByText('El período no puede pasar de 366 días.')).toBeVisible();
  await expectNoSeriousA11yViolations(page);
  expect(asked(api, '/dashboard')).toHaveLength(before);
  await expect(page).toHaveURL(/desde=2026-12-28&hasta=2027-01-06/);
});

test('503: the dashboard says it is unavailable and shows no figure, at first and after a failed refresh', async ({ page }) => {
  const api = await setup(page, ['auditor']);
  api.down(1);
  await page.goto('/staff/analytics');

  await expect(page.getByText('El tablero no está disponible')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Los indicadores no están disponibles\./)).toBeVisible();
  await expect(main(page).locator('dd')).toHaveCount(0);
  await expectNoSeriousA11yViolations(page);

  api.down(0);
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(tile(page, 'Donaciones registradas')).toHaveText('37');

  // The answer on screen is not kept when a refresh fails: an old figure would pass for current.
  api.down(1);
  await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
  await expect(page.getByText('No pudimos actualizar los indicadores. No mostramos las cifras anteriores porque pueden haber cambiado.')).toBeVisible({ timeout: 15_000 });
  await expect(main(page).locator('dd')).toHaveCount(0);
  await expect(page.getByRole('figure')).toHaveCount(0);

  api.down(0);
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(tile(page, 'Donaciones registradas')).toHaveText('37');
});

test('a service that has heard nothing says «Sin datos», never a zero', async ({ page }) => {
  await setup(page, ['logistics'], { empty: true });
  await page.goto('/staff/analytics');

  await expect(page.getByText('Todavía no hay datos')).toBeVisible();
  await expect(main(page).locator('dd')).toHaveCount(14);
  await expect(main(page).locator('dd', { hasText: /^Sin datos$/ })).toHaveCount(14);
  await expect(page.getByRole('figure')).toHaveCount(0);
  await expect(page.getByText('No hay unidades disponibles, así que ninguna está en riesgo.')).toBeVisible();
  await expectNoSeriousA11yViolations(page);
});

for (const theme of ['Claro', 'Oscuro']) {
  test(`auditor (${theme}): the dashboard, its charts and their tables pass the accessibility check`, async ({ page }) => {
    await setup(page, ['auditor']);
    await page.goto('/staff/analytics');
    await chooseTheme(page, theme);
    await expect(page.getByRole('table', { name: 'Unidades en riesgo de caducar' })).toBeVisible();

    for (const title of ['Donaciones por semana', 'Unidades solicitadas por semana']) {
      const figure = page.getByRole('figure', { name: title });
      await figure.getByText('Ver los valores en una tabla').click();
      await expect(figure.getByRole('table', { name: title })).toBeVisible();
    }
    await page.getByRole('group', { name: /^Unidades solicitadas por semana\./ }).focus();
    await page.keyboard.press('Home');
    await expect(page.getByText('Semana del 7 de diciembre de 2026: 6 unidades')).toBeVisible();
    await expectNoSeriousA11yViolations(page);
  });
}

test('the dashboard fits a 360 px screen: no sideways scroll, charts as wide as the screen allows', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await setup(page, ['logistics']);
  await page.goto('/staff/analytics');

  await expect(tile(page, 'Donaciones registradas')).toHaveText('37');
  await expect(page.getByRole('table', { name: 'Unidades en riesgo de caducar' })).toBeVisible();
  const box = await page.getByRole('figure', { name: 'Donaciones por semana' }).locator('.chart__svg').boundingBox();
  expect(box?.width).toBeLessThanOrEqual(360);
  expect(box?.width).toBeGreaterThan(240);
  expect(await noHorizontalScroll(page)).toBe(true);
});

for (const role of ['donor', 'hospital']) {
  test(`${role}: the indicators are not for this role, and nothing is asked`, async ({ page }) => {
    const api = await setup(page, [role]);
    await page.goto('/staff/analytics');

    await expect(h1(page, 'Acceso no autorizado')).toBeVisible();
    expect(api.calls).toEqual([]);
  });
}
