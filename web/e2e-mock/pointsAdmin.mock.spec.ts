import { POINT_FIXED, POINT_NO_SLOTS, POINT_SECOND_PAGE, POINT_TEMPORARY } from '@yawar/shared/testing';
import type { PointResponse } from '@yawar/shared';
import { expect, type Page } from '@playwright/test';
import { test } from './fixtures';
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

    // The buttons of the closed dialog are in the page but not drawn (no box): only what is drawn counts.
    const small = await page.locator('main .ui-button').evaluateAll((buttons) =>
      buttons
        .map((button) => ({ text: button.textContent, ...button.getBoundingClientRect().toJSON() }))
        .filter((box) => box.height > 0 && (box.height < 44 || box.width < 44)),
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

// ---------------------------------------------------------------------------------------------------------------------
// Create and edit (the form)
// ---------------------------------------------------------------------------------------------------------------------
const formH1 = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const row = (page: Page, name: string) =>
  page.getByRole('row').filter({ has: page.getByRole('rowheader', { name: new RegExp(name) }) });

async function openForm(page: Page, path: string, roles: string[] = ['recruitment'], initial?: PointResponse[]) {
  const backend = await mockBackend(page, roles);
  const points = backend.managePoints(initial);
  await page.goto(path);
  return { backend, points };
}

/** Tabs until `target` has the focus: the way a keyboard user reaches a control. */
async function tabTo(page: Page, target: ReturnType<Page['locator']>, limit = 60) {
  for (let presses = 0; presses < limit; presses += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  await expect(target).toBeFocused();
}

async function fillBasics(page: Page, name = 'Cruz Roja Cuenca') {
  await page.getByLabel(/Nombre del punto/).fill(name);
  await page.getByLabel(/Dirección/).fill('Av. Loja y Remigio Crespo, Cuenca');
  await page.getByLabel(/Latitud/).fill('-2.9001');
  await page.getByLabel(/Longitud/).fill('-79.0059');
}

test('create: a new point appears in the list with a notice, and in the donor screen', async ({ page }) => {
  const { backend, points } = await openForm(page, '/staff/points');
  await expect(h1(page)).toBeVisible();

  await page.getByRole('link', { name: 'Nuevo punto' }).click();
  await expect(formH1(page, 'Nuevo punto')).toBeFocused();
  await fillBasics(page);
  await page.getByRole('button', { name: 'Crear punto' }).click();

  await expect(page).toHaveURL(/\/staff\/points$/);
  await expect(page.getByRole('status').first()).toContainText('Punto creado. Ya aparece en la lista', { timeout: 5000 });
  await expect(row(page, 'Cruz Roja Cuenca')).toContainText('Fijo');
  await expect(row(page, 'Cruz Roja Cuenca')).toContainText('Lunes: 08:00 a 12:00');
  const post = backend.calls.find((call) => call.method === 'POST');
  expect(post?.path).toBe('/api/v1/donation-points');
  expect(post?.ifMatch).toBeUndefined();
  expect(post?.body).toMatchObject({ name: 'Cruz Roja Cuenca', type: 'FIXED', lat: -2.9001, lon: -79.0059 });
  expect(points.all().map((point) => point.name)).toContain('Cruz Roja Cuenca');

  // The donor screen reads the same API: the point is there.
  await page.goto('/donor/points');
  await expect(page.getByRole('article', { name: 'Cruz Roja Cuenca' })).toBeVisible();
});

test('create a temporary drive with its dates', async ({ page }) => {
  const { backend } = await openForm(page, '/staff/points/new');
  await fillBasics(page, 'Jornada Colegio Mejía');
  await page.getByRole('radio', { name: /Temporal/ }).check();
  await page.getByLabel(/Primer día/).fill('2099-03-02');
  await page.getByLabel(/Último día/).fill('2099-03-06');

  await page.getByRole('button', { name: 'Crear punto' }).click();

  await expect(row(page, 'Jornada Colegio Mejía')).toContainText('Del 2 de marzo de 2099 al 6 de marzo de 2099');
  expect(backend.calls.find((call) => call.method === 'POST')?.body).toMatchObject({ type: 'TEMPORARY', validFrom: '2099-03-02', validTo: '2099-03-06' });
});

test('create with the keyboard only, adding and removing a schedule row', async ({ page }) => {
  await openForm(page, '/staff/points/new');
  await page.getByLabel(/Nombre del punto/).focus();

  await page.keyboard.type('Punto Teclado');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Calle sin ratón 1');
  // The type is one tab stop (the checked radio); the arrow keys choose in the group.
  await page.keyboard.press('Tab');
  await expect(page.getByRole('radio', { name: /Fijo/ })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('radio', { name: /Temporal/ })).toBeChecked();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('radio', { name: /Fijo/ })).toBeChecked();
  await page.keyboard.press('Tab');
  await page.keyboard.type('-0.18');
  await page.keyboard.press('Tab');
  await page.keyboard.type('-78.48');

  await tabTo(page, page.getByRole('button', { name: 'Agregar horario' }));
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Día del horario 2')).toBeFocused();
  // The time fields have a tab stop per part (hours, minutes), as the browser makes them.
  await tabTo(page, page.getByRole('button', { name: 'Quitar horario 2' }));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('group', { name: /Horario \d/ })).toHaveCount(1);
  await expect(page.getByLabel('Día del horario 1')).toBeFocused();

  await tabTo(page, page.getByRole('button', { name: 'Crear punto' }));
  await page.keyboard.press('Enter');

  await expect(row(page, 'Punto Teclado')).toBeVisible();
});

test('edit: the form is filled, the type cannot be changed, the save carries If-Match and the list shows the change', async ({ page }) => {
  const { backend, points } = await openForm(page, '/staff/points');

  await page.getByRole('link', { name: 'Editar Cruz Roja Quito' }).click();

  await expect(formH1(page, 'Editar punto')).toBeFocused();
  await expect(page.getByLabel(/Nombre del punto/)).toHaveValue('Cruz Roja Quito');
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expect(page.getByText(/El tipo no se puede cambiar/)).toBeVisible();
  await expect(page.getByRole('group', { name: /Horario \d/ })).toHaveCount(7);
  await page.getByLabel(/Nombre del punto/).fill('Cruz Roja Quito Norte');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();

  await expect(row(page, 'Cruz Roja Quito Norte')).toBeVisible();
  await expect(page.getByRole('status').first()).toContainText('Cambios guardados.', { timeout: 5000 });
  const put = backend.calls.find((call) => call.method === 'PUT');
  expect(put?.ifMatch).toBe('"0"');
  expect(Object.keys(put?.body as object)).not.toContain('type');
  expect(points.etagOf(POINT_FIXED.id)).toBe('"1"');
});

test('edit: a stale ETag answers 412, what was typed stays, and the user can load the current version', async ({ page }) => {
  const { backend, points } = await openForm(page, `/staff/points/${POINT_FIXED.id}/edit`);
  await expect(page.getByLabel(/Nombre del punto/)).toHaveValue('Cruz Roja Quito');
  await page.getByLabel(/Nombre del punto/).fill('Mi nombre');
  points.editElsewhere(POINT_FIXED.id, { name: 'Nombre de otra persona' });

  await page.getByRole('button', { name: 'Guardar cambios' }).click();

  const alert = page.getByRole('alert');
  await expect(alert).toContainText('Otra persona modificó este punto mientras lo editabas. No se guardó nada.');
  await expect(alert).toContainText('Tus cambios siguen en el formulario, sin guardar: puedes copiarlos desde ahí.');
  await expect(page.getByLabel(/Nombre del punto/)).toHaveValue('Mi nombre');
  expect(backend.calls.filter((call) => call.method === 'PUT').map((call) => call.ifMatch)).toEqual(['"0"']);
  // Overwriting the other person's edit is not offered, and neither is loading without saying that it discards.
  await expect(page.getByRole('button', { name: /de todos modos/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Cargar la versión actual', exact: true })).toHaveCount(0);
  await expectNoSeriousA11yViolations(page);

  await page.getByRole('button', { name: 'Descartar mis cambios y cargar la versión actual' }).click();

  await expect(page.getByLabel(/Nombre del punto/)).toHaveValue('Nombre de otra persona');
  await expect(page.getByText('Cargamos la versión actual del punto.')).toBeVisible();
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(row(page, 'Nombre de otra persona')).toBeVisible();
  expect(backend.calls.filter((call) => call.method === 'PUT').map((call) => call.ifMatch)).toEqual(['"0"', '"1"']);
});

test('edit: after a 412 saving again never overwrites the other person: the same ETag is refused again', async ({ page }) => {
  const { backend, points } = await openForm(page, `/staff/points/${POINT_FIXED.id}/edit`);
  await page.getByLabel(/Nombre del punto/).fill('Mi nombre');
  points.editElsewhere(POINT_FIXED.id, { address: 'Dirección de otra persona' });
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByRole('alert')).toContainText('Otra persona modificó');

  await page.getByRole('button', { name: 'Guardar cambios' }).click();

  await expect(page.getByRole('alert')).toContainText('Otra persona modificó');
  await expect(page.getByLabel(/Nombre del punto/)).toHaveValue('Mi nombre');
  expect(backend.calls.filter((call) => call.method === 'PUT').map((call) => call.ifMatch)).toEqual(['"0"', '"0"']);
  expect(points.all().find((point) => point.id === POINT_FIXED.id)).toMatchObject({ name: 'Cruz Roja Quito', address: 'Dirección de otra persona' });
});

test('the other answers of a save: 409 repeat, 422 with the detail, 403, and a 503', async ({ page }) => {
  const { points } = await openForm(page, `/staff/points/${POINT_FIXED.id}/edit`);
  await expect(page.getByLabel(/Nombre del punto/)).toHaveValue('Cruz Roja Quito');
  const save = page.getByRole('button', { name: 'Guardar cambios' });

  const backendCalls = async (status: 409 | 422 | 403 | 503, text: string) => {
    points.failNextSave(status);
    await save.click();
    await expect(page.getByRole('alert')).toContainText(text, { timeout: 10_000 });
  };

  await backendCalls(409, 'El punto se estaba modificando al mismo tiempo. No se guardó nada: vuelve a pulsar Guardar.');
  await expect(page.getByLabel(/Nombre del punto/)).toHaveValue('Cruz Roja Quito');
  await backendCalls(422, 'La fecha final de la jornada ya pasó.');
  await expect(page.getByRole('alert')).not.toContainText('validTo is before today');
  await backendCalls(403, 'Tu cuenta no tiene permiso para guardar puntos de donación.');
  await backendCalls(503, 'No pudimos guardar el punto.');

  // The service is back: the same form saves.
  await page.getByRole('button', { name: 'Guardar de nuevo' }).click();
  await expect(page).toHaveURL(/\/staff\/points$/);
});

test('an edit whose answer is lost can be saved again: the PUT carries If-Match, so a second one is safe', async ({ page }) => {
  const { backend, points } = await openForm(page, `/staff/points/${POINT_FIXED.id}/edit`);
  await expect(page.getByLabel(/Nombre del punto/)).toHaveValue('Cruz Roja Quito');
  await page.getByLabel(/Nombre del punto/).fill('Cruz Roja Quito Norte');
  points.loseNextAnswer();

  await page.getByRole('button', { name: 'Guardar cambios' }).click();

  await expect(page.getByRole('alert')).toContainText('No pudimos guardar el punto.');
  await expect(page.getByRole('alert')).not.toContainText('Puede que el punto se haya creado');
  // The first PUT was applied: the same ETag is now stale, so the retry is refused and nothing is saved twice.
  await page.getByRole('button', { name: 'Guardar de nuevo' }).click();
  await expect(page.getByRole('alert')).toContainText('Otra persona modificó este punto');
  expect(backend.calls.filter((call) => call.method === 'PUT').map((call) => call.ifMatch)).toEqual(['"0"', '"0"']);
  expect(points.all().filter((point) => point.name === 'Cruz Roja Quito Norte')).toHaveLength(1);
});

test('create: when the answer is lost the point may exist, so the user is sent to the list before trying again', async ({ page }) => {
  const { backend, points } = await openForm(page, '/staff/points/new');
  await fillBasics(page, 'Punto de Prueba Red');
  points.loseNextAnswer();

  await page.getByRole('button', { name: 'Crear punto' }).click();

  const alert = page.getByRole('alert');
  await expect(alert).toContainText('Puede que el punto se haya creado. Revisa la lista antes de volver a intentarlo.');
  await expect(page.getByRole('button', { name: 'Guardar de nuevo' })).toHaveCount(0);
  await expect(page.getByLabel(/Nombre del punto/)).toHaveValue('Punto de Prueba Red');
  await expectNoSeriousA11yViolations(page);
  // The point is there: it was created and only the answer was lost.
  expect(points.all().filter((point) => point.name === 'Punto de Prueba Red')).toHaveLength(1);
  // The link opens the list in another tab, so what was typed is not lost; the form offers an explicit second attempt.
  const link = alert.getByRole('link', { name: /Ver la lista de puntos/ });
  await expect(link).toHaveAttribute('href', '/staff/points');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(page.getByRole('button', { name: 'Intentar de nuevo' })).toBeVisible();
  expect(backend.calls.filter((call) => call.method === 'POST')).toHaveLength(1);
  await page.goto('/staff/points');
  await expect(row(page, 'Punto de Prueba Red')).toBeVisible();
});

test('create: a 504 of the gateway gets the same warning as a dropped connection', async ({ page }) => {
  const { points } = await openForm(page, '/staff/points/new');
  await fillBasics(page);
  points.failNextSave(504);

  await page.getByRole('button', { name: 'Crear punto' }).click();

  await expect(page.getByRole('alert')).toContainText('Puede que el punto se haya creado.');
  await page.getByRole('button', { name: 'Intentar de nuevo' }).click();
  await expect(page).toHaveURL(/\/staff\/points$/);
  expect(points.all().filter((point) => point.name === 'Cruz Roja Cuenca')).toHaveLength(1);
});

test('the server refusing the schedules (400, field schedules) is shown on the control that adds a row', async ({ page }) => {
  const { points } = await openForm(page, '/staff/points/new');
  await fillBasics(page);
  points.failNextSave(400, ['schedules']);

  await page.getByRole('button', { name: 'Crear punto' }).click();

  const alert = page.getByRole('alert');
  await expect(alert).toContainText('El servidor no aceptó los horarios. Agrega al menos uno y revisa los demás.');
  await alert.getByRole('link', { name: /El servidor no aceptó los horarios/ }).click();
  await expect(page.getByRole('button', { name: 'Agregar horario' })).toBeFocused();
  await expectNoSeriousA11yViolations(page);
});

test('a stored point without windows cannot be saved until it gets one: nothing is sent', async ({ page }) => {
  const { backend } = await openForm(page, `/staff/points/${POINT_FIXED.id}/edit`, ['recruitment'], [{ ...POINT_FIXED, schedules: [] }]);
  await expect(page.getByLabel(/Nombre del punto/)).toHaveValue('Cruz Roja Quito');

  await page.getByRole('button', { name: 'Guardar cambios' }).click();

  await expect(page.getByRole('alert')).toContainText('Agrega al menos un horario.');
  expect(backend.calls.filter((call) => call.method === 'PUT')).toHaveLength(0);
  await page.getByRole('button', { name: 'Agregar horario' }).click();
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page).toHaveURL(/\/staff\/points$/);
  expect(backend.calls.filter((call) => call.method === 'PUT')).toHaveLength(1);
});

test('the only row of a new point has no Quitar, and the first row of several can be removed', async ({ page }) => {
  await openForm(page, '/staff/points/new');
  await expect(page.getByRole('button', { name: /^Quitar/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'Agregar horario' }).click();
  await expect(page.getByRole('button', { name: /^Quitar/ })).toHaveCount(2);
  await page.getByRole('button', { name: 'Quitar horario 1' }).click();

  await expect(page.getByRole('group', { name: /Horario \d/ })).toHaveCount(1);
  await expect(page.getByRole('button', { name: /^Quitar/ })).toHaveCount(0);
});

test('the simulated API answers like the service: 400 first, then a closed point, then If-Match, then the rules', async ({ page }) => {
  const closed = { ...POINT_NO_SLOTS, id: '3f1b6a52-8c1e-4d6f-9a57-0b6f6c1d2a99', status: 'CLOSED' as const };
  const { points } = await openForm(page, '/staff/points', ['recruitment'], [POINT_FIXED, POINT_TEMPORARY, closed]);
  const send = (init: { method: string; headers?: Record<string, string>; body: unknown }, id: string | '' = POINT_FIXED.id) =>
    page.evaluate(
      async ({ init, id }) => {
        const response = await fetch(`http://localhost:8000/api/v1/donation-points${id ? `/${id}` : ''}`, {
          method: init.method,
          headers: { Authorization: 'Bearer x', 'Content-Type': 'application/json', ...init.headers },
          body: JSON.stringify(init.body),
        });
        return { status: response.status, problem: response.headers.get('content-type')?.includes('json') ? await response.json() : null };
      },
      { init, id },
    );
  const window = { dayOfWeek: 'MONDAY', opens: '08:00:00', closes: '12:00:00', slotMinutes: 30, capacity: 4 };
  const body = { name: 'X', address: 'Y', lat: 0, lon: 0, schedules: [window] };
  const current = () => ({ 'If-Match': points.etagOf(POINT_FIXED.id)! });

  // If-Match: 428 without it, 412 when stale.
  expect((await send({ method: 'PUT', body })).status).toBe(428);
  expect((await send({ method: 'PUT', headers: { 'If-Match': '"7"' }, body })).status).toBe(412);

  // The body is checked before If-Match: an invalid one answers 400 whether or not the header is right.
  expect((await send({ method: 'PUT', body: { ...body, type: 'FIXED' } })).problem).toMatchObject({ status: 400, fields: ['type'] });
  expect((await send({ method: 'PUT', headers: { 'If-Match': '"7"' }, body: { ...body, schedules: [] } })).problem).toMatchObject({ status: 400, fields: ['schedules'] });
  expect((await send({ method: 'POST', body: { ...body, lat: 91, type: 'FIXED' } }, '')).problem).toMatchObject({ status: 400, fields: ['lat'] });

  // The service wants a window, with slotMinutes and capacity, although the snapshot lists them as optional.
  const bare = { dayOfWeek: 'MONDAY', opens: '08:00:00', closes: '12:00:00' };
  expect((await send({ method: 'POST', body: { ...body, type: 'FIXED', schedules: [] } }, '')).problem).toMatchObject({ status: 400, fields: ['schedules'] });
  expect((await send({ method: 'POST', body: { ...body, type: 'FIXED', schedules: [window, bare] } }, '')).problem).toMatchObject({
    status: 400,
    fields: ['schedules[1].capacity', 'schedules[1].slotMinutes'],
  });
  expect((await send({ method: 'PUT', headers: current(), body: { ...body, schedules: [bare] } })).problem).toMatchObject({ status: 400 });

  // A closed point: 422 point-closed before it looks at If-Match, but a valid body first; closing it again is 200.
  expect((await send({ method: 'PUT', headers: { 'If-Match': '"7"' }, body }, closed.id)).problem).toMatchObject({ status: 422, type: expect.stringContaining('point-closed') });
  expect((await send({ method: 'PUT', body }, closed.id)).problem).toMatchObject({ status: 422, type: expect.stringContaining('point-closed') });
  expect((await send({ method: 'PUT', body: { ...body, schedules: [] } }, closed.id)).problem).toMatchObject({ status: 400 });
  expect((await send({ method: 'PUT', headers: { 'If-Match': '"7"' }, body: { ...body, status: 'CLOSED' } }, closed.id)).status).toBe(200);

  // The business rules (422 invalid-point), by hand: dates of a FIXED point, drives, windows.
  const rule = async (changes: object, type: 'FIXED' | 'TEMPORARY' = 'FIXED') =>
    (await send({ method: 'POST', body: { ...body, type, ...changes } }, '')).problem;
  expect(await rule({ validFrom: '2099-01-01', validTo: '2099-01-02' })).toMatchObject({ status: 422, type: expect.stringContaining('invalid-point') });
  expect(await rule({}, 'TEMPORARY')).toMatchObject({ status: 422 });
  expect(await rule({ validFrom: '2099-01-05', validTo: '2099-01-02' }, 'TEMPORARY')).toMatchObject({ status: 422 });
  expect(await rule({ validFrom: '2026-12-01', validTo: '2026-12-10' }, 'TEMPORARY')).toMatchObject({ status: 422 });
  expect(await rule({ schedules: [{ ...window, closes: '08:00:00' }] })).toMatchObject({ status: 422 });
  expect(await rule({ schedules: [{ ...window, closes: '12:10:00' }] })).toMatchObject({ status: 422 });
  expect(await rule({ schedules: [window, { ...window, opens: '11:00:00', closes: '13:00:00' }] })).toMatchObject({ status: 422 });

  expect((await send({ method: 'PUT', headers: current(), body })).status).toBe(200);
});

test('guards: a donor and the other staff roles cannot open the form', async ({ page }) => {
  for (const path of ['/staff/points/new', `/staff/points/${POINT_FIXED.id}/edit`]) {
    for (const roles of [['donor'], ['logistics'], ['auditor']]) {
      await page.unrouteAll();
      const backend = await mockBackend(page, roles);
      backend.managePoints();
      await page.goto(path);

      await expect(page.getByRole('heading', { level: 1, name: 'Acceso no autorizado' }), `${path} ${roles}`).toBeVisible();
      expect(backend.calls.filter((call) => call.path.startsWith('/api/v1/donation-points'))).toHaveLength(0);
    }
  }
});

test('edit of a point that does not exist says so', async ({ page }) => {
  await openForm(page, '/staff/points/3f1b6a52-8c1e-4d6f-9a57-0b6f6c1d2eff/edit');

  await expect(page.getByRole('alert')).toContainText('No encontramos este punto.');
});

for (const theme of ['Claro', 'Oscuro']) {
  test(`a11y: the form with errors, with two rows, has no serious violations in the ${theme} theme`, async ({ page }) => {
    await openForm(page, '/staff/points/new');
    await page.getByLabel('Tema').selectOption({ label: theme });
    await page.getByRole('button', { name: 'Agregar horario' }).click();
    await page.getByLabel('Cierra del horario 2').fill('07:00');
    await page.getByRole('button', { name: 'Crear punto' }).click();
    await expect(page.getByRole('alert')).toContainText('Revisa estos datos antes de guardar.');

    await expectNoSeriousA11yViolations(page);

    await page.setViewportSize({ width: 360, height: 800 });
    await expectNoSeriousA11yViolations(page);
  });
}

for (const width of [320, 360, 768, 1024, 1440]) {
  test(`layout: the form with errors and two rows has no horizontal scroll at ${width} px, and 44 px targets`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openForm(page, '/staff/points/new');
    await page.getByRole('button', { name: 'Agregar horario' }).click();
    await page.getByRole('button', { name: 'Crear punto' }).click();
    await expect(page.getByRole('alert')).toBeVisible();

    expect(await noHorizontalScroll(page)).toBe(true);
    const small = await page.locator('main .ui-button, main .choice').evaluateAll((items) =>
      items.map((item) => ({ text: item.textContent?.slice(0, 30), height: item.getBoundingClientRect().height })).filter((box) => box.height < 44),
    );
    expect(small).toEqual([]);
  });
}

for (const theme of ['Claro', 'Oscuro']) {
  test(`a11y: the edit form, and after a 412, has no serious violations in the ${theme} theme`, async ({ page }) => {
    const { points } = await openForm(page, `/staff/points/${POINT_FIXED.id}/edit`);
    await expect(page.getByLabel(/Nombre del punto/)).toHaveValue('Cruz Roja Quito');
    await page.getByLabel('Tema').selectOption({ label: theme });
    await expectNoSeriousA11yViolations(page);

    points.editElsewhere(POINT_FIXED.id, { name: 'Nombre de otra persona' });
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByRole('alert')).toContainText('Otra persona modificó');
    await expectNoSeriousA11yViolations(page);

    await page.setViewportSize({ width: 360, height: 800 });
    await expectNoSeriousA11yViolations(page);
  });
}

test('mobile: a row of the schedule is one column at 320 px and pairs its fields from a wider phone, without overflow', async ({ page }) => {
  const columns = () =>
    page.locator('.point-window__grid').first().evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(' ').length);
  await page.setViewportSize({ width: 320, height: 800 });
  await openForm(page, '/staff/points/new');
  expect(await columns()).toBe(1);
  expect(await noHorizontalScroll(page)).toBe(true);

  for (const width of [360, 390, 430]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await columns(), `${width} px`).toBe(2);
    expect(await noHorizontalScroll(page), `${width} px`).toBe(true);
    // Every control of the row stays inside the row and as wide as its text needs.
    const boxes = await page.locator('.point-window__grid input, .point-window__grid select').evaluateAll((controls) =>
      controls.map((control) => ({ id: control.id, width: control.getBoundingClientRect().width, scroll: control.scrollWidth > control.clientWidth })),
    );
    expect(boxes.filter((box) => box.scroll), `${width} px`).toEqual([]);
    expect(Math.min(...boxes.map((box) => box.width)), `${width} px`).toBeGreaterThan(110);
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// Close
// ---------------------------------------------------------------------------------------------------------------------
const closeDialog = (page: Page) => page.getByRole('dialog', { name: '¿Cerrar este punto?' });
const closeButton = (page: Page, name: string) => page.getByRole('button', { name: `Cerrar punto ${name}` });

test('close: the dialog asks first, then the point leaves the list and the donor screen, with a notice', async ({ page }) => {
  const { backend, points } = await openList(page);

  await closeButton(page, 'Cruz Roja Quito').click();

  await expect(closeDialog(page)).toBeVisible();
  await expect(closeDialog(page)).toContainText('Vas a cerrar «Cruz Roja Quito».');
  await expect(closeDialog(page)).toContainText('Es definitivo');
  // The booked appointments are cancelled and the donor sees it in «Mis citas»; no message is promised (no notifications service).
  await expect(closeDialog(page)).toContainText('Las citas ya reservadas en este punto se cancelarán y cada donante lo verá en «Mis citas».');
  await expect(closeDialog(page)).not.toContainText(/notific|mensaje|aviso|correo|avisar/i);
  await expect(closeDialog(page).getByRole('button', { name: 'Cancelar' })).toBeFocused();
  expect(backend.calls.filter((call) => call.method === 'PUT')).toHaveLength(0);

  await closeDialog(page).getByRole('button', { name: 'Cerrar punto' }).click();

  await expect(closeDialog(page)).toHaveCount(0);
  await expect(page.getByRole('rowheader', { name: /Cruz Roja Quito/ })).toHaveCount(0);
  await expect(page.getByRole('status').first()).toContainText('Punto cerrado.');
  await expect(h1(page)).toBeFocused();
  const [read, put] = backend.calls.filter((call) => call.path === `/api/v1/donation-points/${POINT_FIXED.id}`);
  expect([read.method, put.method]).toEqual(['GET', 'PUT']);
  expect(put.ifMatch).toBe('"0"');
  expect(put.body).toMatchObject({ status: 'CLOSED', name: 'Cruz Roja Quito' });
  expect(points.all().find((point) => point.id === POINT_FIXED.id)?.status).toBe('CLOSED');

  await page.goto('/donor/points');
  await expect(page.getByRole('article', { name: 'Jornada Universidad Central' })).toBeVisible();
  await expect(page.getByRole('article', { name: 'Cruz Roja Quito' })).toHaveCount(0);
});

test('close: Escape and Cancelar keep the point and give the focus back to the button', async ({ page }) => {
  const { backend } = await openList(page);
  const opener = closeButton(page, 'Cruz Roja Quito');

  await opener.focus();
  await page.keyboard.press('Enter');
  await expect(closeDialog(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(closeDialog(page)).toHaveCount(0);
  await expect(opener).toBeFocused();

  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(closeDialog(page)).toHaveCount(0);
  await expect(opener).toBeFocused();
  await expect(page.getByRole('rowheader', { name: /Cruz Roja Quito/ })).toBeVisible();
  expect(backend.calls.filter((call) => call.method === 'PUT')).toHaveLength(0);
});

test('close with the keyboard only: Tab inside the dialog stays in it, and the danger button closes', async ({ page }) => {
  await openList(page);
  await closeButton(page, 'Hospital Eugenio Espejo').focus();
  await page.keyboard.press('Enter');

  await page.keyboard.press('Tab');
  await expect(closeDialog(page).getByRole('button', { name: 'Cerrar punto' })).toBeFocused();
  // The page behind is inert (modal dialog): Tab never lands on it, only inside the dialog or on the browser itself (body).
  for (let presses = 0; presses < 6; presses += 1) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement === document.body || document.activeElement?.closest('dialog') != null)).toBe(true);
  }
  await closeDialog(page).getByRole('button', { name: 'Cerrar punto' }).focus();
  await page.keyboard.press('Enter');

  await expect(page.getByRole('rowheader', { name: /Hospital Eugenio Espejo/ })).toHaveCount(0);
});

test('close: a 412 keeps the dialog open with the reason, and trying again closes the point', async ({ page }) => {
  const { points } = await openList(page);
  await closeButton(page, 'Cruz Roja Quito').click();
  points.failNextSave(412);

  await closeDialog(page).getByRole('button', { name: 'Cerrar punto' }).click();

  await expect(closeDialog(page).getByRole('alert')).toContainText('Otra persona modificó este punto mientras lo cerrabas. No se cerró.');
  await expectNoSeriousA11yViolations(page);
  await closeDialog(page).getByRole('button', { name: 'Cerrar punto' }).click();
  await expect(closeDialog(page)).toHaveCount(0);
  await expect(page.getByRole('rowheader', { name: /Cruz Roja Quito/ })).toHaveCount(0);
});

test('close: 403, 409, 422 and a busy service are told in the dialog', async ({ page }) => {
  const { points } = await openList(page);
  await closeButton(page, 'Cruz Roja Quito').click();
  const confirmButton = closeDialog(page).getByRole('button', { name: 'Cerrar punto' });

  for (const [status, text] of [
    [409, 'No se cerró nada: vuelve a intentarlo.'],
    [422, 'No se pudo cerrar: el punto tiene datos que el servidor no acepta. Edítalo y vuelve a intentarlo.'],
    [403, 'no tiene permiso para cerrar puntos'],
    [503, 'No pudimos cerrar el punto.'],
  ] as const) {
    points.failNextSave(status);
    await confirmButton.click();
    await expect(closeDialog(page).getByRole('alert')).toContainText(text, { timeout: 10_000 });
  }
  await expect(page.getByRole('rowheader', { name: /Cruz Roja Quito/ })).toBeVisible();
});

test('close: the X of the dialog is named Cerrar diálogo and leaves the point as it is', async ({ page }) => {
  const { backend } = await openList(page);
  await closeButton(page, 'Cruz Roja Quito').click();

  await expect(closeDialog(page).getByRole('button', { name: 'Cerrar', exact: true })).toHaveCount(0);
  await closeDialog(page).getByRole('button', { name: 'Cerrar diálogo' }).click();

  await expect(closeDialog(page)).toHaveCount(0);
  await expect(page.getByRole('rowheader', { name: /Cruz Roja Quito/ })).toBeVisible();
  expect(backend.calls.filter((call) => call.method === 'PUT')).toHaveLength(0);
});

test('close from the card on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await openList(page);

  await page.getByRole('article', { name: 'Cruz Roja Quito' }).getByRole('button', { name: 'Cerrar punto Cruz Roja Quito' }).click();
  expect(await noHorizontalScroll(page)).toBe(true);
  await closeDialog(page).getByRole('button', { name: 'Cerrar punto' }).click();

  await expect(page.getByRole('article', { name: 'Cruz Roja Quito' })).toHaveCount(0);
});

for (const theme of ['Claro', 'Oscuro']) {
  test(`a11y: the close dialog has no serious violations in the ${theme} theme`, async ({ page }) => {
    await openList(page);
    await page.getByLabel('Tema').selectOption({ label: theme });
    await closeButton(page, 'Cruz Roja Quito').click();
    await expect(closeDialog(page)).toBeVisible();

    await expectNoSeriousA11yViolations(page);

    await page.setViewportSize({ width: 360, height: 800 });
    await expectNoSeriousA11yViolations(page);
  });
}

for (const width of [320, 360, 768, 1440]) {
  test(`layout: the close dialog fits at ${width} px, with 44 px buttons`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await openList(page);
    await closeButton(page, 'Cruz Roja Quito').click();
    const dialog = closeDialog(page);
    await expect(dialog).toBeVisible();

    const box = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    const small = await dialog.locator('.ui-button').evaluateAll((buttons) =>
      buttons.map((button) => ({ text: button.textContent, ...button.getBoundingClientRect().toJSON() })).filter((rect) => rect.height < 44),
    );
    expect(small).toEqual([]);
  });
}

test('layout: the close dialog is centred in the window', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openList(page);
  await closeButton(page, 'Cruz Roja Quito').click();

  const box = (await closeDialog(page).boundingBox())!;

  expect(Math.abs(box.x + box.width / 2 - 640)).toBeLessThan(2);
  expect(Math.abs(box.y + box.height / 2 - 400)).toBeLessThan(2);
});
