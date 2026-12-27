import { POINT_FIXED } from '@yawar/shared/testing';
import { expect, type Locator, type Page } from '@playwright/test';
import { test } from './fixtures';
import { chooseTheme } from './themeToggle';
import { expectNoSeriousA11yViolations } from './a11y';
import { APPOINTMENTS_NOW, appointmentsBackend, type AppointmentsBackend } from './appointmentsBackend';
import { mockBackend } from './mockBackend';

// The reception of donors (HU-11, YAW-240): recruitment staff list the appointments of a point and a day and record the
// donation of a booked appointment of today, against a simulated ms-appointments that keeps state and is derived from the same
// store as the donor flow (appointmentsBackend.ts). The rules of the service are written by hand from the descriptions of
// contracts/ms-appointments.openapi.yaml and every body it serves is checked against that snapshot (`violations()`).

/** Monday 14 December 2026, 07:30 in Ecuador: the 08:00 and 08:30 slots of the fixture are today, and still ahead. */
const MONDAY = '2026-12-14T12:30:00Z';
/** Monday 15:00 in Ecuador, which is already Tuesday the 15th, 05:00 in Tokyo: the device's "today" is not Ecuador's. */
const MONDAY_AFTERNOON = '2026-12-14T20:00:00Z';
const MON_0800 = POINT_FIXED.freeSlots[0];
const MON_0830 = POINT_FIXED.freeSlots[1];
const KEY = /^[A-Za-z0-9._:-]{8,64}$/;
const LINE_1 = '000 001';
const LINE_2 = '000 002';
const RECORD = /^Registrar donación/;

const used: AppointmentsBackend[] = [];
test.afterEach(() => {
  // Every body the simulated service served matched the OpenAPI snapshot.
  for (const backend of used.splice(0)) expect(backend.violations()).toEqual([]);
});

interface Setup {
  roles?: string[];
  now?: string;
  /** Default: only Cruz Roja Quito, so the point is preselected. */
  all?: boolean;
}

async function setup(page: Page, { roles = ['recruitment'], now = MONDAY, all = false }: Setup = {}) {
  await page.clock.setFixedTime(now);
  await mockBackend(page, roles);
  const api = await appointmentsBackend(page, { now, points: all ? undefined : [POINT_FIXED] });
  used.push(api);
  return api;
}

const h1 = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const dialog = (page: Page, name: RegExp | string) => page.getByRole('dialog', { name });
/** The one live region of the screen (the app shell has another, empty one for sign-in notices). */
const STATUS = (page: Page) => page.locator('.intake__status');
/** The dialog of one recording: its title changes from «Registrar donación» to «Donación registrada» when it is done. */
const DIALOG = (page: Page) => dialog(page, /^(Registrar donación|Donación registrada)$/);
const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const posts = (api: AppointmentsBackend) => api.calls.filter((call) => call.method === 'POST' && call.path.endsWith('/donation'));
const row = (page: Page, reference: string) => page.getByRole('row').filter({ hasText: reference });

async function openIntake(page: Page) {
  await page.goto('/staff/intake');
  await expect(h1(page, 'Recepción de donantes')).toBeFocused();
  await expect(page.getByRole('table')).toBeVisible();
}

/** Two bookings of today at 08:00 and one at 08:30, booked before the test started. */
function seedToday(api: AppointmentsBackend) {
  return [api.seed(MON_0800.id), api.seed(MON_0800.id), api.seed(MON_0830.id)];
}

async function openDialogOf(page: Page, reference: string) {
  await row(page, reference).getByRole('button', { name: RECORD }).click();
  return DIALOG(page);
}

test.describe('record the donation', () => {
  test('lists today by Ecuador hour, then records one donation: confirm, announced result, row «Donación registrada»', async ({ page }) => {
    const api = await setup(page);
    const [first] = seedToday(api);
    await openIntake(page);

    await expect(STATUS(page)).toContainText('3 citas para hoy');
    await expect(row(page, LINE_1)).toContainText('08:00');
    await expect(row(page, LINE_1)).toContainText('Reservada');
    await expect(page.getByText('Los horarios son hora de Ecuador.')).toBeVisible();
    await expect(page.getByText('Pide al donante el código de su cita y verifica su documento.')).toBeVisible();

    const confirm = await openDialogOf(page, LINE_1);
    await expect(confirm.getByText('Al confirmar, la cita se marca como completada y se registra la donación. Desde aquí no se puede deshacer.')).toBeVisible();
    await expect(confirm.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    expect(posts(api)).toHaveLength(0);
    await confirm.getByRole('button', { name: 'Registrar donación' }).click();

    await expect(confirm.getByText('Donación registrada: código 0 0 0 0 0 1, 08:00. La cita quedó completada.')).toBeVisible();
    await confirm.getByRole('button', { name: 'Cerrar', exact: true }).click();
    await expect(dialog(page, /Donación registrada/)).toHaveCount(0);
    await expect(row(page, LINE_1)).toContainText('Donación registrada');
    await expect(row(page, LINE_1).getByRole('button')).toHaveAccessibleName(/^Confirmar tipo de sangre/);
    await expect(STATUS(page)).toContainText('La cita quedó completada.');
    await expect(page.locator(`#intake-line-${first.id}`)).toBeFocused();

    expect(posts(api)).toHaveLength(1);
    expect(posts(api)[0].idempotencyKey).toMatch(KEY);
    expect(posts(api)[0].body).toBeNull();
    expect(api.donations()).toHaveLength(1);
    expect(api.appointments()[0].status).toBe('COMPLETED');
    // The other lines are untouched.
    await expect(row(page, LINE_2).getByRole('button', { name: RECORD })).toBeVisible();
  });

  test('a booking of the donor appears at intake, is recorded there and the donor sees «Completada» in «Mis citas»', async ({ page, context }) => {
    // The donor books on Saturday; on Monday the staff member records it; the donor reads it again.
    await page.clock.setFixedTime(APPOINTMENTS_NOW);
    await mockBackend(page, ['donor']);
    const api = await appointmentsBackend(page, { now: APPOINTMENTS_NOW, points: [POINT_FIXED] });
    used.push(api);
    await page.goto('/donor/points');
    await page.getByRole('button', { name: 'Reservar el lunes 14 de diciembre a las 08:00, 3 cupos' }).click();
    await dialog(page, 'Confirma tu reserva').getByRole('button', { name: 'Confirmar reserva' }).click();
    await expect(dialog(page, 'Tu cita está reservada')).toBeVisible();

    api.setNow(MONDAY);
    const staff = await context.newPage();
    await staff.clock.setFixedTime(MONDAY);
    await mockBackend(staff, ['recruitment']);
    await api.attach(staff);
    await openIntake(staff);
    await expect(row(staff, LINE_1)).toContainText('Reservada');
    await (await openDialogOf(staff, LINE_1)).getByRole('button', { name: 'Registrar donación' }).click();
    await expect(DIALOG(staff).getByText(/Donación registrada: código 0 0 0 0 0 1/)).toBeVisible();
    expect(api.donations()).toHaveLength(1);

    await page.clock.setFixedTime(MONDAY);
    await page.goto('/donor/appointments');
    await expect(h1(page, 'Mis citas')).toBeFocused();
    await expect(page.getByRole('article', { name: 'Cruz Roja Quito' }).getByText('Completada', { exact: true })).toBeVisible();
  });

  test('the code the donor sees (booking confirmation, «Mis citas») is the one reception finds on its list', async ({ page, context }) => {
    await page.clock.setFixedTime(APPOINTMENTS_NOW);
    await mockBackend(page, ['donor']);
    const api = await appointmentsBackend(page, { now: APPOINTMENTS_NOW, points: [POINT_FIXED] });
    used.push(api);
    await page.goto('/donor/points');
    await page.getByRole('button', { name: 'Reservar el lunes 14 de diciembre a las 08:00, 3 cupos' }).click();
    await dialog(page, 'Confirma tu reserva').getByRole('button', { name: 'Confirmar reserva' }).click();
    const booked = dialog(page, 'Tu cita está reservada');
    await expect(booked).toBeVisible();

    // The booking confirmation shows the code and what to do with it.
    const code = (await booked.locator('.appointment-code__value [aria-hidden="true"]').innerText()).trim();
    expect(code).toMatch(/^[0-9a-f]{3} [0-9a-f]{3}$/);
    // The same code is part of the announced sentence, spelled out for a screen reader.
    await expect(booked.getByRole('status')).toContainText(/Código de cita: ([0-9a-f] ){5}[0-9a-f]\./);
    await expect(booked.getByText('Muestra este código al llegar al punto.')).toBeVisible();

    // «Mis citas» shows the same code on the upcoming appointment.
    await booked.getByRole('link', { name: 'Ver mis citas' }).click();
    await expect(h1(page, 'Mis citas')).toBeFocused();
    await expect(page.getByRole('article', { name: 'Cruz Roja Quito' }).locator('.appointment-code__value [aria-hidden="true"]')).toHaveText(code);

    // On Monday reception finds the donor's line by that very code, next to the hour, and the screen says how to use it.
    api.setNow(MONDAY);
    const staff = await context.newPage();
    await staff.clock.setFixedTime(MONDAY);
    await mockBackend(staff, ['recruitment']);
    await api.attach(staff);
    await openIntake(staff);
    await expect(staff.getByText('Pide al donante el código de su cita y verifica su documento.')).toBeVisible();
    await expect(row(staff, code)).toContainText('08:00');
    await expect(row(staff, code)).toHaveCount(1);
    // The confirmation repeats it, large, with the hour.
    const confirm = await openDialogOf(staff, code);
    await expect(confirm.locator('.intake-confirm__code [aria-hidden="true"]')).toHaveText(code);
    await expect(confirm.locator('.intake-confirm__hour')).toContainText('08:00');
    await expect(confirm.getByText('Confirma que el donante te dijo este código y que verificaste su documento.')).toBeVisible();
  });

  test('a colleague recorded it first: the answer is information, not an error, and the row shows it recorded', async ({ page }) => {
    const api = await setup(page);
    const [first] = seedToday(api);
    await openIntake(page);
    const confirm = await openDialogOf(page, LINE_1);
    api.recordElsewhere(first.id);

    await confirm.getByRole('button', { name: 'Registrar donación' }).click();

    await expect(confirm.getByText(/La donación de esta cita ya estaba registrada, por otra persona del personal/)).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await confirm.getByRole('button', { name: 'Actualizar la lista' }).click();
    await expect(row(page, LINE_1)).toContainText('Donación registrada');
    await expect(STATUS(page)).toContainText('La donación de esta cita ya estaba registrada. Actualizamos la lista.');
    expect(api.donations()).toHaveLength(1);
  });

  test('profile incomplete (HU-03 scenario 3): the row says so with no button; if it changes meanwhile the dialog explains', async ({ page }) => {
    const api = await setup(page);
    seedToday(api);
    await openIntake(page);
    const confirm = await openDialogOf(page, LINE_1);
    api.profileIncomplete();

    await confirm.getByRole('button', { name: 'Registrar donación' }).click();

    // Failures are said in the one live region of the dialog, not in an alert of their own.
    const message = confirm.getByRole('status');
    await expect(message).toContainText('Faltan datos obligatorios del perfil del donante');
    await expect(message).toContainText('«Mi perfil»');
    await expect(confirm.getByRole('alert')).toHaveCount(0);
    await confirm.getByRole('button', { name: 'Cerrar', exact: true }).click();
    expect(api.donations()).toHaveLength(0);

    // Read again, the service flags it: no button, the reason in words, as text with an icon.
    await page.getByRole('button', { name: 'Actualizar' }).click();
    await expect(row(page, LINE_1)).toContainText('Perfil incompleto');
    await expect(row(page, LINE_1).getByRole('button')).toHaveAccessibleName(/^Confirmar tipo de sangre/);
    await expect(row(page, LINE_1)).toContainText('El donante debe completar su perfil en Yawar');
  });

  test('not eligible: «Puede donar desde el 4 de marzo de 2027.» and nothing is recorded', async ({ page }) => {
    const api = await setup(page);
    seedToday(api);
    await openIntake(page);
    const confirm = await openDialogOf(page, LINE_1);
    api.notEligibleToday('2027-03-04');

    await confirm.getByRole('button', { name: 'Registrar donación' }).click();

    await expect(confirm.getByRole('status')).toContainText('Puede donar desde el 4 de marzo de 2027.');
    expect(api.donations()).toHaveLength(0);
    await confirm.getByRole('button', { name: 'Cerrar', exact: true }).click();
    await page.getByRole('button', { name: 'Actualizar' }).click();
    await expect(row(page, LINE_1)).toContainText('No puede donar hoy');
    await expect(row(page, LINE_1).getByRole('button')).toHaveAccessibleName(/^Confirmar tipo de sangre/);
  });

  test('a lost answer: the retry sends the same key and only one donation exists', async ({ page }) => {
    const api = await setup(page);
    seedToday(api);
    await openIntake(page);
    const confirm = await openDialogOf(page, LINE_1);
    api.loseNextPostAnswer();

    await confirm.getByRole('button', { name: 'Registrar donación' }).click();
    await expect(confirm.getByRole('status')).toContainText('no sabemos si la donación quedó registrada');
    // After a failure that can be retried the focus is on the message, so it is read before the retry is within reach.
    await expect(confirm.getByRole('status')).toBeFocused();
    await confirm.getByRole('button', { name: 'Reintentar' }).click();

    await expect(confirm.getByText(/Donación registrada: código 0 0 0 0 0 1/)).toBeVisible();
    expect(posts(api)).toHaveLength(2);
    expect(posts(api)[1].idempotencyKey).toBe(posts(api)[0].idempotencyKey);
    expect(api.donations()).toHaveLength(1);
    expect(api.donationKeys()).toHaveLength(1);
  });

  test('503 busy-try-again is repeated after Retry-After with the same key', async ({ page }) => {
    const api = await setup(page);
    seedToday(api);
    await openIntake(page);
    api.busy(1);

    await (await openDialogOf(page, LINE_1)).getByRole('button', { name: 'Registrar donación' }).click();

    await expect(DIALOG(page).getByText(/Donación registrada: código 0 0 0 0 0 1/)).toBeVisible();
    expect(posts(api)).toHaveLength(2);
    expect(posts(api)[1].idempotencyKey).toBe(posts(api)[0].idempotencyKey);
    expect(api.donations()).toHaveLength(1);
  });

  test('409 donor-not-ready for good: bounded automatic repeats, then a manual retry with the same key', async ({ page }) => {
    const api = await setup(page);
    seedToday(api);
    await openIntake(page);
    api.donorNotReadyToDonate();

    const confirm = await openDialogOf(page, LINE_1);
    await confirm.getByRole('button', { name: 'Registrar donación' }).click();
    await expect(confirm.getByRole('status')).toContainText('todavía no llegaron al sistema', { timeout: 15_000 });
    const attempts = posts(api).length;
    expect(attempts).toBeGreaterThan(1);
    expect(attempts).toBeLessThanOrEqual(4);
    api.donorNotReadyToDonate(false);
    await confirm.getByRole('button', { name: 'Reintentar' }).click();

    await expect(confirm.getByText(/Donación registrada: código 0 0 0 0 0 1/)).toBeVisible();
    expect(new Set(posts(api).map((call) => call.idempotencyKey)).size).toBe(1);
    expect(api.donations()).toHaveLength(1);
  });

  test('yesterday and tomorrow offer no action; a no-show or recorded line has none either', async ({ page }) => {
    const api = await setup(page);
    const [first, second] = seedToday(api);
    api.markNoShow(second.id);
    api.recordElsewhere(first.id);
    await openIntake(page);

    await expect(row(page, LINE_1)).toContainText('Donación registrada');
    await expect(row(page, LINE_2)).toContainText('No asistió');
    await expect(page.getByRole('button', { name: RECORD })).toHaveCount(1);

    await page.getByLabel('Mañana').check();
    await expect(page.getByText('No hay citas para este día')).toBeVisible();
    await page.getByLabel('Ayer').check();
    await expect(page.getByText('No hay citas para este día')).toBeVisible();
    await expect(page.getByRole('button', { name: RECORD })).toHaveCount(0);
  });
});

test.describe('who can enter', () => {
  for (const role of ['donor', 'administrator', 'logistics']) {
    test(`${role} cannot open the reception: the not-authorised state, and the service is never asked`, async ({ page }) => {
      const api = await setup(page, { roles: [role] });

      await page.goto('/staff/intake');

      await expect(h1(page, 'Acceso no autorizado')).toBeVisible();
      expect(api.calls.filter((call) => call.path === '/api/v1/appointments')).toHaveLength(0);
    });
  }

  test('the recruitment dashboard links to the reception, and it opens from there', async ({ page }) => {
    const api = await setup(page);
    seedToday(api);
    await page.goto('/staff');

    await page.getByRole('link', { name: /Registrar donación/ }).click();

    await expect(h1(page, 'Recepción de donantes')).toBeFocused();
  });
});

/** A fetch of the page itself with a token of the roles and subject given, to look at what the service answers. */
async function call(page: Page, method: string, path: string, { roles = ['recruitment'], sub = 'staff-1', key }: { roles?: string[]; sub?: string; key?: string } = {}) {
  return page.evaluate(
    async ({ method, path, roles, sub, key }) => {
      const encode = (value: unknown) => btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      const token = `${encode({ alg: 'none' })}.${encode({ sub, realm_access: { roles } })}.`;
      const response = await fetch(`http://localhost:8000${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(key === undefined ? {} : { 'Idempotency-Key': key }) },
      });
      const text = await response.text();
      return { status: response.status, etag: response.headers.get('ETag'), body: text === '' ? null : (JSON.parse(text) as Record<string, unknown>) };
    },
    { method, path, roles, sub, key },
  );
}

test.describe('the rules of the simulated service, written from the contract', () => {
  test('the list: recruitment only (not even the administrator), the window of three days, the point must exist, no names', async ({ page }) => {
    const api = await setup(page);
    seedToday(api);
    await page.goto('/staff');
    const list = (date: string, roles?: string[], pointId = POINT_FIXED.id) => call(page, 'GET', `/api/v1/appointments?pointId=${pointId}&date=${date}`, { roles });

    expect((await list('2026-12-14', ['administrator'])).status).toBe(403);
    expect((await list('2026-12-14', ['donor'])).status).toBe(403);
    for (const date of ['2026-12-13', '2026-12-14', '2026-12-15']) expect((await list(date)).status, date).toBe(200);
    for (const date of ['2026-12-12', '2026-12-16', '2027-12-14']) {
      const refused = await list(date);
      expect(refused.status, date).toBe(400);
      expect(refused.body?.fields).toEqual(['date']);
    }
    expect((await list('2026-12-14', undefined, '5b1f0000-0000-4000-8000-000000000999')).status).toBe(404);

    const ok = await list('2026-12-14');
    const items = (ok.body as { items: Array<Record<string, unknown>> }).items;
    // donationId is left out until the donation is recorded, as the service does.
    expect(items.map((item) => Object.keys(item).filter((key) => key !== 'donationId').sort())).toEqual(
      items.map(() => ['appointmentId', 'donorId', 'eligibleToday', 'profileComplete', 'startsAt', 'status']),
    );
    for (const item of items) expect('donationId' in item, String(item.appointmentId)).toBe(item.status === 'COMPLETED');
    expect(api.violations()).toEqual([]);
  });

  test('the recording: ETag on 201, the same key by the same staff member gives the stored donation, by another one 409, for another appointment 422', async ({ page }) => {
    const api = await setup(page);
    const [first, second] = seedToday(api);
    await page.goto('/staff');
    const record = (id: string, key: string | undefined, options: { roles?: string[]; sub?: string } = {}) =>
      call(page, 'POST', `/api/v1/appointments/${id}/donation`, { key, ...options });

    expect((await record(first.id, 'key-number-1', { roles: ['administrator'] })).status).toBe(403);
    expect((await record(first.id, undefined)).status).toBe(400);
    expect((await record(first.id, 'short')).status).toBe(400);
    expect((await record('not-a-uuid', 'key-number-1')).status).toBe(400);
    expect((await record('b2000000-0000-4000-8000-0000000000ff', 'key-number-1')).status).toBe(404);

    const created = await record(first.id, 'key-number-1');
    expect(created.status).toBe(201);
    expect(created.etag).toBe(api.etagOf(first.id));
    expect(api.donations()).toHaveLength(1);

    const repeated = await record(first.id, 'key-number-1');
    expect(repeated.status).toBe(201);
    expect(repeated.body).toEqual(created.body);
    expect(api.donations()).toHaveLength(1);

    const another = await record(first.id, 'key-number-1', { sub: 'staff-2' });
    expect(another.status).toBe(409);
    expect(another.body?.type).toContain('donation-already-recorded');
    const reused = await record(second.id, 'key-number-1');
    expect(reused.status).toBe(422);
    expect(reused.body?.type).toContain('idempotency-key-reused');

    // A new key for a recorded appointment: already recorded.
    expect((await record(first.id, 'key-number-2')).status).toBe(409);
    expect(api.violations()).toEqual([]);
  });

  test('the other refusals: not today, no-show, not ready', async ({ page }) => {
    const api = await setup(page);
    const [first, second] = seedToday(api);
    const tomorrow = api.seed(POINT_FIXED.freeSlots[2].id);
    api.markNoShow(second.id);
    await page.goto('/staff');
    const record = (id: string, key: string) => call(page, 'POST', `/api/v1/appointments/${id}/donation`, { key });

    const notToday = await record(tomorrow.id, 'key-number-3');
    expect(notToday.status).toBe(422);
    expect(notToday.body?.type).toContain('appointment-not-today');
    expect((await record(second.id, 'key-number-4')).body?.type).toContain('appointment-not-bookable-state');
    api.donorNotReadyToDonate();
    const notReady = await record(first.id, 'key-number-5');
    expect(notReady.status).toBe(409);
    expect(notReady.body?.type).toContain('donor-not-ready');
    expect(api.donations()).toHaveLength(0);
  });
});

test.describe('keyboard and accessibility', () => {
  test('keyboard only: reach the action, confirm, read the result and close, with the focus where the work continues', async ({ page }) => {
    const api = await setup(page);
    const [first] = seedToday(api);
    await openIntake(page);
    const action = row(page, LINE_1).getByRole('button', { name: RECORD });

    await action.focus();
    await page.keyboard.press('Enter');
    const confirm = DIALOG(page);
    await expect(confirm.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(confirm.getByRole('button', { name: 'Registrar donación' })).toBeFocused();
    await page.keyboard.press('Enter');

    await expect(confirm.getByText(/Donación registrada: código 0 0 0 0 0 1/)).toBeVisible();
    await expect(confirm.getByRole('button', { name: 'Cerrar', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator(`#intake-line-${first.id}`)).toBeFocused();
    expect(api.donations()).toHaveLength(1);
  });

  test('Escape closes the confirmation without recording, and the focus goes back to the button', async ({ page }) => {
    const api = await setup(page);
    seedToday(api);
    await openIntake(page);
    const action = row(page, LINE_1).getByRole('button', { name: RECORD });
    await action.click();
    await expect(dialog(page, 'Registrar donación')).toBeVisible();

    await page.keyboard.press('Escape');

    await expect(dialog(page, 'Registrar donación')).toHaveCount(0);
    await expect(action).toBeFocused();
    expect(posts(api)).toHaveLength(0);
  });

  for (const theme of ['Claro', 'Oscuro']) {
    test(`axe: no serious violations on the list, the confirmation and the result in the ${theme} theme`, async ({ page }) => {
      const api = await setup(page);
      seedToday(api);
      api.profileIncomplete();
      await openIntake(page);
      await chooseTheme(page, theme);
      await expectNoSeriousA11yViolations(page);

      api.profileIncomplete(false);
      await page.getByRole('button', { name: 'Actualizar' }).click();
      await expect(row(page, LINE_1).getByRole('button', { name: RECORD })).toBeVisible();
      await (await openDialogOf(page, LINE_1)).waitFor();
      await expectNoSeriousA11yViolations(page);
      await DIALOG(page).getByRole('button', { name: 'Registrar donación' }).click();
      await expect(dialog(page, 'Donación registrada').getByText(/Donación registrada: código/)).toBeVisible();
      await expectNoSeriousA11yViolations(page);
    });
  }

  test('axe: the error state of the dialog has no serious violations', async ({ page }) => {
    const api = await setup(page);
    seedToday(api);
    await openIntake(page);
    const confirm = await openDialogOf(page, LINE_1);
    api.notEligibleToday('2027-03-04');
    await confirm.getByRole('button', { name: 'Registrar donación' }).click();
    await expect(confirm.getByRole('status')).toContainText('todavía no puede donar');
    await expectNoSeriousA11yViolations(page);
  });
});

test.describe('the clock of the device against the clock of the service', () => {
  test('left open past the midnight of Ecuador, the screen turns to the new day by itself and offers no action on the old lines', async ({ page }) => {
    // 23:59:30 on Monday in Ecuador; the clock of the page runs, and the test skips ahead of the midnight.
    const start = '2026-12-15T04:59:30Z';
    await page.clock.install({ time: start });
    await mockBackend(page, ['recruitment']);
    const api = await appointmentsBackend(page, { now: start, points: [POINT_FIXED] });
    used.push(api);
    seedToday(api);
    await openIntake(page);
    await expect(page.getByRole('heading', { level: 2, name: /14 de diciembre de 2026/ })).toBeVisible();
    await expect(row(page, LINE_1).getByRole('button', { name: RECORD })).toBeVisible();

    api.setNow('2026-12-15T05:00:10Z');
    await page.clock.runFor(40_000);

    await expect(page.getByRole('heading', { level: 2, name: /15 de diciembre de 2026/ })).toBeVisible();
    await expect(page.getByLabel('Hoy')).toBeChecked();
    await expect(page.getByText('No hay citas para este día')).toBeVisible();
    await page.getByLabel('Ayer').check();
    await expect(row(page, LINE_1)).toContainText('08:00');
    await expect(page.getByRole('button', { name: RECORD })).toHaveCount(0);
    await expect(row(page, LINE_1)).toContainText('La donación se registra el día de la cita.');
    expect(posts(api)).toHaveLength(0);
  });

  test('a device two days ahead of the service gets 400 on the date: the screen says so, and the retry counts the days again', async ({ page }) => {
    // The device says Wednesday the 16th; the service says Monday the 14th, so the 16th is outside its window of three days.
    const device = '2026-12-16T15:00:00Z';
    await page.clock.setFixedTime(device);
    await mockBackend(page, ['recruitment']);
    const api = await appointmentsBackend(page, { now: MONDAY, points: [POINT_FIXED] });
    used.push(api);
    seedToday(api);
    const asked: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname === '/api/v1/appointments' && request.method() === 'GET') asked.push(url.searchParams.get('date') ?? '');
    });

    await page.goto('/staff/intake');
    await expect(h1(page, 'Recepción de donantes')).toBeFocused();

    const alert = page.getByRole('alert');
    await expect(alert).toContainText('Esa fecha ya no se puede consultar: solo están ayer, hoy y mañana.');
    await expect(page.getByRole('table')).toHaveCount(0);
    expect(asked[0]).toBe('2026-12-16');
    await expectNoSeriousA11yViolations(page);

    // The service clock was the one that was behind: the same day is accepted on the retry.
    api.setNow(device);
    await alert.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByText('No hay citas para este día')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(asked.at(-1)).toBe('2026-12-16');
  });
});

for (const width of [320, 360]) {
  test(`layout at ${width} px: no horizontal scroll with the dialog open, and every control is at least 44 px tall`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    const api = await setup(page);
    seedToday(api);
    await page.goto('/staff/intake');
    await expect(h1(page, 'Recepción de donantes')).toBeFocused();
    await expect(page.getByRole('article').first()).toBeVisible();
    const tall = async (locators: Locator[]) => {
      for (const locator of locators) expect((await locator.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    };

    expect(await noHorizontalScroll(page)).toBe(true);
    await tall(await page.getByRole('button', { name: RECORD }).all());
    await tall(await page.getByRole('button', { name: 'Actualizar' }).all());
    // The row of a radio is the touch target.
    await tall(await page.locator('.choice').all());

    await page.getByRole('button', { name: RECORD }).first().click();
    expect(await noHorizontalScroll(page)).toBeTruthy();
    await tall(await dialog(page, 'Registrar donación').getByRole('button').all());
    await DIALOG(page).getByRole('button', { name: 'Registrar donación' }).click();
    await expect(dialog(page, 'Donación registrada')).toBeVisible();
    expect(await noHorizontalScroll(page)).toBe(true);
    await tall(await dialog(page, 'Donación registrada').getByRole('button').all());
  });
}

test.describe('a device in Asia/Tokyo', () => {
  test.use({ timezoneId: 'Asia/Tokyo' });

  test('still shows Ecuador hours and the right «hoy»: it is already Tuesday there, and Monday here', async ({ page }) => {
    const api = await setup(page, { now: MONDAY_AFTERNOON });
    seedToday(api);
    await page.goto('/staff/intake');
    expect(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)).toBe('Asia/Tokyo');
    await expect(h1(page, 'Recepción de donantes')).toBeFocused();

    await expect(page.getByLabel('Hoy')).toBeChecked();
    await expect(page.getByRole('heading', { level: 2, name: /14 de diciembre de 2026/ })).toBeVisible();
    await expect(row(page, LINE_1)).toContainText('08:00');
    await expect(row(page, LINE_1).getByRole('button', { name: RECORD })).toBeVisible();

    // A day later by the clock of the device is «Mañana» here too: Tuesday the 15th has no appointments.
    await page.getByLabel('Mañana').check();
    await expect(page.getByRole('heading', { level: 2, name: /15 de diciembre de 2026/ })).toBeVisible();
    await expect(page.getByText('No hay citas para este día')).toBeVisible();
  });
});

test('with several points the staff member chooses one: nothing is chosen before, and nothing is remembered', async ({ page }) => {
  const api = await setup(page, { all: true });
  seedToday(api);
  await page.goto('/staff/intake');
  await expect(h1(page, 'Recepción de donantes')).toBeFocused();
  await expect(page.getByText('Elige un punto para ver sus citas.')).toBeVisible();

  await page.getByLabel('Punto de donación').selectOption({ label: 'Cruz Roja Quito' });

  await expect(row(page, LINE_1)).toBeVisible();
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
});
