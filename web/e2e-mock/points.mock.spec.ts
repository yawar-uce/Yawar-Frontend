import { POINT_FIXED, POINT_SECOND_PAGE, POINTS_PAGE_EMPTY, POINTS_PAGE_ONLY } from '@yawar/shared/testing';
import { expect, test, type Page } from '@playwright/test';
import { expectNoSeriousA11yViolations } from './a11y';
import { mockBackend } from './mockBackend';

// The donation points screen (HU-06, YAW-238) with the API simulated by mockBackend. The payloads are the canonical fixtures
// of @yawar/shared/testing, which shared/src/appointments.contract.test.ts validates against the OpenAPI snapshot of
// ms-appointments (contracts/). Booking is the next task (YAW-239): nothing here reserves.
const h1 = (page: Page) => page.getByRole('heading', { level: 1, name: 'Puntos de donación' });
const card = (page: Page, name: string) => page.getByRole('article', { name });
const noHorizontalScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

async function openFromDashboard(page: Page, roles: string[] = ['donor']) {
  const backend = await mockBackend(page, roles);
  await page.goto('/donor');
  await expect(page.getByRole('heading', { level: 1, name: 'Portal del donante' })).toBeVisible();
  await page.getByRole('link', { name: 'Puntos de donación', exact: true }).click();
  await expect(page).toHaveURL(/\/donor\/points$/);
  return backend;
}

async function openDirect(page: Page, roles: string[] = ['donor']) {
  const backend = await mockBackend(page, roles);
  await page.goto('/donor/points');
  await expect(h1(page)).toBeVisible();
  return backend;
}

test('the dashboard card opens the points: schedule, slots by Ecuador day and the focus on the title', async ({ page }) => {
  const backend = await openFromDashboard(page);

  await expect(h1(page)).toBeFocused();
  await expect(card(page, 'Cruz Roja Quito')).toBeVisible();
  const fixed = card(page, 'Cruz Roja Quito');
  await expect(fixed.getByText('Fijo')).toBeVisible();
  await expect(fixed.getByText('Av. Colombia y Elia Liut, Quito')).toBeVisible();
  await expect(fixed.getByText('lunes a jueves')).toBeVisible();
  await expect(fixed.getByText('08:00 a 12:00, 14:00 a 20:00')).toBeVisible();
  await expect(fixed.getByText('lunes 14 de diciembre')).toBeVisible();
  await expect(fixed.getByText('08:00: 3 cupos', { exact: false })).toBeVisible();

  // The slots at 19:00 and 19:30 are already the 19th in UTC: they stay under Friday the 18th in Ecuador.
  const friday = fixed.getByText('viernes 18 de diciembre').locator('xpath=following-sibling::ul[1]');
  await expect(friday.getByRole('listitem')).toHaveText(['18:30: 2 cupos', '19:00: 4 cupos', '19:30: 1 cupo']);

  const temporary = card(page, 'Jornada Universidad Central');
  await expect(temporary.getByText('Temporal')).toBeVisible();
  await expect(temporary.getByText('Del 14 de diciembre de 2026 al 18 de diciembre de 2026')).toBeVisible();
  await expect(card(page, 'Hospital Eugenio Espejo').getByText('Sin cupos en los próximos días.')).toBeVisible();

  // Nothing books yet.
  await expect(page.getByRole('button', { name: /reservar/i })).toHaveCount(0);
  await expect(page.getByText('Pronto podrás reservar desde aquí.')).toBeVisible();

  const read = backend.calls.filter((call) => call.path === '/api/v1/donation-points');
  expect(read).toHaveLength(1);
  expect(read[0].authorization).toMatch(/^Bearer /);
});

test('the hours are Ecuador time even when the device is in Tokyo', async ({ browser }) => {
  const context = await browser.newContext({ timezoneId: 'Asia/Tokyo', baseURL: 'http://localhost:5173' });
  const page = await context.newPage();
  await openDirect(page);

  const friday = card(page, 'Cruz Roja Quito').getByText('viernes 18 de diciembre').locator('xpath=following-sibling::ul[1]');
  await expect(friday.getByRole('listitem')).toHaveText(['18:30: 2 cupos', '19:00: 4 cupos', '19:30: 1 cupo']);
  await context.close();
});

test('load more: the next page is added, the focus moves to its first point and the button goes away', async ({ page }) => {
  const backend = await openDirect(page);
  await expect(page.getByRole('article')).toHaveCount(3);
  await expect(page.getByText(POINT_SECOND_PAGE.name)).toHaveCount(0);

  await page.getByRole('button', { name: 'Cargar más' }).click();

  await expect(page.getByRole('article')).toHaveCount(4);
  await expect(page.getByRole('heading', { level: 2, name: POINT_SECOND_PAGE.name })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Cargar más' })).toHaveCount(0);
  const pages = backend.calls.filter((call) => call.path === '/api/v1/donation-points');
  expect(pages).toHaveLength(2);
});

test('empty: says there are no open points', async ({ page }) => {
  const backend = await mockBackend(page);
  backend.servePoints([POINTS_PAGE_EMPTY]);
  await page.goto('/donor/points');

  await expect(page.getByText('Aún no hay puntos de donación abiertos.')).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(0);
  await expectNoSeriousA11yViolations(page);
});

test('error: a busy service offers to retry and the points appear when it recovers', async ({ page }) => {
  const backend = await mockBackend(page);
  backend.servePoints([POINTS_PAGE_ONLY]);
  // The first read and its automatic retry fail.
  backend.failPoints(503, 2);
  await page.goto('/donor/points');

  await expect(page.getByRole('alert')).toContainText('El servicio está ocupado', { timeout: 10_000 });
  await expectNoSeriousA11yViolations(page);
  await page.getByRole('button', { name: 'Reintentar' }).click();

  await expect(card(page, 'Cruz Roja Quito')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('an expired session asks to sign in again', async ({ page }) => {
  const backend = await mockBackend(page);
  backend.failPoints(401, 1);
  await page.goto('/donor/points');

  await expect(page.getByRole('alert')).toContainText('Tu sesión expiró');
  await expect(page.getByRole('button', { name: 'Ingresar de nuevo' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
});

test('degraded data: shows how old it is', async ({ page }) => {
  const backend = await mockBackend(page);
  backend.pointsDataAge(42);
  await page.goto('/donor/points');

  await expect(page.getByText('Actualizado hace 42 s.')).toBeVisible();
});

test('staff may read the points too, and go back to their own portal', async ({ page }) => {
  await openDirect(page, ['recruitment']);

  await expect(card(page, 'Cruz Roja Quito')).toBeVisible();
  await page.getByRole('link', { name: 'Volver al portal del personal' }).click();
  await expect(page).toHaveURL(/\/staff$/);
});

test('keyboard only: Enter on the card opens the screen; Tab reaches the links and "Cargar más"; Enter loads the page', async ({ page }) => {
  await mockBackend(page);
  await page.goto('/donor');
  await expect(page.getByRole('heading', { level: 1, name: 'Portal del donante' })).toBeVisible();
  await page.getByRole('button', { name: 'Más tarde' }).click();

  const link = page.getByRole('link', { name: 'Puntos de donación', exact: true });
  for (let presses = 0; presses < 30; presses += 1) {
    if (await link.evaluate((element) => element === document.activeElement)) break;
    await page.keyboard.press('Tab');
  }
  await expect(link).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(h1(page)).toBeFocused();
  await expect(card(page, 'Cruz Roja Quito')).toBeVisible();

  const more = page.getByRole('button', { name: 'Cargar más' });
  const stops: string[] = [];
  for (let presses = 0; presses < 20; presses += 1) {
    await page.keyboard.press('Tab');
    stops.push(await page.evaluate(() => document.activeElement?.textContent?.trim().slice(0, 40) ?? ''));
    if (await more.evaluate((element) => element === document.activeElement)) break;
  }
  await expect(more).toBeFocused();
  // The back link, then the "Cómo llegar" link of each point, in page order, and no dead stop in between.
  expect(stops[0]).toBe('Volver al portal del donante');
  expect(stops.filter((stop) => stop.startsWith('Cómo llegar'))).toHaveLength(3);

  // The focus ring is visible on the button.
  const outline = await more.evaluate((element) => ({ style: getComputedStyle(element).outlineStyle, width: parseFloat(getComputedStyle(element).outlineWidth) }));
  expect(outline.style).toBe('solid');
  expect(outline.width).toBeGreaterThanOrEqual(2);

  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 2, name: POINT_SECOND_PAGE.name })).toBeFocused();
});

test('the "Cómo llegar" link is a plain https link to OpenStreetMap, safe and announced as a new tab', async ({ page }) => {
  await openDirect(page);

  const link = card(page, POINT_FIXED.name).getByRole('link', { name: /^Cómo llegar a Cruz Roja Quito/ });

  await expect(link).toHaveAttribute('href', 'https://www.openstreetmap.org/?mlat=-0.2102&mlon=-78.5043#map=17/-0.2102/-78.5043');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(link).toContainText('abre OpenStreetMap en una pestaña nueva');
});

for (const theme of ['Claro', 'Oscuro']) {
  test(`a11y: no serious violations in the ${theme} theme, with the points and after loading more`, async ({ page }) => {
    await openDirect(page);
    await page.getByLabel('Tema').selectOption({ label: theme });
    await expect(card(page, 'Cruz Roja Quito')).toBeVisible();
    await expectNoSeriousA11yViolations(page);

    await page.getByRole('button', { name: 'Cargar más' }).click();
    await expect(page.getByRole('article')).toHaveCount(4);
    await expectNoSeriousA11yViolations(page);
  });
}

test('layout: no horizontal scroll at 360 px and 1440 px, and the buttons are at least 44 px tall', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await openDirect(page);
  await expect(card(page, 'Cruz Roja Quito')).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);

  for (const link of await card(page, 'Cruz Roja Quito').getByRole('link', { name: /^Cómo llegar/ }).all()) {
    expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  }
  expect((await page.getByRole('button', { name: 'Cargar más' }).boundingBox())?.height).toBeGreaterThanOrEqual(44);

  await page.getByRole('button', { name: 'Cargar más' }).click();
  await expect(page.getByRole('article')).toHaveCount(4);
  expect(await noHorizontalScroll(page)).toBe(true);

  await page.setViewportSize({ width: 1440, height: 900 });
  expect(await noHorizontalScroll(page)).toBe(true);
});

test('the error button is at least 44 px tall', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const backend = await mockBackend(page);
  backend.failPoints(503, 2);
  await page.goto('/donor/points');

  const retry = page.getByRole('button', { name: 'Reintentar' });
  await expect(retry).toBeVisible({ timeout: 10_000 });
  expect((await retry.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  expect(await noHorizontalScroll(page)).toBe(true);
});
