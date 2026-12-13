import { POINT_FIXED, POINT_SECOND_PAGE, POINTS_PAGE_EMPTY, POINTS_PAGE_ONLY, PROBLEM_INVALID_REQUEST } from '@yawar/shared/testing';
import { expect, type Locator, type Page } from '@playwright/test';
import { test } from './fixtures';
import { chooseTheme } from './themeToggle';
import { expectNoSeriousA11yViolations } from './a11y';
import { mockBackend } from './mockBackend';

// The donation points screen (HU-06, YAW-238) with the API simulated by mockBackend. The payloads are the canonical fixtures
// of @yawar/shared/testing, which shared/src/appointments.contract.test.ts validates against the OpenAPI snapshot of
// ms-appointments (contracts/). Reading only: what booking does is in appointments.mock.spec.ts (YAW-239).
const h1 = (page: Page) => page.getByRole('heading', { level: 1, name: 'Puntos de donación' });
const card = (page: Page, name: string) => page.getByRole('article', { name });
const names = (buttons: Locator) => buttons.evaluateAll((elements) => elements.map((element) => element.getAttribute('aria-label')));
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
  await expect(fixed.getByText('Lunes a jueves', { exact: true })).toBeVisible();
  await expect(fixed.getByText('08:00 a 12:00, 14:00 a 20:00')).toBeVisible();
  await expect(fixed.getByText('Lunes 14 de diciembre', { exact: true })).toBeVisible();
  await expect(fixed.getByRole('button', { name: 'Reservar el lunes 14 de diciembre a las 08:00, 3 cupos' })).toBeVisible();

  // The slots at 19:00 and 19:30 are already the 19th in UTC: they stay under Friday the 18th in Ecuador.
  const friday = fixed.getByText('Viernes 18 de diciembre', { exact: true }).locator('xpath=following-sibling::ul[1]');
  expect(await names(friday.getByRole('button'))).toEqual([
    'Reservar el viernes 18 de diciembre a las 18:30, 2 cupos',
    'Reservar el viernes 18 de diciembre a las 19:00, 4 cupos',
    'Reservar el viernes 18 de diciembre a las 19:30, 1 cupo',
  ]);

  const temporary = card(page, 'Jornada Universidad Central');
  await expect(temporary.getByText('Temporal')).toBeVisible();
  await expect(temporary.getByText('Del 14 de diciembre de 2026 al 18 de diciembre de 2026')).toBeVisible();
  await expect(card(page, 'Hospital Eugenio Espejo').getByText('Sin cupos en los próximos días.')).toBeVisible();

  // A donor gets a button for each free slot, and the screen no longer promises booking for later.
  await expect(page.getByRole('button', { name: /^Reservar el / })).toHaveCount(6);
  await expect(page.getByText('Pronto podrás reservar desde aquí.')).toHaveCount(0);
  await expect(page.getByText('Elige un horario para reservar tu cita.')).toBeVisible();

  const read = backend.calls.filter((call) => call.path === '/api/v1/donation-points');
  expect(read).toHaveLength(1);
  expect(read[0].authorization).toMatch(/^Bearer /);
});

test.describe('a device in Tokyo', () => {
  test.use({ timezoneId: 'Asia/Tokyo' });

  test('the hours are Ecuador time', async ({ page }) => {
    await openDirect(page);

    const friday = card(page, 'Cruz Roja Quito').getByText('Viernes 18 de diciembre', { exact: true }).locator('xpath=following-sibling::ul[1]');
    expect(await names(friday.getByRole('button'))).toEqual([
      'Reservar el viernes 18 de diciembre a las 18:30, 2 cupos',
      'Reservar el viernes 18 de diciembre a las 19:00, 4 cupos',
      'Reservar el viernes 18 de diciembre a las 19:30, 1 cupo',
    ]);
    expect(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)).toBe('Asia/Tokyo');
  });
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

test('staff may read the points too, with no promise of booking, and go back to their own portal', async ({ page }) => {
  await openDirect(page, ['recruitment']);

  await expect(card(page, 'Cruz Roja Quito')).toBeVisible();
  await expect(page.getByText('Los horarios son hora de Ecuador.')).toBeVisible();
  await expect(page.getByText('Pronto podrás reservar')).toHaveCount(0);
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
  // The back link, then the "Ver en el mapa" link of each point, in page order, and no dead stop in between.
  expect(stops[0]).toBe('Volver al portal del donante');
  expect(stops.filter((stop) => stop.startsWith('Ver en el mapa'))).toHaveLength(3);

  // The focus ring is visible on the button.
  const outline = await more.evaluate((element) => ({ style: getComputedStyle(element).outlineStyle, width: parseFloat(getComputedStyle(element).outlineWidth) }));
  expect(outline.style).toBe('solid');
  expect(outline.width).toBeGreaterThanOrEqual(2);

  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 2, name: POINT_SECOND_PAGE.name })).toBeFocused();
});

test('the "Ver en el mapa" link is a plain https link to OpenStreetMap, safe and announced as a new tab', async ({ page }) => {
  await openDirect(page);

  const link = card(page, POINT_FIXED.name).getByRole('link', { name: /^Ver en el mapa de Cruz Roja Quito/ });

  await expect(link).toHaveAttribute('href', 'https://www.openstreetmap.org/?mlat=-0.2102&mlon=-78.5043#map=17/-0.2102/-78.5043');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(link).toContainText('abre OpenStreetMap en una pestaña nueva');
});

for (const theme of ['Claro', 'Oscuro']) {
  test(`a11y: no serious violations in the ${theme} theme, with the points and after loading more`, async ({ page }) => {
    await openDirect(page);
    await chooseTheme(page, theme);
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

  for (const link of await card(page, 'Cruz Roja Quito').getByRole('link', { name: /^Ver en el mapa/ }).all()) {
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

// WCAG 1.4.10 Reflow: at 320 CSS px (a 1280 px screen at 400 % zoom) the content needs no horizontal scroll.
test('reflow: no horizontal scroll at 320 px, with the points and after loading more', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openDirect(page);
  await expect(card(page, 'Cruz Roja Quito')).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);

  await page.getByRole('button', { name: 'Cargar más' }).click();
  await expect(page.getByRole('article')).toHaveCount(4);
  expect(await noHorizontalScroll(page)).toBe(true);

  // Every point and heading stays inside the viewport.
  const outside = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('article, h1, h2, h3, dd, dt')].filter((element) => element.getBoundingClientRect().right > window.innerWidth + 1).length,
  );
  expect(outside).toBe(0);
});

// WCAG 1.4.12 Text spacing: with the spacing the criterion names (line height 1.5, paragraphs 2 times the font size, letters
// 0.12 em, words 0.16 em) nothing of the points page is clipped or overlaps, and the headings are fully visible.
test('text spacing: the points list stays readable with the spacing of WCAG 1.4.12', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await openDirect(page);
  await expect(card(page, 'Cruz Roja Quito')).toBeVisible();
  await page.addStyleTag({
    content: '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }',
  });

  expect(await noHorizontalScroll(page)).toBe(true);
  await expect(h1(page)).toBeVisible();
  for (const heading of await page.getByRole('heading').all()) await expect(heading).toBeVisible();

  const problems = await page.evaluate(() => {
    const found: string[] = [];
    const name = (element: Element) => `${element.tagName.toLowerCase()}.${element.className} "${(element.textContent ?? '').trim().slice(0, 30)}"`;
    for (const element of document.querySelectorAll<HTMLElement>('.points-page, .points-page *')) {
      if (element.closest('.visually-hidden')) continue;
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      // Text that does not fit its box is clipped when the box hides its overflow.
      const hides = ['overflowX', 'overflowY'].some((axis) => (style as unknown as Record<string, string>)[axis] !== 'visible');
      if (hides && (element.scrollWidth > element.clientWidth + 1 || element.scrollHeight > element.clientHeight + 1)) found.push(`clipped: ${name(element)}`);
      // Text never leaves the viewport to the right.
      if (element.getBoundingClientRect().right > window.innerWidth + 1 && element.textContent?.trim()) found.push(`outside: ${name(element)}`);
    }
    // The blocks of each point follow each other without overlap.
    for (const article of document.querySelectorAll('article')) {
      const blocks = [...article.querySelectorAll<HTMLElement>(':scope > * > *')].filter((block) => block.getBoundingClientRect().height > 0);
      blocks.slice(1).forEach((block, index) => {
        if (block.getBoundingClientRect().top < blocks[index].getBoundingClientRect().bottom - 1) found.push(`overlap: ${name(block)}`);
      });
    }
    // The points do not overlap each other.
    const cards = [...document.querySelectorAll('.points-list > li')].map((item) => item.getBoundingClientRect());
    cards.slice(1).forEach((rect, index) => {
      if (rect.top < cards[index].bottom - 1) found.push(`overlap of points ${index} and ${index + 1}`);
    });
    return found;
  });
  expect(problems).toEqual([]);
});

test('the simulated API answers like the gateway: it reads page and size and rejects a size outside 1 to 50 with invalid-request', async ({ page }) => {
  await openDirect(page);

  const read = (query: string) =>
    page.evaluate(async (search) => {
      const response = await fetch(`http://localhost:8000/api/v1/donation-points?${search}`, { headers: { Authorization: 'Bearer e2e' } });
      return { status: response.status, type: response.headers.get('Content-Type'), body: (await response.json()) as Record<string, unknown> };
    }, query);

  const cut = await read('page=1&size=2');
  expect(cut).toMatchObject({ status: 200, body: { page: 1, size: 2, hasNext: false } });
  expect((cut.body.items as unknown[]).length).toBe(2);

  for (const [query, fields] of [['page=0&size=51', ['size']], ['page=0&size=0', ['size']], ['page=-1&size=20', ['page']], ['page=0&size=abc', ['size']]] as const) {
    const rejected = await read(query);
    expect(rejected.status, query).toBe(400);
    expect(rejected.type).toContain('application/problem+json');
    expect(rejected.body, query).toEqual({ ...PROBLEM_INVALID_REQUEST, fields });
  }
});

test('error: an invalid-request answer shows the generic message, with no retry', async ({ page }) => {
  const backend = await mockBackend(page);
  backend.failPoints(400, 1);
  await page.goto('/donor/points');

  await expect(page.getByRole('alert')).toContainText('No pudimos cargar los puntos de donación');
  await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
  await expect(page.getByText(PROBLEM_INVALID_REQUEST.detail!)).toHaveCount(0);
  await expectNoSeriousA11yViolations(page);
  expect(backend.calls.filter((call) => call.path === '/api/v1/donation-points')).toHaveLength(1);
});
