import { POINT_FIXED, POINT_NO_SLOTS, POINT_SECOND_PAGE, POINT_TEMPORARY } from '@yawar/shared/testing';
import type { PointResponse } from '@yawar/shared';
import { expect, test, type Page } from '@playwright/test';
import { expectNoSeriousA11yViolations } from './a11y';
import { mockBackend } from './mockBackend';

// The staff screens of the donation points (HU-10, YAW-238) with the API simulated by mockBackend, which keeps the points in
// memory (managePoints) and answers like ms-appointments. The payloads are the canonical fixtures of @yawar/shared/testing,
// validated against the OpenAPI snapshot by the contract test of shared.
const h1 = (page: Page) => page.getByRole('heading', { level: 1, name: 'Gestión de puntos' });
const noHorizontalScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

async function openList(page: Page, roles: string[] = ['recruitment'], initial?: PointResponse[]) {
  const backend = await mockBackend(page, roles);
  const points = backend.managePoints(initial);
  await page.goto('/staff/points');
  await expect(h1(page)).toBeVisible();
  return { backend, points };
}

/** `count` open points with distinct names, to fill more than one page. */
const manyPoints = (count: number): PointResponse[] =>
  Array.from({ length: count }, (_, index) => ({
    ...POINT_FIXED,
    id: `3f1b6a52-8c1e-4d6f-9a57-${String(index).padStart(12, '0')}`,
    name: `Punto ${String(index + 1).padStart(2, '0')}`,
  }));

for (const role of ['recruitment', 'administrator']) {
  test(`${role}: the dashboard card opens the list, with the focus on the title`, async ({ page }) => {
    const backend = await mockBackend(page, ['donor', role]);
    backend.managePoints();
    await page.goto('/staff');

    await page.getByRole('link', { name: 'Puntos de donación', exact: true }).click();

    await expect(page).toHaveURL(/\/staff\/points$/);
    await expect(h1(page)).toBeFocused();
    const table = page.getByRole('table', { name: 'Puntos de donación abiertos' });
    // Ordered by name, like the API does.
    await expect(table.getByRole('rowheader')).toHaveText([
      /Cruz Roja Quito/,
      /Hospital Eugenio Espejo/,
      /Jornada Universidad Central/,
      /Punto Sur Quitumbe/,
    ]);
  });
}

test('the list shows the type, validity and schedule of each point, in Ecuador time, without a status column', async ({ page }) => {
  await openList(page);

  const row = (name: string) => page.getByRole('row').filter({ has: page.getByRole('rowheader', { name: new RegExp(name) }) });
  await expect(row('Cruz Roja Quito')).toContainText('Fijo');
  await expect(row('Cruz Roja Quito')).toContainText('Permanente');
  await expect(row('Cruz Roja Quito')).toContainText('Lunes a jueves: 08:00 a 12:00');
  await expect(row('Cruz Roja Quito')).toContainText('Viernes: 08:00 a 12:00, 14:00 a 20:00');
  await expect(row('Jornada Universidad Central')).toContainText('Temporal');
  await expect(row('Jornada Universidad Central')).toContainText('Del 14 de diciembre de 2026 al 18 de diciembre de 2026');
  await expect(page.getByRole('columnheader', { name: 'Estado' })).toHaveCount(0);
  await expect(page.getByText('Los puntos cerrados y las jornadas que ya terminaron no aparecen en esta lista.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Nuevo punto' })).toHaveAttribute('href', '/staff/points/new');
  await expect(page.getByRole('link', { name: 'Editar Cruz Roja Quito' })).toHaveAttribute('href', `/staff/points/${POINT_FIXED.id}/edit`);
});

test.describe('a device in Tokyo', () => {
  test.use({ timezoneId: 'Asia/Tokyo' });

  test('the schedule is the local time of the point, not converted', async ({ page }) => {
    await openList(page);

    await expect(page.getByText('Viernes: 08:00 a 12:00, 14:00 a 20:00')).toBeVisible();
  });
});

test('a closed point is not listed, and the open ones are', async ({ page }) => {
  const { points } = await openList(page, ['recruitment'], [POINT_FIXED, { ...POINT_NO_SLOTS, status: 'CLOSED' }]);

  await expect(page.getByRole('rowheader')).toHaveCount(1);
  await expect(page.getByRole('rowheader', { name: /Hospital Eugenio Espejo/ })).toHaveCount(0);
  expect(points.all()).toHaveLength(2);
});

test('a drive whose last day has passed in Ecuador is not listed, whatever the real date is', async ({ page }) => {
  const { points } = await openList(page);
  const drive = page.getByRole('rowheader', { name: /Jornada Universidad Central/ });
  await expect(drive).toBeVisible();

  // 22:00 of 18 December in Ecuador is already 19 December in UTC and Tokyo: the last day of the drive is not over.
  points.setNow('2026-12-19T03:00:00Z');
  await page.reload();
  await expect(h1(page)).toBeVisible();
  await expect(drive).toBeVisible();

  // 01:00 of 19 December in Ecuador: the drive has ended, the permanent points stay.
  points.setNow('2026-12-19T06:00:00Z');
  await page.reload();
  await expect(h1(page)).toBeVisible();
  await expect(page.getByRole('rowheader', { name: /Cruz Roja Quito/ })).toBeVisible();
  await expect(drive).toHaveCount(0);
  expect(points.all()).toHaveLength(4);
});

test('load more: the next page is added, the focus moves to its first point and the button goes away', async ({ page }) => {
  const { backend } = await openList(page, ['recruitment'], manyPoints(21));
  await expect(page.getByRole('rowheader')).toHaveCount(20);

  await page.getByRole('button', { name: 'Cargar más' }).click();

  await expect(page.getByRole('rowheader')).toHaveCount(21);
  await expect(page.locator('.points-admin__name').filter({ hasText: 'Punto 21' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Cargar más' })).toHaveCount(0);
  expect(backend.calls.filter((call) => call.path === '/api/v1/donation-points')).toHaveLength(2);
});

test('empty: says there are no open points and offers to create one', async ({ page }) => {
  await openList(page, ['recruitment'], []);

  await expect(page.getByText('Aún no hay puntos de donación abiertos.')).toBeVisible();
  await expect(page.getByText('Crea el primero con «Nuevo punto».')).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);
  await expectNoSeriousA11yViolations(page);
});

test('error: a busy service offers to retry and the points appear when it recovers', async ({ page }) => {
  const backend = await mockBackend(page, ['recruitment']);
  backend.managePoints();
  // The first read and its automatic retry fail.
  backend.failPoints(503, 2);
  await page.goto('/staff/points');

  await expect(page.getByRole('alert')).toContainText('El servicio está ocupado', { timeout: 10_000 });
  await expectNoSeriousA11yViolations(page);
  await page.getByRole('button', { name: 'Reintentar' }).click();

  await expect(page.getByRole('rowheader', { name: /Cruz Roja Quito/ })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('an expired session asks to sign in again', async ({ page }) => {
  const backend = await mockBackend(page, ['recruitment']);
  backend.managePoints();
  backend.failPoints(401);
  await page.goto('/staff/points');

  await expect(page.getByRole('alert')).toContainText('Tu sesión expiró');
  await expect(page.getByRole('button', { name: 'Ingresar de nuevo' })).toBeVisible();
});

test('guards: a donor and the other staff roles cannot open the screen, and nothing is requested', async ({ page }) => {
  for (const roles of [['donor'], ['donor', 'logistics'], ['hospital'], ['auditor']]) {
    await page.unrouteAll();
    const backend = await mockBackend(page, roles);
    backend.managePoints();
    await page.goto('/staff/points');

    await expect(page.getByRole('heading', { level: 1, name: 'Acceso no autorizado' }), roles.join()).toBeVisible();
    await expect(h1(page)).toHaveCount(0);
    expect(backend.calls.filter((call) => call.path.startsWith('/api/v1/donation-points')), roles.join()).toHaveLength(0);
  }
});

for (const width of [320, 360, 768, 1024, 1440]) {
  test(`layout: no horizontal scroll at ${width} px, ${width >= 960 ? 'a table' : 'cards'}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openList(page, ['recruitment'], [POINT_FIXED, POINT_TEMPORARY, POINT_NO_SLOTS, POINT_SECOND_PAGE]);

    await expect(page.getByRole('link', { name: 'Editar Cruz Roja Quito' })).toBeVisible();
    expect(await noHorizontalScroll(page)).toBe(true);
    await expect(page.getByRole('table')).toHaveCount(width >= 960 ? 1 : 0);
    await expect(page.getByRole('article')).toHaveCount(width >= 960 ? 0 : 4);
    // A table that fits does not scroll by itself either.
    if (width >= 960) {
      expect(await page.locator('.ui-table-wrap').evaluate((wrap) => wrap.scrollWidth <= wrap.clientWidth)).toBe(true);
    }
  });
}

for (const width of [360, 1440]) {
  test(`targets: the buttons and links of the list are at least 44 px high at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openList(page);

    const small = await page.locator('main .ui-button').evaluateAll((buttons) =>
      buttons.map((button) => ({ text: button.textContent, ...button.getBoundingClientRect().toJSON() })).filter((box) => box.height < 44 || box.width < 44),
    );

    expect(small).toEqual([]);
  });
}

for (const theme of ['Claro', 'Oscuro']) {
  test(`a11y: the list has no serious violations in the ${theme} theme, as a table and as cards`, async ({ page }) => {
    await openList(page);
    await page.getByLabel('Tema').selectOption({ label: theme });
    await expectNoSeriousA11yViolations(page);

    await page.setViewportSize({ width: 360, height: 800 });
    await expect(page.getByRole('article').first()).toBeVisible();
    await expectNoSeriousA11yViolations(page);
  });
}

test('keyboard: the way to a new point and to the edit of a point is reachable with Tab', async ({ page }) => {
  await openList(page);

  const newPoint = page.getByRole('link', { name: 'Nuevo punto' });
  for (let presses = 0; presses < 30; presses += 1) {
    if (await newPoint.evaluate((element) => element === document.activeElement)) break;
    await page.keyboard.press('Tab');
  }
  await expect(newPoint).toBeFocused();

  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Editar Cruz Roja Quito' })).toBeFocused();
});
