import { ANALYTICS_NOW, REPORT_CSV } from '@yawar/shared/testing/analytics';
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

// --- The forecast of the demand (YAW-426).

const VERSION = (version: number) => new RegExp(`^Versión vigente: ${version}, entrenada el \\d`);
const NOTICE = 'Estas cifras son de demostración: no describen la red real.';

test('logistics: goes from the dashboard to the forecast and reads a series: history, forecast, interval and errors', async ({ page }) => {
  const api = await setup(page, ['logistics']);
  await page.goto('/staff/analytics');
  await page.getByRole('link', { name: 'Ver el pronóstico de demanda' }).click();

  await expect(h1(page, 'Pronóstico de demanda')).toBeFocused();
  await expect(page.getByRole('status').getByText(VERSION(2))).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Datos reales' })).toBeChecked();
  await expect(page.getByText(NOTICE)).toHaveCount(0);

  await page.getByLabel('Tipo y componente').selectOption({ label: 'O+ · Glóbulos rojos' });
  await expect(page).toHaveURL(/\?serie=O_POS\.RBC$/);
  const figure = page.getByRole('figure', { name: 'Demanda semanal de O+ · Glóbulos rojos' });
  await expect(figure.getByText(/^Historia de 6 semanas y pronóstico de 4\. La próxima, la del 18 de enero de 2027: 9,5 unidades, entre 5 y 14\.$/)).toBeVisible();
  // The forecast is told apart by its stroke, and the key names each one.
  await expect(figure.locator('.chart__line--forecast')).toHaveCount(1);
  expect(await figure.locator('.chart__line--forecast').evaluate((path) => getComputedStyle(path).strokeDasharray)).not.toBe('none');
  await expect(figure.locator('.chart__interval')).toHaveCount(1);
  await expect(figure.getByText('Línea de trazos: pronóstico')).toBeVisible();
  await page.getByRole('group', { name: /^Demanda semanal de O\+ · Glóbulos rojos\./ }).focus();
  await page.keyboard.press('End');
  await expect(figure.getByText('Semana del 8 de febrero de 2027: pronóstico de 9,5 unidades, entre 4,4 y 14,6')).toBeVisible();

  await expect(page.getByText('Poca historia: 6 semanas. Con menos de 12 solo se puede usar el promedio móvil.')).toBeVisible();
  const errors = page.getByRole('table', { name: 'Error del pronóstico' });
  await expect(errors.getByRole('row').nth(1)).toHaveText(/MAPE\s*21 %/);
  await expect(page.getByText(/^MAPE: error porcentual medio\./)).toBeVisible();
  await expect(page.getByText(/^WAPE: error ponderado\./)).toBeVisible();
  await expect(page.getByRole('table', { name: 'Versiones del modelo' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Entrenar el modelo' })).toHaveCount(0);
  await expectNoSeriousA11yViolations(page);

  // A series without enough weeks explains itself: no empty chart.
  await page.getByLabel('Tipo y componente').selectOption({ label: 'A+ · Plaquetas' });
  await expect(page.getByText('Datos insuficientes: hay 2 semanas de historia y se necesitan al menos 4 para pronosticar.')).toBeVisible();
  await expect(page.getByRole('figure')).toHaveCount(0);
  await expectNoSeriousA11yViolations(page);
  expect(api.writes()).toEqual([]);
});

for (const theme of ['Claro', 'Oscuro']) {
  test(`recruitment (${theme}): the fictitious data are asked for, and their notice stays in view down the whole screen`, async ({ page }) => {
    const api = await setup(page, ['recruitment']);
    await page.goto('/staff/analytics/forecast');
    await chooseTheme(page, theme);
    await expect(page.getByRole('status').getByText(VERSION(2))).toBeVisible();

    await page.getByRole('radio', { name: 'Datos ficticios' }).click();
    await expect(page.getByRole('radio', { name: 'Datos ficticios' })).toBeChecked();
    await expect(page).toHaveURL(/\?datos=ficticios$/);
    await expect(page.getByRole('status').getByText(VERSION(3))).toBeVisible();
    await expect(page.getByText(NOTICE)).toBeVisible();
    const errors = page.getByRole('table', { name: 'Error del pronóstico' });
    await expect(errors.getByRole('columnheader')).toHaveText(['Medida', 'Holt-Winters (nivel, tendencia y época del año)', 'Promedio móvil']);
    await expect(errors.getByRole('row').nth(2)).toHaveText(/WAPE\s*13 %\s*21 %/);
    await expect(page.getByRole('figure', { name: 'Demanda semanal de O+ · Glóbulos rojos' }).locator('.chart__line')).toHaveCount(2);
    await expectNoSeriousA11yViolations(page);

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(page.getByRole('table', { name: 'Versiones del modelo' })).toBeInViewport();
    await expect(page.getByText(NOTICE)).toBeInViewport();
    // Nothing covers it: the point in its middle is the notice itself.
    expect(await page.locator('.an-demo').evaluate((notice) => {
      const box = notice.getBoundingClientRect();
      return notice.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
    })).toBe(true);
    expect(asked(api, '/forecasts')).toEqual(['GET /forecasts', 'GET /forecasts?dataset=DEMO']);

    await page.getByRole('radio', { name: 'Datos reales' }).click();
    await expect(page.getByRole('radio', { name: 'Datos reales' })).toBeChecked();
    await expect(page.getByText(NOTICE)).toHaveCount(0);
    await expect(page).toHaveURL(/\/staff\/analytics\/forecast$/);
  });
}

test('administrator: trains after confirming, once, and sees that the new version replaced the one before', async ({ page }) => {
  const api = await setup(page, ['administrator'], { runReads: 0 });
  await page.goto('/staff/analytics/forecast?datos=ficticios');
  await expect(page.getByRole('status').getByText(VERSION(3))).toBeVisible();

  await page.getByRole('button', { name: 'Entrenar el modelo' }).click();
  const dialog = page.getByRole('dialog', { name: 'Entrenar el modelo' });
  await expect(dialog).toContainText('Se entrenará una versión nueva con los datos ficticios.');
  await expectNoSeriousA11yViolations(page);
  expect(api.writes()).toHaveLength(0);
  await dialog.getByRole('button', { name: 'Entrenar', exact: true }).dblclick();

  await expect(page.getByText('La versión 5 reemplazó a la anterior.')).toBeVisible();
  await expect(page.getByText('Su error (WAPE) fue menor sobre las mismas semanas, o pronostica una serie que la anterior no podía.')).toBeVisible();
  // The forecast and the versions were read again.
  await expect(page.getByRole('status').getByText(VERSION(5))).toBeVisible();
  await expect(page.getByRole('table', { name: 'Versiones del modelo' }).getByRole('row').nth(1)).toHaveText(/^5\s*Vigente/);
  await expectNoSeriousA11yViolations(page);

  const writes = api.writes();
  expect(writes.map(({ method, path, body }) => `${method} ${path} ${JSON.stringify(body)}`)).toEqual(['POST /api/v1/analytics/models/train {"dataset":"DEMO"}']);
  expect(writes[0].idempotencyKey).toMatch(/^[A-Za-z0-9._:-]{8,64}$/);
  // It ended: the run is not read again.
  const reads = asked(api, '/models/runs/').length;
  await page.waitForTimeout(2500);
  expect(asked(api, '/models/runs/')).toHaveLength(reads);
});

test('administrator: a training that is not promoted says why, and leaving the screen stops following a run', async ({ page }) => {
  const api = await setup(page, ['administrator'], { outcome: 'KEPT_CURRENT' });
  await page.goto('/staff/analytics/forecast');
  await page.getByRole('button', { name: 'Entrenar el modelo' }).click();
  await expect(page.getByRole('dialog')).toContainText('con los datos reales');
  await page.getByRole('dialog').getByRole('button', { name: 'Entrenar', exact: true }).click();
  await expect(page.getByText('En cola')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Entrenar el modelo' })).toBeDisabled();

  // Away before the first read (1 s): nothing reads the run any more.
  await page.getByRole('link', { name: 'Volver al tablero' }).click();
  await expect(h1(page, 'Tablero de indicadores')).toBeVisible();
  await page.waitForTimeout(2500);
  expect(asked(api, '/models/runs/')).toEqual([]);
});

test('the forecast fits a 360 px screen with the fictitious data, and 503 draws nothing', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const api = await setup(page, ['auditor']);
  await page.goto('/staff/analytics/forecast?datos=ficticios&serie=A_POS.RBC');

  await expect(page.getByRole('heading', { level: 2, name: 'A+ · Glóbulos rojos' })).toBeVisible();
  await expect(page.getByRole('figure', { name: 'Demanda semanal de A+ · Glóbulos rojos' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Versiones del modelo' })).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);

  api.down(1);
  await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
  await page.reload();
  await expect(page.getByText('El pronóstico no está disponible')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('figure')).toHaveCount(0);
  // The notice of the fictitious data does not depend on the answer.
  await expect(page.getByText(NOTICE)).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);
});

// --- The reports (YAW-427).

const REPORT_DEMO_NOTICE = 'El reporte saldrá con cifras de demostración: no describen la red real.';
const downloadButton = (page: Page) => page.getByRole('button', { name: 'Descargar el reporte' });

test('auditor: goes from the dashboard to the reports and downloads the CSV of the last 30 days, and nothing stays in the browser', async ({ page }) => {
  const api = await setup(page, ['auditor']);
  await page.goto('/staff/analytics');
  await page.getByRole('link', { name: 'Descargar un reporte' }).click();

  await expect(h1(page, 'Reportes de indicadores')).toBeFocused();
  await expect(page.getByLabel('Desde')).toHaveValue('2026-12-13');
  await expect(page.getByLabel('Hasta')).toHaveValue('2027-01-11');
  await expect(page.getByRole('radio', { name: 'Datos reales' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'CSV (hoja de cálculo)' })).toBeChecked();
  await expectNoSeriousA11yViolations(page);
  // Opening the screen asks the service for nothing.
  expect(asked(api, '/reports')).toEqual([]);

  const downloading = page.waitForEvent('download');
  await downloadButton(page).click();
  const download = await downloading;

  expect(download.suggestedFilename()).toBe('yawar-indicadores-2026-12-13-2027-01-11.csv');
  const { readFile } = await import('node:fs/promises');
  expect(await readFile(await download.path(), 'utf8')).toBe(REPORT_CSV);
  await expect(page.getByRole('status').getByText('Reporte descargado: yawar-indicadores-2026-12-13-2027-01-11.csv')).toBeVisible();
  expect(asked(api, '/reports')).toEqual(['GET /reports?format=csv&from=2026-12-13&to=2027-01-11']);
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
  expect(page.url()).not.toMatch(/from=|to=/);
});

for (const theme of ['Claro', 'Oscuro']) {
  test(`recruitment (${theme}): a period that cannot be asked is refused on the screen, and the PDF of the fictitious data says what it is`, async ({ page }) => {
    const api = await setup(page, ['recruitment']);
    await page.goto('/staff/analytics/reports');
    await chooseTheme(page, theme);

    await page.getByLabel('Desde').fill('2027-01-11');
    await page.getByLabel('Hasta').fill('2027-01-10');
    await downloadButton(page).click();
    await expect(page.getByText('La fecha inicial no puede ser posterior a la final.')).toBeVisible();
    await expect(page.getByLabel('Desde')).toHaveAttribute('aria-invalid', 'true');
    await expectNoSeriousA11yViolations(page);

    await page.getByLabel('Desde').fill('2027-01-05');
    await page.getByLabel('Hasta').fill('2027-01-12');
    await downloadButton(page).click();
    await expect(page.getByText('El período no puede incluir días que todavía no llegan.')).toBeVisible();

    await page.getByLabel('Desde').fill('2026-01-10');
    await page.getByLabel('Hasta').fill('2027-01-11');
    await downloadButton(page).click();
    await expect(page.getByText('El período no puede pasar de 366 días.')).toBeVisible();
    expect(asked(api, '/reports')).toEqual([]);

    await page.getByLabel('Desde').fill('2026-01-11');
    await page.getByRole('radio', { name: 'Datos ficticios' }).click();
    await page.getByRole('radio', { name: 'PDF (para imprimir)' }).click();
    await expect(page.getByText(REPORT_DEMO_NOTICE)).toBeVisible();
    await expect(page.getByText('El período no puede pasar de 366 días.')).toHaveCount(0);
    await expectNoSeriousA11yViolations(page);

    const downloading = page.waitForEvent('download');
    await downloadButton(page).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe('yawar-indicadores-2026-01-11-2027-01-11.pdf');
    const { readFile } = await import('node:fs/promises');
    expect(await readFile(await download.path(), 'utf8')).toContain('DATOS FICTICIOS');
    expect(asked(api, '/reports')).toEqual(['GET /reports?format=pdf&from=2026-01-11&to=2027-01-11&dataset=DEMO']);
  });
}

test('the reports fit a 360 px screen; 503 hands over no file and «Reintentar» downloads it', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const api = await setup(page, ['logistics']);
  await page.goto('/staff/analytics/reports');
  await expect(h1(page, 'Reportes de indicadores')).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);

  let downloads = 0;
  page.on('download', () => (downloads += 1));
  api.down(1);
  await downloadButton(page).click();
  await expect(page.getByText('No pudimos generar el reporte')).toBeVisible();
  expect(downloads).toBe(0);
  expect(await noHorizontalScroll(page)).toBe(true);
  await expectNoSeriousA11yViolations(page);

  api.down(0);
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await downloading;
  await expect(page.getByText(/^Reporte descargado: /)).toBeVisible();
  await expect(page.getByText('No pudimos generar el reporte')).toHaveCount(0);
  expect(asked(api, '/reports')).toHaveLength(2);
});

test('the hospital has no reports', async ({ page }) => {
  const api = await setup(page, ['hospital']);
  await page.goto('/staff/analytics/reports');

  await expect(h1(page, 'Acceso no autorizado')).toBeVisible();
  expect(api.log()).toEqual([]);
});
