import { expect, test } from '@playwright/test';
import { problemTextErrors } from '@yawar/shared/testing/problemTexts';
import { failedOpen } from './localStack';
import { API, bookFirstSlot, createPointOpenToday, dialog, logOf, shot, signIn, signUpDonor, SPRING_GATEWAY, staff, tokenOf } from './support';

// The errors as the real services answer them (status, code and text), each provoked the way it happens to people: two tabs that
// edit at once (412), a second booking (409), a token without the role (403) and too many requests in a minute (429).

const run = `err${Date.now()}`.slice(0, 3) + `${Date.now()}`.slice(-6);

test('g) the administrator edits a threshold; a second tab that edits the old version gets 412 and starts again', async ({ page, context }) => {
  const path = '/staff/inventory/thresholds';
  await signIn(page, staff('yw.admin01'), path);
  const summary = page.getByText(/^Mínimo general \d+/);
  const before = Number(/\d+/.exec(await summary.innerText())![0]);
  const other = await context.newPage();
  await other.goto(path);

  const save = async (target: typeof page, minimum: number) => {
    await target.getByLabel('Mínimo general').fill(String(minimum));
    await target.getByRole('button', { name: 'Guardar umbrales' }).click();
    const answer = target.waitForResponse((response) => response.request().method() === 'PUT');
    await dialog(target).getByRole('button', { name: 'Reemplazar umbrales' }).click();
    return (await answer).status();
  };
  await page.getByRole('button', { name: 'Editar umbrales' }).click();
  await other.getByRole('button', { name: 'Editar umbrales' }).click();
  expect(await save(page, before + 1)).toBe(200);
  await expect(page.getByText('Umbrales guardados.')).toBeVisible();
  await shot(page, 'g3-admin-umbral-guardado');

  expect(await save(other, before + 2)).toBe(412);
  await expect(other.getByText('Los umbrales cambiaron, se recargaron los datos.')).toBeVisible();
  await expect(other.getByLabel('Mínimo general')).toHaveValue(String(before + 1));
  await shot(other, 'error-412-umbrales');

  // The second try carries the new version; it also leaves the minimum as it was.
  expect(await save(other, before)).toBe(200);
  await expect(other.getByText('Umbrales guardados.')).toBeVisible();
});

test('412 of a donation point edited in two tabs, and 409 of a donor who already has an appointment', async ({ page, context, browser }) => {
  const point = `Punto E2E ${run}`;
  await signIn(page, staff('yw.recruit03'), '/staff/points');
  await createPointOpenToday(page, point);

  await test.step('412', async () => {
    const other = await context.newPage();
    for (const tab of [page, other]) {
      await tab.goto('/staff/points');
      // The list shows a first page: in a stack with many points this one comes after «Cargar más».
      const edit = tab.getByRole('link', { name: new RegExp(`Editar.*${point}`) });
      await expect(tab.getByRole('link', { name: /^Editar/ }).first()).toBeVisible();
      for (const more = tab.getByRole('button', { name: 'Cargar más' }); !(await edit.isVisible()) && (await more.isVisible().catch(() => false)); ) await more.click();
      await edit.click();
      await expect(tab.getByLabel('Nombre del punto')).toHaveValue(point);
    }
    await page.getByLabel(/Dirección/).fill('Av. 10 de Agosto y Colón, Quito');
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByRole('status').first()).toContainText(/guard|actualiz/i);
    const answer = other.waitForResponse((response) => response.request().method() === 'PUT');
    await other.getByLabel(/Dirección/).fill('Otra dirección');
    await other.getByRole('button', { name: 'Guardar cambios' }).click();
    expect((await answer).status()).toBe(412);
    await expect(other.getByRole('button', { name: 'Descartar mis cambios y cargar la versión actual' })).toBeVisible();
    await shot(other, 'error-412-punto');
    await other.getByRole('button', { name: 'Descartar mis cambios y cargar la versión actual' }).click();
    await expect(other.getByLabel(/Dirección/)).toHaveValue('Av. 10 de Agosto y Colón, Quito');
  });

  await test.step('409', async () => {
    const visitor = await browser.newPage();
    await signUpDonor(visitor, run);
    await bookFirstSlot(visitor, point);
    await visitor.goto('/donor/points');
    await visitor.getByRole('article', { name: point }).getByRole('button', { name: /^Reservar el/ }).last().click();
    const answer = visitor.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/appointments'));
    await dialog(visitor, 'Confirma tu reserva').getByRole('button', { name: 'Confirmar reserva' }).click();
    expect((await answer).status()).toBe(409);
    await expect(visitor.getByRole('alert')).toContainText(/ya tienes una cita/i);
    await shot(visitor, 'error-409-cita');

    // The errors of the profile, without leaving a change.
    const authorization = await tokenOf(visitor, () => visitor.goto('/donor/profile'));
    const put = (headers: Record<string, string>, data: object) => visitor.request.put(`${API}/api/v1/donors/me`, { headers: { authorization, ...headers }, data });
    const profile = await visitor.request.get(`${API}/api/v1/donors/me`, { headers: { authorization } });
    const { firstName = null, lastName = null } = (await profile.json()) as Record<string, string | null>;
    const stale = await (await put({ 'if-match': '"99999"' }, { firstName, lastName })).json();
    expect(problemTextErrors('ms-donors', stale)).toEqual([]);
    const invalid = await (await put({ 'if-match': profile.headers().etag }, { phone: 'x' })).json();
    expect(problemTextErrors('ms-donors', invalid)).toEqual([]);
    expect(invalid.fields).toEqual(['phone']);
  });
});

test('403 of the service for a token without the role', async ({ page, browser }) => {
  const hospital = await browser.newPage();
  const authorization = await tokenOf(hospital, () => signIn(hospital, staff('yw.hospital02'), '/staff/stock'));
  await signIn(page, staff('yw.logistics03'), '/staff/inventory');
  await expect(page.getByText(/disponibles, .* en cuarentena/)).toBeVisible();
  // The screen of the units is closed to a hospital, so its real 403 is seen by sending its token from the one of logistics.
  await page.route(`${API}/api/v1/units?*`, (route) => route.continue({ headers: { ...route.request().headers(), authorization } }));
  const answer = page.waitForResponse((response) => response.url().includes('/api/v1/units?') && response.request().method() === 'GET');
  await page.getByRole('link', { name: 'Ver unidades', exact: true }).click();
  expect((await answer).status()).toBe(403);
  await expect(page.getByText('No pudimos cargar las unidades')).toBeVisible();
  await expect(page.getByText(/Tu cuenta no tiene permiso para esta acción\./)).toBeVisible();
  await shot(page, 'error-403-unidades');
  await page.unroute(`${API}/api/v1/units?*`);
});

test('429 over the limit of the user', async ({ page }) => {
  // The limit of the Spring gateway gives a request back every second, so the read that follows the burst may pass: this walk is
  // of the limit of the services behind the edge proxy. The gateway has its own tests of the limit (RateLimitIT of the backend).
  test.skip(SPRING_GATEWAY, 'the Spring gateway refills its limit every second');
  const start = Date.now();
  /** Without a 429 where one is due: skipped if Redis was late and the service let the requests pass, else a failure. */
  const expect429 = (limited: boolean, where: string) => {
    if (limited) return;
    test.skip(failedOpen(logOf('ms-inventory'), start), 'omitido por fail open de Redis');
    expect(limited, `${where}: no 429, and Redis was healthy`).toBe(true);
  };
  const authorization = await tokenOf(page, () => signIn(page, staff('yw.logistics03'), '/staff/inventory'));
  await expect(page.getByText(/disponibles, .* en cuarentena/)).toBeVisible();
  const burst = () => Promise.all(Array.from({ length: 80 }, () => page.request.get(`${API}/api/v1/stock/summary`, { headers: { authorization } })));
  const isUnits = (response: { url(): string; request(): { method(): string } }) => response.url().includes('/api/v1/units?') && response.request().method() === 'GET';

  // One answer over the limit is not seen: the read waits its Retry-After and repeats by itself.
  expect429((await burst()).some((response) => response.status() === 429), 'the burst');
  const first = page.waitForResponse(isUnits);
  await page.getByRole('link', { name: 'Ver unidades', exact: true }).click();
  const refused = await first;
  expect429(refused.status() === 429, 'the read after the burst');
  expect(Number(await refused.headerValue('retry-after'))).toBeGreaterThan(0);
  expect(await refused.json()).toMatchObject({ type: 'https://yawar.ec/problems/rate-limit-exceeded', title: 'Demasiadas solicitudes', status: 429 });
  await expect(page.getByText(/^Mostrando/).first()).toBeVisible();

  // While the limit stays used up the repeat is refused too, and the person is told; afterwards «Reintentar» works.
  let busy = true;
  const keepBusy = (async () => {
    while (busy) await burst();
  })();
  await page.goto('/staff/inventory/units');
  const told = await page
    .getByText(/Podrás reintentar en \d+ s\.|Demasiadas solicitudes en poco tiempo\./)
    .waitFor({ timeout: 15_000 })
    .then(() => true, () => false);
  if (told) await shot(page, 'error-429-unidades');
  busy = false;
  await keepBusy;
  expect429(told, 'the repeated read');
  await page.waitForTimeout(3_000);
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByText(/^Mostrando/).first()).toBeVisible();
});
