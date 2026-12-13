import { pointLabel } from '@yawar/shared/preferredPoint';
import { POINT_FIXED, POINT_NO_SLOTS, POINT_SECOND_PAGE, POINT_TEMPORARY } from '@yawar/shared/testing';
import { POINT_GONE_ID } from '@yawar/shared/testing/donors';
import { expect, type Page } from '@playwright/test';
import { test } from './fixtures';
import { chooseTheme } from './themeToggle';
import { expectNoSeriousA11yViolations } from './a11y';
import { mockBackend, type Backend } from './mockBackend';

// The preferred donation point in the donor profile (RF-09, HU-04, YAW-248), against a simulated ms-donors and
// ms-appointments (mockBackend.ts): the PUT body is checked against contracts/ms-donors.openapi.yaml and every profile the
// service answers is too (`donorViolations()`), so a field the contract does not know fails here.

const LABEL = 'Punto de donación preferido';
const OPEN_POINTS = [POINT_FIXED, POINT_TEMPORARY, POINT_NO_SLOTS, POINT_SECOND_PAGE];
const GONE = 'Punto guardado (ya no disponible)';

const used: Backend[] = [];
test.afterEach(() => {
  for (const backend of used.splice(0)) expect(backend.donorViolations()).toEqual([]);
});

/** A donor who completed the mandatory data (a profile that only lacks a point), as the edit form needs to save. */
async function arrange(page: Page, { preferred = null }: { preferred?: string | null } = {}) {
  const backend = await mockBackend(page);
  used.push(backend);
  Object.assign(backend.profile(), { birthDate: '1990-05-01', sex: 'FEMALE', profileComplete: true, missingFields: [], preferredPointId: preferred });
  return backend;
}

const selector = (page: Page) => page.getByLabel(LABEL);
const save = (page: Page) => page.getByRole('button', { name: 'Guardar cambios' }).click();
const puts = (backend: Backend) => backend.calls.filter((call) => call.method === 'PUT' && call.path === '/api/v1/donors/me');

async function openEdit(page: Page) {
  await page.goto('/donor/profile/edit');
  await expect(page.getByRole('heading', { level: 1, name: 'Editar mi perfil' })).toBeFocused();
  await expect(selector(page)).toBeVisible();
}

/** The options are there once the points were read: «Sin preferencia» and one per open point (the saved one aside). */
async function optionsAreLoaded(page: Page, count = OPEN_POINTS.length) {
  await expect(selector(page).locator('option')).toHaveCount(count + 1);
}

const readView = (page: Page) => page.locator('dt', { hasText: LABEL }).locator('xpath=..');

test.describe('choose, change and clear the preferred point', () => {
  test('lists every open point by name and address and saves the chosen id with the ETag of the read', async ({ page }) => {
    const backend = await arrange(page);
    await openEdit(page);
    await optionsAreLoaded(page);

    // The order of the API (the canonical pages), with every page read: the last page's point is there too.
    await expect(selector(page).locator('option')).toHaveText(['Sin preferencia', ...OPEN_POINTS.map(pointLabel)]);
    await selector(page).selectOption({ label: pointLabel(POINT_NO_SLOTS) });
    await save(page);

    await expect(page).toHaveURL(/\/donor\/profile$/);
    await expect(page.getByText('Cambios guardados.')).toBeVisible();
    expect(puts(backend)).toHaveLength(1);
    expect(puts(backend)[0].ifMatch).toBe('"1"');
    expect(puts(backend)[0].body).toMatchObject({ preferredPointId: POINT_NO_SLOTS.id, bloodType: null });
    // The read view names the point, with its address.
    await expect(readView(page)).toContainText(POINT_NO_SLOTS.name);
    await expect(readView(page)).toContainText(POINT_NO_SLOTS.address);
  });

  test('shows the saved point selected, changes it, and the read view follows', async ({ page }) => {
    const backend = await arrange(page, { preferred: POINT_FIXED.id });
    await openEdit(page);
    await optionsAreLoaded(page);
    await expect(selector(page)).toHaveValue(POINT_FIXED.id);

    await selector(page).selectOption(POINT_TEMPORARY.id);
    await save(page);

    await expect(readView(page)).toContainText(POINT_TEMPORARY.name);
    expect(puts(backend)[0].body).toMatchObject({ preferredPointId: POINT_TEMPORARY.id });
    expect(backend.profile().preferredPointId).toBe(POINT_TEMPORARY.id);
  });

  test('clears it with «Sin preferencia»: the body carries null and the read view says so', async ({ page }) => {
    const backend = await arrange(page, { preferred: POINT_FIXED.id });
    await openEdit(page);
    await optionsAreLoaded(page);

    await selector(page).selectOption({ label: 'Sin preferencia' });
    await save(page);

    await expect(page.getByText('Cambios guardados.')).toBeVisible();
    expect(puts(backend)[0].body).toHaveProperty('preferredPointId', null);
    expect(backend.profile().preferredPointId).toBeNull();
    await expect(readView(page)).toContainText('Sin preferencia');
  });

  test('saving another field sends the saved point back, so it is never erased', async ({ page }) => {
    const backend = await arrange(page, { preferred: POINT_FIXED.id });
    await openEdit(page);
    await optionsAreLoaded(page);

    await page.getByLabel('Teléfono (opcional)').fill('+593991111111');
    await save(page);

    await expect(page.getByText('Cambios guardados.')).toBeVisible();
    expect(puts(backend)[0].body).toMatchObject({ preferredPointId: POINT_FIXED.id, phone: '+593991111111' });
  });
});

test.describe('the read view names the point with one read', () => {
  test('«Mi perfil» reads GET /donation-points/{id} once and never the list of points', async ({ page }) => {
    const backend = await arrange(page, { preferred: POINT_SECOND_PAGE.id });

    await page.goto('/donor/profile');

    // The point is on the second page of the list: reading pages would need two requests, and the name comes from one.
    await expect(readView(page)).toContainText(POINT_SECOND_PAGE.name);
    const reads = backend.calls.filter((call) => call.method === 'GET' && call.path.startsWith('/api/v1/donation-points'));
    expect(reads.map((call) => call.path)).toEqual([`/api/v1/donation-points/${POINT_SECOND_PAGE.id}`]);
  });

  test('says «ya no disponible» when that point answers 404', async ({ page }) => {
    const backend = await arrange(page, { preferred: POINT_GONE_ID });

    await page.goto('/donor/profile');

    await expect(readView(page)).toContainText(GONE);
    expect(backend.calls.filter((call) => call.path === `/api/v1/donation-points/${POINT_GONE_ID}`)).toHaveLength(1);
  });
});

test.describe('a saved point that is no longer open', () => {
  test('stays selected as «ya no disponible», is kept when the rest is saved, and the read view never gives it a name', async ({ page }) => {
    const backend = await arrange(page, { preferred: POINT_GONE_ID });
    await openEdit(page);
    await optionsAreLoaded(page, OPEN_POINTS.length + 1);

    await expect(selector(page)).toHaveValue(POINT_GONE_ID);
    await expect(selector(page).locator('option:checked')).toHaveText(GONE);
    await expect(page.getByText(/El punto que guardaste ya no está disponible/)).toBeVisible();

    await page.getByLabel('Teléfono (opcional)').fill('+593992222222');
    await save(page);

    await expect(page.getByText('Cambios guardados.')).toBeVisible();
    expect(puts(backend)[0].body).toMatchObject({ preferredPointId: POINT_GONE_ID });
    await expect(readView(page)).toContainText(GONE);
    await expect(readView(page)).not.toContainText(POINT_FIXED.name);
  });

  test('a point closed since it was chosen is told apart the same way, and another can replace it', async ({ page }) => {
    const backend = await arrange(page, { preferred: POINT_FIXED.id });
    const points = backend.managePoints();
    points.all().find((point) => point.id === POINT_FIXED.id)!.status = 'CLOSED';
    await openEdit(page);
    await expect(selector(page).locator('option:checked')).toHaveText(GONE);

    await selector(page).selectOption(POINT_TEMPORARY.id);
    await save(page);

    await expect(readView(page)).toContainText(POINT_TEMPORARY.name);
    expect(puts(backend)[0].body).toMatchObject({ preferredPointId: POINT_TEMPORARY.id });
  });

  test('a point the service refuses is said at the field, with the focus there, and the donor chooses another', async ({ page }) => {
    const backend = await arrange(page);
    backend.refusePreferredPoint(POINT_TEMPORARY.id);
    await openEdit(page);
    await optionsAreLoaded(page);

    await selector(page).selectOption(POINT_TEMPORARY.id);
    await save(page);

    await expect(page.locator('#preferredPointId-error')).toHaveText('Ese punto no es válido o ya no está disponible. Elige otro o deja «Sin preferencia».');
    await expect(selector(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(selector(page)).toBeFocused();
    await expect(page).toHaveURL(/\/donor\/profile\/edit$/);
    await expectNoSeriousA11yViolations(page);

    await selector(page).selectOption(POINT_FIXED.id);
    await expect(page.locator('#preferredPointId-error')).toHaveCount(0);
    await save(page);

    await expect(page).toHaveURL(/\/donor\/profile$/);
    expect(puts(backend)).toHaveLength(2);
  });

  test('a 412 reads the profile again and keeps what the donor chose; saving again sends it with the new ETag', async ({ page }) => {
    const backend = await arrange(page);
    await openEdit(page);
    await optionsAreLoaded(page);
    await selector(page).selectOption(POINT_TEMPORARY.id);

    // Elsewhere the point was changed (and the version with it): the donor's own choice stays on screen after the reload.
    Object.assign(backend.profile(), { preferredPointId: POINT_FIXED.id, phone: '+593995555555' });
    backend.changedElsewhere();
    await save(page);

    await expect(page.getByRole('alert')).toContainText('Tus datos cambiaron en otro lugar');
    await expect(page.getByRole('alert')).toContainText('Mantuvimos los cambios que habías hecho');
    await expect(selector(page)).toHaveValue(POINT_TEMPORARY.id);
    // What the donor did not touch is the fresh version.
    await expect(page.getByLabel('Teléfono (opcional)')).toHaveValue('+593995555555');

    await save(page);

    await expect(page.getByText('Cambios guardados.')).toBeVisible();
    expect(puts(backend)).toHaveLength(2);
    expect(puts(backend)[1].ifMatch).not.toBe(puts(backend)[0].ifMatch);
    expect(puts(backend)[1].body).toMatchObject({ preferredPointId: POINT_TEMPORARY.id, phone: '+593995555555' });
  });
});

test.describe('the selector never blocks the profile', () => {
  test('when the points fail the profile still saves with the point it held, and a retry fills the selector', async ({ page }) => {
    const backend = await arrange(page, { preferred: POINT_FIXED.id });
    // The first read and its single retry fail; the retry the donor presses works.
    backend.failPoints(503, 2);
    await openEdit(page);

    await expect(page.getByText(/No pudimos cargar los puntos de donación/)).toBeVisible({ timeout: 10_000 });
    await expect(selector(page).locator('option')).toHaveText(['Sin preferencia', 'Punto guardado']);
    await expectNoSeriousA11yViolations(page);

    await page.getByLabel('Teléfono (opcional)').fill('+593993333333');
    await page.getByRole('button', { name: 'Reintentar cargar los puntos' }).click();
    await expect(page.getByText(/No pudimos cargar los puntos de donación/)).toHaveCount(0);
    await optionsAreLoaded(page);
    await expect(selector(page)).toHaveValue(POINT_FIXED.id);
    await save(page);

    await expect(page.getByText('Cambios guardados.')).toBeVisible();
    expect(puts(backend)[0].body).toMatchObject({ preferredPointId: POINT_FIXED.id, phone: '+593993333333' });
  });

  test('with the points still failing, the donor can save the rest without touching the point', async ({ page }) => {
    const backend = await arrange(page);
    backend.failPoints(503, 50);
    await openEdit(page);
    await expect(page.getByText(/No pudimos cargar los puntos de donación/)).toBeVisible({ timeout: 10_000 });

    await page.getByLabel('Teléfono (opcional)').fill('+593994444444');
    await save(page);

    await expect(page.getByText('Cambios guardados.')).toBeVisible();
    expect(puts(backend)[0].body).toMatchObject({ preferredPointId: null, phone: '+593994444444' });
    await expect(readView(page)).toContainText('Sin preferencia');
  });

  test('with no open point it says so and saves', async ({ page }) => {
    const backend = await arrange(page);
    backend.servePoints([{ page: 0, size: 20, hasNext: false, items: [] }]);
    await openEdit(page);

    await expect(page.getByText('Ahora no hay puntos de donación abiertos. Puedes elegir uno más adelante.')).toBeVisible();
    await expect(selector(page).locator('option')).toHaveText(['Sin preferencia']);
    await save(page);

    await expect(page.getByText('Cambios guardados.')).toBeVisible();
  });

  test('a Google donor with an empty profile saves the point alone: one PUT with only the point set, and success (RF-03, RN-11)', async ({ page }) => {
    // The profile of a new Google sign-up: nothing filled in, and the donor never completed birth date and sex.
    const backend = await mockBackend(page);
    used.push(backend);
    await openEdit(page);
    await optionsAreLoaded(page);
    await expect(selector(page)).not.toHaveAttribute('required', /.*/);

    await selector(page).selectOption(POINT_TEMPORARY.id);
    await save(page);

    // Nothing blocked the save: the profile page says so, and the point is named there.
    await expect(page).toHaveURL(/\/donor\/profile$/);
    await expect(page.getByText('Cambios guardados.')).toBeVisible();
    await expect(readView(page)).toContainText(POINT_TEMPORARY.name);
    // One PUT, with the ETag of the read, and every member empty but the point (null clears, never '').
    expect(puts(backend)).toHaveLength(1);
    expect(puts(backend)[0].ifMatch).toBe('"1"');
    expect(puts(backend)[0].body).toEqual({
      birthDate: null,
      sex: null,
      weightKg: null,
      phone: null,
      telegramUsername: null,
      preferredChannel: null,
      preferredPointId: POINT_TEMPORARY.id,
      bloodType: null,
    });
    // The server kept it as the donor sent it; the profile is still incomplete, and the page says what is missing.
    expect(backend.profile().preferredPointId).toBe(POINT_TEMPORARY.id);
    expect(backend.profile().profileComplete).toBe(false);
    await expect(page.getByText('falta fecha de nacimiento y sexo')).toBeVisible();
  });
});

test.describe('the rules of the simulated service, written from the contract', () => {
  /** A PUT of the profile as a client could send it, read back with its status and body. */
  const sendPut = (page: Page, body: unknown, headers: Record<string, string> = { 'If-Match': '"1"' }) =>
    page.evaluate(
      async ({ body: payload, headers: extra }) => {
        const response = await fetch('http://localhost:8000/api/v1/donors/me', {
          method: 'PUT',
          headers: { Authorization: 'Bearer e2e', 'Content-Type': 'application/json', ...extra },
          body: JSON.stringify(payload),
        });
        return { status: response.status, body: (await response.json().catch(() => null)) as unknown };
      },
      { body, headers },
    );

  test('answers 400 naming the member whose value is not valid, with the fields under properties and no values', async ({ page }) => {
    const backend = await arrange(page);
    await page.goto('/');

    const bad = await sendPut(page, { preferredPointId: 'cruz-roja-quito', phone: '12-34' });
    const unknown = await sendPut(page, { preferredPoint: POINT_FIXED.id });

    expect(bad.status).toBe(400);
    expect(bad.body).toMatchObject({ status: 400, properties: { fields: ['phone', 'preferredPointId'] } });
    expect(JSON.stringify(bad.body)).not.toContain('cruz-roja-quito');
    expect(unknown).toMatchObject({ status: 400, body: { properties: { fields: ['preferredPoint'] } } });
    expect(backend.profile().preferredPointId).toBeNull();
  });

  test('answers 428 without If-Match and 412 with another version, and changes nothing', async ({ page }) => {
    const backend = await arrange(page, { preferred: POINT_FIXED.id });
    await page.goto('/');

    expect((await sendPut(page, { preferredPointId: null }, {})).status).toBe(428);
    expect((await sendPut(page, { preferredPointId: null }, { 'If-Match': '"7"' })).status).toBe(412);

    expect(backend.profile().preferredPointId).toBe(POINT_FIXED.id);
  });

  test('replaces the editable profile: a member left out is cleared, and the point can be any uuid, which the contract does not check', async ({ page }) => {
    const backend = await arrange(page, { preferred: POINT_FIXED.id });
    Object.assign(backend.profile(), { phone: '+593990000000' });
    await page.goto('/');

    const saved = await sendPut(page, { birthDate: '1990-05-01', sex: 'FEMALE', preferredPointId: POINT_GONE_ID });

    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ preferredPointId: POINT_GONE_ID, phone: null, birthDate: '1990-05-01' });
  });
});

test.describe('the list of points', () => {
  test('lists the preferred point first, marked «Tu punto preferido» with text and an icon', async ({ page }) => {
    await arrange(page, { preferred: POINT_TEMPORARY.id });

    await page.goto('/donor/points');

    const first = page.getByRole('article').first();
    await expect(first).toContainText(POINT_TEMPORARY.name);
    await expect(first.getByText('Tu punto preferido')).toBeVisible();
    await expect(first.locator('.point__preferred svg')).toHaveAttribute('aria-hidden', 'true');
    await expect(page.getByText('Tu punto preferido')).toHaveCount(1);
    await expectNoSeriousA11yViolations(page);
  });

  test('without a preferred point nothing is marked and the order is the API one', async ({ page }) => {
    await arrange(page);

    await page.goto('/donor/points');

    await expect(page.getByRole('article').first()).toContainText(POINT_FIXED.name);
    await expect(page.getByText('Tu punto preferido')).toHaveCount(0);
  });
});

test.describe('keyboard and accessibility', () => {
  test('keyboard only: reach the selector after the channel, choose with the arrows, and save with Enter on the button', async ({ page }) => {
    const backend = await arrange(page);
    await openEdit(page);
    await optionsAreLoaded(page);

    await page.getByLabel('Canal preferido para que te contactemos').focus();
    await page.keyboard.press('Tab');
    await expect(selector(page)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(selector(page)).not.toHaveValue('');
    const chosen = await selector(page).inputValue();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Guardar cambios' })).toBeFocused();
    await page.keyboard.press('Enter');

    await expect(page.getByText('Cambios guardados.')).toBeVisible();
    expect(puts(backend)[0].body).toMatchObject({ preferredPointId: chosen });
  });

  for (const theme of ['Claro', 'Oscuro']) {
    test(`axe: the form with the selector, the «ya no disponible» state and the read view have no serious violations in the ${theme} theme`, async ({ page }) => {
      await arrange(page, { preferred: POINT_GONE_ID });
      await page.goto('/donor/profile/edit');
      await chooseTheme(page, theme);
      await expect(selector(page).locator('option:checked')).toHaveText(GONE);
      await expectNoSeriousA11yViolations(page);

      await selector(page).selectOption(POINT_FIXED.id);
      await expectNoSeriousA11yViolations(page);
      await save(page);
      await expect(readView(page)).toContainText(POINT_FIXED.name);
      await expectNoSeriousA11yViolations(page);
    });
  }

  for (const width of [320, 360]) {
    test(`layout at ${width} px: no horizontal scroll, and the selector is at least 44 px tall`, async ({ page }) => {
      await page.setViewportSize({ width, height: 740 });
      await arrange(page, { preferred: POINT_GONE_ID });
      await openEdit(page);
      await optionsAreLoaded(page, OPEN_POINTS.length + 1);

      const box = await selector(page).boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    });
  }
});
