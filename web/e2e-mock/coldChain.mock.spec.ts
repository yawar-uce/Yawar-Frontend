import { COLD_NOW, FRIDGE_PLASMA, FRIDGE_PLATELETS, FRIDGE_RED, FRIDGE_WHOLE } from '@yawar/shared/testing/coldChain';
import type { FridgeDashboardItem } from '@yawar/shared/coldChain';
import { expect, type Locator, type Page } from '@playwright/test';
import { test } from './fixtures';
import { chooseTheme } from './themeToggle';
import { expectNoSeriousA11yViolations } from './a11y';
import { coldChainBackend, type ColdChainBackend } from './coldChainBackend';
import { mockBackend } from './mockBackend';

// The cold chain (HU-14, HU-16, YAW-249): logistics staff see the state of every refrigerator, the open excursions first, and
// open a unit for its chart and the table of its readings. The simulated service (coldChainBackend.ts) follows the contract the
// backend published (contracts/ms-cold-chain.openapi.yaml) and every body it serves is checked against it (`violations()`).

const RED = FRIDGE_RED.label;
const PLASMA = FRIDGE_PLASMA.label;
const PLATELETS = FRIDGE_PLATELETS.label;
const WHOLE = FRIDGE_WHOLE.label;
const NBSP = ' ';
const SUMMARY = '4 unidades: 1 en rango, 2 en excursión, 1 sin datos.';

const used: ColdChainBackend[] = [];
test.afterEach(() => {
  // Every body the simulated service served matched the contract.
  for (const backend of used.splice(0)) expect(backend.violations()).toEqual([]);
});

async function setup(page: Page, roles: string[] = ['logistics']) {
  await page.clock.setFixedTime(COLD_NOW);
  await mockBackend(page, roles);
  const api = await coldChainBackend(page);
  used.push(api);
  return api;
}

const h1 = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
/** The polite region of the screen and the assertive one (the app shell has another, empty one for sign-in notices). */
const STATUS = (page: Page) => page.locator('.cold-status');
const ALERTS = (page: Page) => page.locator('.cold-alerts');

async function openColdChain(page: Page, summary = SUMMARY) {
  await page.goto('/staff/cold-chain');
  await expect(h1(page, 'Cadena de frío')).toBeFocused();
  await expect(STATUS(page)).toHaveText(summary);
}

async function openDetail(page: Page, unit = RED) {
  await page.getByRole('link', { name: `Ver detalle de ${unit}` }).first().click();
  await expect(page.getByRole('heading', { level: 2, name: `Detalle de ${unit}` })).toBeFocused();
  await expect(page.getByRole('figure', { name: `Temperatura de ${unit}, las últimas 6 horas` })).toBeVisible();
}

/** A fleet of 49 in-range units named «Unidad 01»… that the service has next to the red-cells one. */
function bigFleet(): FridgeDashboardItem[] {
  const clones = Array.from({ length: 49 }, (_, index) => ({
    ...FRIDGE_PLASMA,
    id: `f2000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    label: `Unidad ${String(index + 1).padStart(2, '0')}`,
  }));
  return [FRIDGE_RED, ...clones];
}

test('the panel with an open excursion: logistics sees the open one first, opens the unit and finds the chart and the table showing it', async ({ page }) => {
  const api = await setup(page);
  await openColdChain(page);

  // The numbers first, the whole fleet's: units, in range, in excursion, without data.
  await expect(page.locator('.cold-tile')).toHaveText(['Unidades4', 'En rango1', 'En excursión2', 'Sin datos1']);
  // The open excursion, with its unit, since when in Ecuador time, how long, the last reading and the range.
  const open = page.getByRole('region', { name: 'Excursiones abiertas' }).getByRole('article', { name: RED });
  await expect(open).toContainText('En excursión desde hoy 09:02');
  await expect(open).toContainText('58 min');
  await expect(open).toContainText(`7,6${NBSP}°C`);
  await expect(open).toContainText('2 a 6 °C');
  // Every unit by label, as the server orders them, with the state in words.
  const rows = page.getByRole('table', { name: 'Unidades de la cadena de frío' }).getByRole('row');
  await expect(rows.nth(1)).toContainText(RED);
  await expect(rows.nth(1)).toContainText('En excursión');
  await expect(rows.nth(2)).toContainText(PLATELETS);
  await expect(rows.nth(2)).toContainText('Sin datos');
  await expect(rows.nth(3)).toContainText(PLASMA);
  await expect(rows.nth(3)).toContainText('En rango');
  // Three requests and not one for readings: the counts, the first page of units and the fridges in excursion.
  expect(api.calls.map((call) => `${call.path}?${new URLSearchParams(call.query)}`).sort()).toEqual(
    ['/api/v1/fridges/summary?', '/api/v1/fridges?page=0&size=20', '/api/v1/fridges?status=EXCURSION&page=0&size=50'].sort(),
  );
  expect(api.readingRequests()).toHaveLength(0);

  // The detail: the title takes the focus, the chart is titled with what it shows and the range is labelled from the API.
  await open.getByRole('link', { name: `Ver detalle de ${RED}` }).click();
  await expect(page.getByRole('heading', { level: 2, name: `Detalle de ${RED}` })).toBeFocused();
  const figure = page.getByRole('figure', { name: `Temperatura de ${RED}, las últimas 6 horas` });
  await expect(figure).toBeVisible();
  await expect(figure).toContainText(`Rango permitido 2–6${NBSP}°C`);
  await expect(figure.locator('svg .chart__line')).not.toHaveCount(0);
  await expect(figure.locator('svg .chart__marker').first()).toBeVisible();
  await expect(figure.locator('svg .chart__shade')).toHaveCount(1);
  expect(page.url()).toContain(`?unidad=${FRIDGE_RED.id}`);

  // The excursion in words, and the table of the same readings (newest first, state as words).
  await expect(page.getByRole('region', { name: `Detalle de ${RED}` }).getByRole('listitem').filter({ hasText: 'Desde hoy' })).toHaveText(
    /Desde hoy 09:02 hasta ahora \(abierta, 58 min\)/,
  );
  const readings = page.getByRole('table', { name: /^Lecturas de temperatura de / }).getByRole('row');
  // The newest 5-minute bucket: the one that started at 09:55.
  await expect(readings.nth(1)).toContainText('09:55');
  await expect(readings.nth(1)).toContainText(`7,7${NBSP}°C`);
  await expect(readings.nth(1)).toContainText('Sobre el rango');

  // The keyboard walks the readings and each one is said in the POLITE region, never in the alert one.
  await figure.getByRole('group').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(STATUS(page)).toHaveText(`09:55, promedio 7,7${NBSP}°C, mínimo 7,6${NBSP}°C, máximo 7,8${NBSP}°C, por encima del rango`);
  await expect(ALERTS(page)).toHaveText('');
  await page.keyboard.press('ArrowLeft');
  await expect(STATUS(page)).toHaveText(`09:50, promedio 8,0${NBSP}°C, mínimo 7,9${NBSP}°C, máximo 8,1${NBSP}°C, por encima del rango`);
  await page.getByRole('radio', { name: '24 h' }).focus();
  // The chart lost the focus: the polite region is left empty, it does not say the summary again.
  await expect(STATUS(page)).toHaveText('');

  // Closing returns the focus to the «Ver detalle» that opened it and cleans the address.
  await page.getByRole('button', { name: 'Cerrar detalle' }).click();
  await expect(open.getByRole('link', { name: `Ver detalle de ${RED}` })).toBeFocused();
  await expect(page.getByRole('figure')).toHaveCount(0);
  expect(page.url()).not.toContain('unidad=');
});

test('a unit in excursion whose sensor is silent stays «En excursión», with a separate note, and never says «Sin datos»', async ({ page }) => {
  await setup(page);
  await openColdChain(page);

  const card = page.getByRole('region', { name: 'Excursiones abiertas' }).getByRole('article', { name: WHOLE });
  await expect(card).toContainText('En excursión desde hoy 08:21');
  await expect(card).toContainText('sin lecturas desde hoy 09:20');
  await expect(card).toContainText('Tiempo permitido superado');
  await expect(card).not.toContainText('Sin datos');

  const row = page.getByRole('row').filter({ hasText: WHOLE });
  await expect(row).toContainText('En excursión');
  await expect(row).toContainText('sin lecturas desde hoy 09:20');
  await expect(row).not.toContainText('Sin datos');
});

test('a unit with no recent reading and no open excursion says «Sin datos» with its last reading, and its detail still draws what it sent', async ({ page }) => {
  await setup(page);
  await openColdChain(page);

  const row = page.getByRole('row').filter({ hasText: PLATELETS });
  await expect(row).toContainText('Sin datos');
  await expect(row).toContainText(`22,6${NBSP}°C`);
  await expect(row).toContainText('a las 09:20');
  await expect(page.getByText('Sin datos: la unidad no tiene lecturas recientes.')).toBeVisible();

  await openDetail(page, PLATELETS);
  await expect(page.getByRole('region', { name: 'Excursiones de las últimas 6 horas' })).toContainText('Ninguna excursión en este periodo.');
});

test('the closed excursion of the plasma is listed in words with the hour it ended, and no open card is shown for it', async ({ page }) => {
  await setup(page);
  await page.goto(`/staff/cold-chain?unidad=${FRIDGE_PLASMA.id}`);
  await expect(page.getByRole('heading', { level: 2, name: `Detalle de ${PLASMA}` })).toBeFocused();

  const items = page.getByRole('region', { name: 'Excursiones de las últimas 6 horas' }).getByRole('listitem').filter({ hasText: 'Desde' });
  await expect(items).toHaveCount(1);
  await expect(items).toContainText('Desde hoy 06:41 hasta hoy 06:55 (14 min)');
  await expect(page.getByRole('region', { name: 'Excursiones abiertas' }).getByRole('article', { name: PLASMA })).toHaveCount(0);
});

test('a fleet of 50 refrigerators opens with three requests and NO readings: the counts are the fleet\'s, the units come 20 at a time', async ({ page }) => {
  const api = await setup(page);
  api.setFleet(bigFleet());
  await openColdChain(page, '50 unidades: 49 en rango, 1 en excursión, 0 sin datos.');

  await expect(page.locator('.cold-tile')).toHaveText(['Unidades50', 'En rango49', 'En excursión1', 'Sin datos0']);
  await expect(page.getByText('Mostrando 20 de 50 unidades.')).toBeVisible();
  await expect(page.locator('.cold-table tbody tr')).toHaveCount(20);
  expect(api.callsTo('/api/v1/fridges/summary')).toHaveLength(1);
  expect(api.callsTo('/api/v1/fridges').map((call) => call.query)).toEqual(
    expect.arrayContaining([{ page: '0', size: '20' }, { status: 'EXCURSION', page: '0', size: '50' }]),
  );
  expect(api.callsTo('/api/v1/fridges')).toHaveLength(2);
  expect(api.calls).toHaveLength(3);
  expect(api.readingRequests()).toHaveLength(0);

  // «Cargar más» asks for the next page of units, and still no readings.
  await page.getByRole('button', { name: 'Cargar más' }).click();
  await expect(page.getByText('Mostrando 40 de 50 unidades.')).toBeVisible();
  expect(api.callsTo('/api/v1/fridges').filter((call) => call.query.page === '1')).toHaveLength(1);
  expect(api.readingRequests()).toHaveLength(0);

  // Only when a detail opens are readings read, and only the readings of that unit: 6 hours of 5-minute buckets are 2 pages of 50.
  await openDetail(page, RED);
  await expect(page.getByRole('table', { name: /^Lecturas de temperatura de / })).toBeVisible();
  const requests = api.readingRequests();
  expect(new Set(requests.map((call) => call.path))).toEqual(new Set([`/api/v1/fridges/${FRIDGE_RED.id}/readings`]));
  expect(requests).toHaveLength(2);
  expect(requests.map((call) => call.query.page).sort()).toEqual(['0', '1']);
  for (const call of requests) {
    expect(call.query.resolution).toBe('5min');
    expect(call.query.size).toBe('50');
    expect(call.query.from).toBe('2026-12-14T09:00:00.000Z');
    // The API ends the period at its own now: the clock of the device is never sent.
    expect(call.query.to).toBeUndefined();
  }
});

test('the pages of readings are assembled into one chart and one table: 69 buckets for 6 hours and 285 for 24 hours', async ({ page }) => {
  const api = await setup(page);
  await page.goto(`/staff/cold-chain?unidad=${FRIDGE_RED.id}`);
  await expect(page.getByRole('figure', { name: `Temperatura de ${RED}, las últimas 6 horas` })).toBeVisible();

  await expect(page.getByText(/^69 tramos de 5 minutos, de/)).toBeVisible();
  await expect(page.getByRole('figure').getByRole('group')).toHaveAccessibleName(/69 intervalos de 5 minutos/);
  await expect(page.getByText('Los tramos de 5 minutos llegan con hasta 10 min de retraso.')).toBeVisible();

  await page.getByRole('radio', { name: '24 h' }).check();
  await expect(page.getByRole('figure', { name: `Temperatura de ${RED}, las últimas 24 horas` })).toBeVisible();
  await expect(page.getByText('Los tramos de 5 minutos llegan con hasta 10 min de retraso.')).toBeVisible();
  await expect(page.getByText(/^285 tramos de 5 minutos, de/)).toBeVisible();
  expect(api.readingRequests().every((call) => call.query.resolution === '5min')).toBe(true);
  const buckets = api.readingRequests().filter((call) => call.query.from === '2026-12-13T15:00:00.000Z');
  expect(buckets.length).toBeGreaterThanOrEqual(6);
  expect(buckets.every((call) => call.query.to === undefined)).toBe(true);
});

test('«Solo fuera de rango» keeps the readings beyond the range, and the excursion list takes you to that table', async ({ page }) => {
  await setup(page);
  await page.goto(`/staff/cold-chain?unidad=${FRIDGE_RED.id}`);
  const table = page.getByRole('table', { name: /^Lecturas de temperatura de / });
  await expect(table).toBeVisible();

  await page.getByRole('button', { name: 'Ver en la tabla las lecturas fuera de rango' }).click();

  await expect(page.getByLabel('Solo fuera de rango')).toBeChecked();
  await expect(page.getByRole('heading', { level: 3, name: 'Lecturas de las últimas 6 horas' })).toBeFocused();
  const states = await table.getByRole('row').evaluateAll((rows) => rows.slice(1).map((row) => row.textContent ?? ''));
  expect(states.length).toBeGreaterThan(0);
  for (const text of states) expect(text).toMatch(/Sobre el rango|Bajo el rango/);
  await page.getByLabel('Solo fuera de rango').uncheck();
  await expect(table.getByRole('row')).toHaveCount(31);
});

test('says that the automatic alerts are not active yet, and the assertive region stays empty', async ({ page }) => {
  await setup(page);
  await openColdChain(page);

  await expect(page.getByText('Las alertas automáticas aún no están activas en esta pantalla: pulsa Actualizar para ver el estado actual.')).toBeVisible();
  await expect(ALERTS(page)).toHaveText('');
});

test('the filter by status is the server\'s: it asks for that status and shows what comes back, and the counts stay the fleet\'s', async ({ page }) => {
  const api = await setup(page);
  await openColdChain(page);

  await page.getByLabel('Estado').selectOption({ label: 'En excursión' });

  const rows = page.getByRole('table', { name: 'Unidades de la cadena de frío' }).getByRole('row');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(1)).toContainText(RED);
  await expect(rows.nth(2)).toContainText(WHOLE);
  expect(api.callsTo('/api/v1/fridges').some((call) => call.query.status === 'EXCURSION' && call.query.size === '20')).toBe(true);
  await expect(STATUS(page)).toHaveText(SUMMARY);
});

test('with no open excursion it says so', async ({ page }) => {
  const api = await setup(page);
  api.setFleet([FRIDGE_PLASMA, FRIDGE_PLATELETS]);
  await page.goto('/staff/cold-chain');

  await expect(page.getByRole('region', { name: 'Excursiones abiertas' }).getByText('No hay excursiones abiertas')).toBeVisible();
  await expect(STATUS(page)).toHaveText('2 unidades: 1 en rango, 0 en excursión, 1 sin datos.');
});

test('«Actualizado hace N s» uses the X-Data-Age of the gateway, and «Actualizar» reads the three things again', async ({ page }) => {
  const api = await setup(page);
  api.age(45);
  await openColdChain(page);

  await expect(page.getByText('Actualizado hace 45 s')).toBeVisible();
  const before = api.calls.length;
  api.age(undefined);

  await page.getByRole('button', { name: 'Actualizar' }).click();

  await expect.poll(() => api.calls.length).toBe(before + 3);
  await expect(page.getByText(/^Actualizado hace [0-5] s$/)).toBeVisible();
});

test('it does not poll: nothing is requested while the screen sits there', async ({ page }) => {
  const api = await setup(page);
  await openColdChain(page);
  const asked = api.calls.length;

  await page.waitForTimeout(2500);

  expect(api.calls).toHaveLength(asked);
});

test('a failed read says so, and «Reintentar» reads it again', async ({ page }) => {
  const api = await setup(page);
  // The units and the fridges in excursion are both read: each fails twice (the read and its one retry).
  api.failList(503, 4);
  await page.goto('/staff/cold-chain');

  // The list of units failed: the counts and the excursions are still there, and the list offers its own retry.
  await expect(page.getByText('No pudimos cargar las unidades')).toBeVisible();
  await expect(STATUS(page)).toHaveText(SUMMARY);
  await page.getByRole('button', { name: 'Reintentar' }).click();

  await expect(page.getByRole('table', { name: 'Unidades de la cadena de frío' })).toBeVisible();
});

test('a unit whose readings fail says so in its detail and offers to try again, while the rest of the screen stays', async ({ page }) => {
  const api = await setup(page);
  api.failReadings(FRIDGE_PLATELETS.id, 500);
  await page.goto(`/staff/cold-chain?unidad=${FRIDGE_PLATELETS.id}`);

  await expect(page.getByText('No pudimos leer las lecturas de esta unidad')).toBeVisible();
  await expect(STATUS(page)).toHaveText(SUMMARY);

  api.failReadings(FRIDGE_PLATELETS.id, null);
  await page.getByRole('region', { name: `Detalle de ${PLATELETS}` }).getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByRole('figure', { name: /^Temperatura de Plaquetas/ })).toBeVisible();
});

test('a unit that does not exist says so', async ({ page }) => {
  await setup(page);
  await page.goto('/staff/cold-chain?unidad=f9000000-0000-4000-8000-000000000000');

  await expect(page.getByText('No encontramos esa unidad')).toBeVisible();
});

test('the card «Cadena de frío» of the logistics panel opens the screen', async ({ page }) => {
  await setup(page);
  await page.goto('/staff');

  await page.getByRole('link', { name: 'Cadena de frío' }).click();

  await expect(h1(page, 'Cadena de frío')).toBeFocused();
  await expect(page).toHaveURL(/\/staff\/cold-chain$/);
});

for (const role of ['donor', 'recruitment', 'hospital', 'administrator', 'auditor']) {
  test(`the ${role} role cannot enter, and the service is not asked`, async ({ page }) => {
    const api = await setup(page, [role]);

    await page.goto('/staff/cold-chain');

    await expect(h1(page, 'Acceso no autorizado')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Cadena de frío' })).toHaveCount(0);
    expect(api.calls).toHaveLength(0);
  });
}

for (const theme of ['Claro', 'Oscuro']) {
  test(`axe: no serious violations on the list, the detail and the chart in focus in the ${theme} theme`, async ({ page }) => {
    await setup(page);
    await openColdChain(page);
    await chooseTheme(page, theme);
    await expectNoSeriousA11yViolations(page);

    await openDetail(page);
    await expectNoSeriousA11yViolations(page);
    await page.getByRole('figure').getByRole('group').focus();
    await page.keyboard.press('ArrowLeft');
    await expectNoSeriousA11yViolations(page);
  });
}

for (const width of [320, 360, 768, 1024, 1440]) {
  test(`layout at ${width} px: no horizontal scroll in the list or the detail, and every control is at least 44 px tall`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await setup(page);
    await openColdChain(page);
    const tall = async (locators: Locator[]) => {
      for (const locator of locators) expect((await locator.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    };

    expect(await noHorizontalScroll(page)).toBe(true);
    await tall(await page.getByRole('link', { name: /^Ver detalle de / }).all());
    await tall(await page.getByRole('button', { name: 'Actualizar' }).all());
    await tall(await page.getByLabel('Estado').all());

    await openDetail(page);
    expect(await noHorizontalScroll(page)).toBe(true);
    await tall(await page.getByRole('button', { name: 'Cerrar detalle' }).all());
    // The row of a radio is the touch target.
    await tall(await page.locator('.cold-range .choice').all());
    // The chart fits the screen, and a wide table scrolls inside its own region, not the page.
    const box = await page.getByRole('figure').boundingBox();
    expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    // The chart is one tab stop with a visible focus.
    await page.getByRole('figure').getByRole('group').focus();
    // A key press makes the browser treat the focus as the keyboard's, so :focus-visible matches.
    await page.keyboard.press('ArrowLeft');
    expect(await page.getByRole('figure').getByRole('group').evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe('none');
  });
}

test.describe('a device in Asia/Tokyo', () => {
  test.use({ timezoneId: 'Asia/Tokyo' });

  test('still shows Ecuador time: the excursion began at 09:02, the last reading is 09:59, the newest bucket 09:55 and the axis runs from 04:00', async ({ page }) => {
    await setup(page);
    await page.goto('/staff/cold-chain');
    expect(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)).toBe('Asia/Tokyo');
    await expect(h1(page, 'Cadena de frío')).toBeFocused();
    await expect(page.getByRole('region', { name: 'Excursiones abiertas' }).getByRole('article', { name: RED })).toContainText('desde hoy 09:02');
    await expect(page.getByRole('row').filter({ hasText: RED })).toContainText('a las 09:59');

    await openDetail(page);

    await expect(page.getByRole('table', { name: /^Lecturas de temperatura de / }).getByRole('row').nth(1)).toContainText('09:55');
    const axis = await page.locator('svg .chart__tick').allTextContents();
    expect(axis).toEqual(expect.arrayContaining(['05:00', '06:00']));
    // 09:59 in Ecuador is 23:59 in Tokyo: that hour is nowhere.
    expect(axis).not.toContain('23:00');
    await expect(page.getByRole('figure')).toContainText('Hora de Ecuador');
  });
});
