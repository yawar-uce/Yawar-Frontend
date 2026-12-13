import { POINT_FIXED, POINT_TEMPORARY } from '@yawar/shared/testing';
import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { test } from './fixtures';
import { chooseTheme } from './themeToggle';
import { expectNoSeriousA11yViolations } from './a11y';
import { APPOINTMENTS_NOW, appointmentsBackend, type AppointmentsBackend } from './appointmentsBackend';
import { mockBackend } from './mockBackend';

// Book, move and cancel an appointment (HU-07, HU-08, YAW-239) against a simulated ms-appointments that keeps state: places per
// slot, one active appointment per donor, ETag versions and the Idempotency-Key store (appointmentsBackend.ts). The clock of
// the page is fixed to Saturday 12 December 2026, 10:00 in Ecuador, so the slots of Monday the 14th stay in the future.

const MON_0800 = POINT_FIXED.freeSlots[0];
const MON_0830 = POINT_FIXED.freeSlots[1];
const FRI_1830 = POINT_FIXED.freeSlots[2];
const SLOT_0800 = 'Reservar el lunes 14 de diciembre a las 08:00, 3 cupos';
const SLOT_0830 = 'Reservar el lunes 14 de diciembre a las 08:30, 1 cupo';
const MOVE_0830 = 'Reprogramar para el lunes 14 de diciembre a las 08:30, 1 cupo';
const KEY = /^[A-Za-z0-9._:-]{8,64}$/;

const used: AppointmentsBackend[] = [];
test.afterEach(() => {
  // Every body the simulated service served matched the OpenAPI snapshot.
  for (const backend of used.splice(0)) expect(backend.violations()).toEqual([]);
});

async function setup(page: Page, options: Parameters<typeof appointmentsBackend>[1] = {}) {
  await page.clock.setFixedTime(APPOINTMENTS_NOW);
  await mockBackend(page);
  const api = await appointmentsBackend(page, options);
  used.push(api);
  return api;
}

const h1 = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name });
const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const posts = (api: AppointmentsBackend) => api.calls.filter((call) => call.method === 'POST');

async function openPoints(page: Page) {
  await page.goto('/donor/points');
  await expect(h1(page, 'Puntos de donación')).toBeFocused();
  await expect(page.getByRole('button', { name: SLOT_0800 })).toBeVisible();
}

async function openAppointments(page: Page) {
  await page.goto('/donor/appointments');
  await expect(h1(page, 'Mis citas')).toBeFocused();
}

/** Steps 1 and 2 of booking: choose the slot, then confirm. Returns the number of presses the donor made. */
async function book(page: Page, slotName = SLOT_0800) {
  await page.getByRole('button', { name: slotName }).click();
  await dialog(page, 'Confirma tu reserva').getByRole('button', { name: 'Confirmar reserva' }).click();
  return 2;
}

test.describe('book', () => {
  test('takes three steps: choose the slot, confirm, read the appointment; the server holds one appointment and one place less', async ({ page }) => {
    const api = await setup(page);
    await openPoints(page);
    let steps = 0;

    // Step 1: a free slot of a point, as a button.
    await page.getByRole('button', { name: SLOT_0800 }).click();
    steps += 1;
    // Step 2: point, address, day and Ecuador hour, then confirm.
    const confirm = dialog(page, 'Confirma tu reserva');
    await expect(confirm.getByText('Cruz Roja Quito', { exact: true })).toBeVisible();
    await expect(confirm.getByText('Av. Colombia y Elia Liut, Quito')).toBeVisible();
    await expect(confirm.getByText('Lunes 14 de diciembre', { exact: true })).toBeVisible();
    await expect(confirm.getByText('08:00 (hora de Ecuador)')).toBeVisible();
    await expect(confirm.getByRole('button', { name: 'Confirmar reserva' })).toBeFocused();
    expect(posts(api)).toHaveLength(0);
    await confirm.getByRole('button', { name: 'Confirmar reserva' }).click();
    steps += 1;
    // Step 3: the appointment, with the way to "Mis citas".
    const done = dialog(page, 'Tu cita está reservada');
    await expect(done.getByText('Tu cita quedó reservada en Cruz Roja Quito el lunes 14 de diciembre a las 08:00 (hora de Ecuador).')).toBeVisible();
    steps += 1;

    expect(steps).toBe(3);
    expect(posts(api)).toHaveLength(1);
    expect(posts(api)[0].idempotencyKey).toMatch(KEY);
    expect(posts(api)[0].body).toEqual({ slotId: MON_0800.id });
    expect(api.active()).toHaveLength(1);
    expect(api.free(MON_0800.id)).toBe(MON_0800.free - 1);

    await done.getByRole('link', { name: 'Ver mis citas' }).click();
    await expect(h1(page, 'Mis citas')).toBeFocused();
    const mine = page.getByRole('article', { name: 'Cruz Roja Quito' });
    await expect(mine.getByText('Reservada', { exact: true })).toBeVisible();
    await expect(mine.getByText('Lunes 14 de diciembre de 2026 a las 08:00')).toBeVisible();
  });

  test('closing the success dialog shows the slots without the place that was taken, and says where the appointment is', async ({ page }) => {
    const api = await setup(page);
    await openPoints(page);
    await book(page, SLOT_0830);

    await dialog(page, 'Tu cita está reservada').getByRole('button', { name: 'Cerrar', exact: true }).click();

    await expect(page.getByText('Tu cita quedó reservada en Cruz Roja Quito el lunes 14 de diciembre a las 08:30 (hora de Ecuador).')).toBeVisible();
    await expect(page.getByRole('button', { name: SLOT_0830 })).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 2, name: 'Cruz Roja Quito' })).toBeFocused();
    expect(api.free(MON_0830.id)).toBe(0);
  });

  test('409 slot-full: the last place goes to another donor between choosing and confirming', async ({ page }) => {
    const api = await setup(page);
    await openPoints(page);
    await page.getByRole('button', { name: SLOT_0830 }).click();
    api.takeElsewhere(MON_0830.id);

    await dialog(page, 'Confirma tu reserva').getByRole('button', { name: 'Confirmar reserva' }).click();

    await expect(page.getByRole('alert')).toContainText('Ese cupo ya no está disponible.');
    await dialog(page, 'Confirma tu reserva').getByRole('button', { name: 'Ver otros horarios' }).click();
    await expect(page.getByText('Ese cupo ya no está disponible. Actualizamos los horarios de Cruz Roja Quito: elige otro.')).toBeVisible();
    // The alternatives of the same day: the focus is on the other slot of Monday the 14th.
    await expect(page.getByRole('button', { name: SLOT_0800 })).toBeFocused();
    await expect(page.getByRole('button', { name: SLOT_0830 })).toHaveCount(0);
    expect(api.appointments()).toHaveLength(0);

    // The donor takes an alternative: that is a new intent, with a new key.
    await book(page);
    await expect(dialog(page, 'Tu cita está reservada')).toBeVisible();
    const keys = posts(api).map((call) => call.idempotencyKey);
    expect(keys).toHaveLength(2);
    expect(keys[1]).not.toBe(keys[0]);
    expect(api.active()).toHaveLength(1);
  });

  test('409 already-booked: explains it and leads to "Mis citas"', async ({ page }) => {
    const api = await setup(page);
    api.seed(FRI_1830.id);
    await openPoints(page);
    await book(page);

    await expect(page.getByRole('alert')).toContainText('Ya tienes una cita activa');
    await dialog(page, 'Confirma tu reserva').getByRole('link', { name: 'Ver mis citas' }).click();
    await expect(h1(page, 'Mis citas')).toBeFocused();
    expect(api.active()).toHaveLength(1);
  });

  test('422 not-eligible: «Puedes donar desde el 4 de marzo de 2027.» stays on the page after the dialog closes', async ({ page }) => {
    const api = await setup(page);
    api.notEligibleUntil('2027-03-04');
    await openPoints(page);
    await book(page);

    await expect(page.getByRole('alert')).toHaveText('Puedes donar desde el 4 de marzo de 2027.');
    await dialog(page, 'Confirma tu reserva').getByRole('button', { name: 'Cerrar', exact: true }).click();

    await expect(page.getByText('Puedes donar desde el 4 de marzo de 2027.')).toBeVisible();
    expect(api.appointments()).toHaveLength(0);
  });

  test('422 not-eligible without a date gives the generic message, and no date is invented', async ({ page }) => {
    const api = await setup(page);
    api.notEligibleUntil('2027-03-04', false);
    await openPoints(page);
    await book(page);

    await expect(page.getByRole('alert')).toContainText('no se cumple el intervalo entre donaciones');
    await expect(page.getByText(/Puedes donar desde/)).toHaveCount(0);
  });

  test('409 donor-not-ready: «Estamos preparando tu cuenta…», repeats by itself with the same key, then books', async ({ page }) => {
    const api = await setup(page);
    api.donorNotReady(2);
    await openPoints(page);

    await book(page);

    await expect(page.getByText('Estamos preparando tu cuenta…')).toBeVisible();
    await expect(dialog(page, 'Tu cita está reservada')).toBeVisible({ timeout: 15_000 });
    const keys = posts(api).map((call) => call.idempotencyKey);
    expect(keys).toHaveLength(3);
    expect(new Set(keys).size).toBe(1);
    expect(api.active()).toHaveLength(1);
  });

  test('409 donor-not-ready for good: after a few repeats a clear message and a manual retry with the same key', async ({ page }) => {
    const api = await setup(page);
    api.donorNotReady(4);
    await openPoints(page);

    await book(page);

    await expect(page.getByRole('alert')).toContainText('Todavía estamos preparando tu cuenta', { timeout: 20_000 });
    expect(posts(api)).toHaveLength(4);
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await expect(dialog(page, 'Tu cita está reservada')).toBeVisible();
    expect(new Set(posts(api).map((call) => call.idempotencyKey)).size).toBe(1);
    expect(api.active()).toHaveLength(1);
  });

  test('503 busy-try-again: repeats after Retry-After with the same key', async ({ page }) => {
    const api = await setup(page);
    api.busy(1);
    await openPoints(page);

    await book(page);

    await expect(dialog(page, 'Tu cita está reservada')).toBeVisible({ timeout: 15_000 });
    expect(posts(api)).toHaveLength(2);
    expect(new Set(posts(api).map((call) => call.idempotencyKey)).size).toBe(1);
    expect(api.active()).toHaveLength(1);
  });

  test('a lost answer: the retry sends the SAME key, and the server holds one appointment and took one place', async ({ page }) => {
    const api = await setup(page);
    api.loseNextPostAnswer();
    await openPoints(page);

    await book(page);

    await expect(page.getByRole('alert')).toContainText('no sabemos si tu cita quedó reservada');
    // The first request was applied: the server already holds the appointment the app did not hear about.
    expect(api.active()).toHaveLength(1);
    await page.getByRole('button', { name: 'Reintentar' }).click();

    await expect(dialog(page, 'Tu cita está reservada')).toBeVisible();
    const keys = posts(api).map((call) => call.idempotencyKey);
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
    expect(api.active()).toHaveLength(1);
    expect(api.appointments()).toHaveLength(1);
    expect(api.free(MON_0800.id)).toBe(MON_0800.free - 1);
  });

  test('double submit: a double click on "Confirmar reserva" sends one request', async ({ page }) => {
    const api = await setup(page);
    await openPoints(page);
    await page.getByRole('button', { name: SLOT_0800 }).click();

    await dialog(page, 'Confirma tu reserva').getByRole('button', { name: 'Confirmar reserva' }).dblclick();

    await expect(dialog(page, 'Tu cita está reservada')).toBeVisible();
    expect(posts(api)).toHaveLength(1);
    expect(api.active()).toHaveLength(1);
  });

  test('keyboard only: Tab to a slot, Enter, Enter to confirm, Enter on "Ver mis citas"', async ({ page }) => {
    const api = await setup(page);
    await openPoints(page);

    const slot = page.getByRole('button', { name: SLOT_0800 });
    for (let presses = 0; presses < 30; presses += 1) {
      if (await slot.evaluate((element) => element === document.activeElement)) break;
      await page.keyboard.press('Tab');
    }
    await expect(slot).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog(page, 'Confirma tu reserva').getByRole('button', { name: 'Confirmar reserva' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog(page, 'Tu cita está reservada').getByRole('link', { name: 'Ver mis citas' })).toBeFocused();
    await page.keyboard.press('Enter');

    await expect(h1(page, 'Mis citas')).toBeFocused();
    expect(api.active()).toHaveLength(1);
  });

  test('Escape closes the confirmation without booking and returns the focus to the slot', async ({ page }) => {
    const api = await setup(page);
    await openPoints(page);
    const slot = page.getByRole('button', { name: SLOT_0800 });
    await slot.focus();
    await page.keyboard.press('Enter');
    await expect(dialog(page, 'Confirma tu reserva')).toBeVisible();

    await page.keyboard.press('Escape');

    await expect(dialog(page, 'Confirma tu reserva')).toHaveCount(0);
    await expect(slot).toBeFocused();
    expect(posts(api)).toHaveLength(0);
  });

  test('staff see the slots as text: no booking controls', async ({ page }) => {
    await page.clock.setFixedTime(APPOINTMENTS_NOW);
    await mockBackend(page, ['recruitment']);
    used.push(await appointmentsBackend(page));
    await page.goto('/donor/points');
    await expect(page.getByRole('article', { name: 'Cruz Roja Quito' })).toBeVisible();

    await expect(page.getByRole('button', { name: /^Reservar/ })).toHaveCount(0);
  });
});

test.describe('my appointments, cancel and reschedule', () => {
  test('cancel: asks first, frees the place, announces it and moves the appointment to the history', async ({ page }) => {
    const api = await setup(page);
    const seeded = api.seed(MON_0800.id);
    await openAppointments(page);

    await page.getByRole('button', { name: 'Cancelar cita el lunes 14 de diciembre a las 08:00' }).click();
    const ask = dialog(page, '¿Cancelar tu cita?');
    await expect(ask.getByText('el cupo vuelve a quedar libre')).toBeVisible();
    expect(api.active()).toHaveLength(1);
    await ask.getByRole('button', { name: 'Sí, cancelar cita' }).click();

    await expect(page.getByText('Cancelaste tu cita en Cruz Roja Quito el lunes 14 de diciembre a las 08:00 (hora de Ecuador). El cupo quedó libre.')).toBeVisible();
    await expect(h1(page, 'Mis citas')).toBeFocused();
    await expect(page.getByText('Cancelada por ti')).toBeVisible();
    await expect(page.getByRole('button', { name: /Cancelar cita|Reprogramar/ })).toHaveCount(0);
    expect(api.active()).toHaveLength(0);
    expect(api.appointments()[0].id).toBe(seeded.id);
    expect(api.free(MON_0800.id)).toBe(MON_0800.free);
    expect(api.calls.filter((call) => call.method === 'DELETE')).toHaveLength(1);
  });

  test('cancel: "No, mantener cita" changes nothing', async ({ page }) => {
    const api = await setup(page);
    api.seed(MON_0800.id);
    await openAppointments(page);
    const opener = page.getByRole('button', { name: 'Cancelar cita el lunes 14 de diciembre a las 08:00' });
    await opener.focus();
    await page.keyboard.press('Enter');

    await dialog(page, '¿Cancelar tu cita?').getByRole('button', { name: 'No, mantener cita' }).click();

    await expect(dialog(page, '¿Cancelar tu cita?')).toHaveCount(0);
    await expect(opener).toBeFocused();
    expect(api.active()).toHaveLength(1);
    expect(api.calls.some((call) => call.method === 'DELETE')).toBe(false);
  });

  test('cancel: a 503 offers to repeat and the second try cancels', async ({ page }) => {
    const api = await setup(page);
    api.seed(MON_0800.id);
    await openAppointments(page);
    api.busy(1);

    await page.getByRole('button', { name: 'Cancelar cita el lunes 14 de diciembre a las 08:00' }).click();
    await dialog(page, '¿Cancelar tu cita?').getByRole('button', { name: 'Sí, cancelar cita' }).click();
    await expect(page.getByRole('alert')).toContainText('tu cita no cambió');
    await page.getByRole('button', { name: 'Reintentar' }).click();

    await expect(page.getByText(/^Cancelaste tu cita/)).toBeVisible();
    expect(api.active()).toHaveLength(0);
  });

  test('reschedule: choose another slot, confirm with If-Match, and the old place is freed', async ({ page }) => {
    const api = await setup(page);
    const seeded = api.seed(MON_0800.id);
    await openAppointments(page);

    await page.getByRole('button', { name: 'Reprogramar la cita el lunes 14 de diciembre a las 08:00' }).click();
    const picker = dialog(page, 'Reprograma tu cita');
    // The point of the appointment first, without the slot it already has.
    await expect(picker.getByRole('heading', { level: 3 }).first()).toHaveText('Cruz Roja Quito (tu punto)');
    await expect(picker.getByRole('button', { name: /a las 08:00,/ })).toHaveCount(0);
    await picker.getByRole('button', { name: MOVE_0830 }).click();
    const confirm = dialog(page, 'Confirma la reprogramación');
    await expect(confirm.getByText('08:30 (hora de Ecuador)')).toBeVisible();
    await confirm.getByRole('button', { name: 'Confirmar reprogramación' }).click();
    await expect(dialog(page, 'Tu cita se reprogramó')).toContainText('Tu cita se reprogramó para Cruz Roja Quito el lunes 14 de diciembre a las 08:30 (hora de Ecuador).');
    await dialog(page, 'Tu cita se reprogramó').getByRole('button', { name: 'Cerrar', exact: true }).click();

    await expect(page.getByText('Lunes 14 de diciembre de 2026 a las 08:30')).toBeVisible();
    await expect(h1(page, 'Mis citas')).toBeFocused();
    const puts = api.calls.filter((call) => call.method === 'PUT');
    expect(puts).toHaveLength(1);
    expect(puts[0].ifMatch).toBe('"0"');
    expect(puts[0].body).toEqual({ slotId: MON_0830.id });
    expect(api.appointments()).toHaveLength(1);
    expect(api.appointments()[0]).toMatchObject({ id: seeded.id, slotId: MON_0830.id, version: 1 });
    expect(api.free(MON_0800.id)).toBe(MON_0800.free);
    expect(api.free(MON_0830.id)).toBe(0);
  });

  test('reschedule to another point: the other points come after the own one', async ({ page }) => {
    const api = await setup(page);
    api.seed(MON_0800.id);
    await openAppointments(page);

    await page.getByRole('button', { name: 'Reprogramar la cita el lunes 14 de diciembre a las 08:00' }).click();
    const picker = dialog(page, 'Reprograma tu cita');
    await expect(picker.getByRole('heading', { level: 3 })).toHaveText(['Cruz Roja Quito (tu punto)', 'Jornada Universidad Central']);
    await picker.getByRole('button', { name: /^Reprogramar para el miércoles 16 de diciembre a las 09:00/ }).click();
    await dialog(page, 'Confirma la reprogramación').getByRole('button', { name: 'Confirmar reprogramación' }).click();
    await dialog(page, 'Tu cita se reprogramó').getByRole('button', { name: 'Cerrar', exact: true }).click();

    await expect(page.getByRole('article', { name: POINT_TEMPORARY.name })).toBeVisible();
    expect(api.active()[0].pointId).toBe(POINT_TEMPORARY.id);
  });

  test('reschedule 412: the appointment changed elsewhere, so it is read again and asked again with the new ETag', async ({ page }) => {
    const api = await setup(page);
    const seeded = api.seed(MON_0800.id);
    await openAppointments(page);
    await page.getByRole('button', { name: 'Reprogramar la cita el lunes 14 de diciembre a las 08:00' }).click();
    await dialog(page, 'Reprograma tu cita').getByRole('button', { name: MOVE_0830 }).click();
    api.editElsewhere(seeded.id);

    await dialog(page, 'Confirma la reprogramación').getByRole('button', { name: 'Confirmar reprogramación' }).click();

    await expect(page.getByText('Tu cita cambió desde otro dispositivo')).toBeVisible();
    await dialog(page, 'Confirma la reprogramación').getByRole('button', { name: 'Confirmar reprogramación' }).click();
    await expect(dialog(page, 'Tu cita se reprogramó')).toBeVisible();
    expect(api.calls.filter((call) => call.method === 'PUT').map((call) => call.ifMatch)).toEqual(['"0"', '"1"']);
    expect(api.active()[0].slotId).toBe(MON_0830.id);
  });

  test('reschedule 409 slot-full: back to the choice, with the slots read again and the place gone', async ({ page }) => {
    const api = await setup(page);
    api.seed(MON_0800.id);
    await openAppointments(page);
    await page.getByRole('button', { name: 'Reprogramar la cita el lunes 14 de diciembre a las 08:00' }).click();
    await dialog(page, 'Reprograma tu cita').getByRole('button', { name: MOVE_0830 }).click();
    api.takeElsewhere(MON_0830.id);

    await dialog(page, 'Confirma la reprogramación').getByRole('button', { name: 'Confirmar reprogramación' }).click();

    const picker = dialog(page, 'Reprograma tu cita');
    await expect(picker.getByText('Ese cupo ya no está disponible. Elige otro horario.')).toBeVisible();
    await expect(picker.getByRole('button', { name: MOVE_0830 })).toHaveCount(0);
    await expect(picker.getByRole('button', { name: /^Reprogramar para/ }).first()).toBeFocused();
    expect(api.active()[0].slotId).toBe(MON_0800.id);
  });

  test('reschedule 422 not-eligible: says from which day she can donate and goes back to the choice of slot', async ({ page }) => {
    const api = await setup(page);
    api.seed(MON_0800.id);
    api.notEligibleUntil('2027-03-04');
    await openAppointments(page);
    await page.getByRole('button', { name: 'Reprogramar la cita el lunes 14 de diciembre a las 08:00' }).click();
    await dialog(page, 'Reprograma tu cita').getByRole('button', { name: MOVE_0830 }).click();

    await dialog(page, 'Confirma la reprogramación').getByRole('button', { name: 'Confirmar reprogramación' }).click();

    const picker = dialog(page, 'Reprograma tu cita');
    await expect(picker.getByText('Puedes donar desde el 4 de marzo de 2027. Elige un horario desde ese día.')).toBeVisible();
    expect(api.active()[0].slotId).toBe(MON_0800.id);
  });

  test('empty: no appointments says so and leads to the points', async ({ page }) => {
    await setup(page);
    await openAppointments(page);

    await expect(page.getByText('Aún no tienes citas.')).toBeVisible();
    await page.getByRole('link', { name: 'Ver puntos de donación' }).click();
    await expect(h1(page, 'Puntos de donación')).toBeFocused();
  });
});

// One zone ahead of Ecuador (Tokyo, UTC+9) and one behind it (Los Angeles, UTC-8 in December): the hours and the day of the
// appointment are always those of Ecuador, and so is the day of the not-eligible notice.
for (const timezoneId of ['Asia/Tokyo', 'America/Los_Angeles']) {
  test.describe(`a device in ${timezoneId}`, () => {
    test.use({ timezoneId });

    test('the hours stay in Ecuador time in the slots, the confirmation and Mis citas', async ({ page }) => {
      await setup(page);
      await openPoints(page);
      expect(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)).toBe(timezoneId);

      await page.getByRole('button', { name: SLOT_0800 }).click();
      await expect(dialog(page, 'Confirma tu reserva').getByText('08:00 (hora de Ecuador)')).toBeVisible();
      await dialog(page, 'Confirma tu reserva').getByRole('button', { name: 'Confirmar reserva' }).click();
      await expect(dialog(page, 'Tu cita está reservada')).toContainText('el lunes 14 de diciembre a las 08:00');
      await dialog(page, 'Tu cita está reservada').getByRole('link', { name: 'Ver mis citas' }).click();

      await expect(page.getByText('Lunes 14 de diciembre de 2026 a las 08:00')).toBeVisible();
    });

    test('the not-eligible notice names the same calendar day as in Ecuador', async ({ page }) => {
      const api = await setup(page);
      api.notEligibleUntil('2027-03-04');
      await openPoints(page);

      await book(page);

      await expect(page.getByRole('alert')).toHaveText('Puedes donar desde el 4 de marzo de 2027.');
    });
  });
}

test.describe('Escape twice while the booking is in flight', () => {
  test('the answer still shows the appointment, and the slots keep working', async ({ page }) => {
    const api = await setup(page);
    api.delayNextPost(1500);
    await openPoints(page);
    await page.getByRole('button', { name: SLOT_0800 }).click();
    await dialog(page, 'Confirma tu reserva').getByRole('button', { name: 'Confirmar reserva' }).click();

    // Chromium treats a second Escape as one the page cannot cancel: the dialog must stay on the screen all the same.
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    await expect(dialog(page, 'Tu cita está reservada')).toBeVisible();
    expect(posts(api)).toHaveLength(1);
    await dialog(page, 'Tu cita está reservada').getByRole('button', { name: 'Cerrar', exact: true }).click();
    // A later click on another slot opens its dialog: the page is not left inert behind a closed dialog.
    await page.getByRole('button', { name: SLOT_0830 }).click();
    await expect(dialog(page, 'Confirma tu reserva')).toBeVisible();
  });
});

// RN-04 and HU-10 scenario 2: closing a point cancels the future appointments booked at it (the product owner decided it applies;
// contracts/README.md, question 9). A staff member and a donor share one simulated service (`attach`).
test.describe('a point that closes with bookings', () => {
  /** A staff member of recruitment on the list of points, served by the same simulated ms-appointments as the donor. */
  async function staffOnPoints(context: BrowserContext, api: AppointmentsBackend) {
    const staff = await context.newPage();
    await staff.clock.setFixedTime(APPOINTMENTS_NOW);
    const backend = await mockBackend(staff, ['recruitment']);
    backend.managePoints([POINT_FIXED, POINT_TEMPORARY]);
    await api.attach(staff);
    await staff.goto('/staff/points');
    await expect(h1(staff, 'Gestión de puntos')).toBeVisible();
    return staff;
  }

  const closePointOf = async (staff: Page, name: string) => {
    await staff.getByRole('button', { name: `Cerrar punto ${name}` }).click();
    const confirm = dialog(staff, '¿Cerrar este punto?');
    await expect(confirm).toContainText('Las citas ya reservadas en este punto se cancelarán y cada donante lo verá en «Mis citas».');
    await confirm.getByRole('button', { name: 'Cerrar punto' }).click();
    await expect(confirm).toHaveCount(0);
  };

  test('staff closes the point: the booked appointment shows as cancelled because the point closed, and no place is given back', async ({ page, context }) => {
    const api = await setup(page);
    await openPoints(page);
    await book(page);
    await dialog(page, 'Tu cita está reservada').getByRole('button', { name: 'Cerrar', exact: true }).click();
    expect(api.active()).toHaveLength(1);
    const freeBefore = api.free(MON_0800.id);

    const staff = await staffOnPoints(context, api);
    await closePointOf(staff, 'Cruz Roja Quito');

    expect(api.active()).toHaveLength(0);
    expect(api.appointments()[0]).toMatchObject({ status: 'CANCELLED', cancelReason: 'POINT_CLOSED', version: 1 });
    expect(api.free(MON_0800.id)).toBe(freeBefore);

    await openAppointments(page);
    const mine = page.getByRole('article', { name: 'Cruz Roja Quito' });
    await expect(mine.getByText('Cancelada porque el punto cerró', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /^(Reprogramar|Cancelar cita)/ })).toHaveCount(0);
    await expectNoSeriousA11yViolations(page);
  });

  test('closing another point leaves the appointment of the donor reserved', async ({ page, context }) => {
    const api = await setup(page);
    await openPoints(page);
    await book(page);
    await dialog(page, 'Tu cita está reservada').getByRole('button', { name: 'Cerrar', exact: true }).click();

    const staff = await staffOnPoints(context, api);
    await closePointOf(staff, POINT_TEMPORARY.name);

    expect(api.appointments()[0]).toMatchObject({ status: 'BOOKED', version: 0 });
    await openAppointments(page);
    await expect(page.getByRole('article', { name: 'Cruz Roja Quito' }).getByText('Reservada', { exact: true })).toBeVisible();
  });
});

async function theme(page: Page, label: string) {
  await chooseTheme(page, label);
}

for (const name of ['Claro', 'Oscuro']) {
  test(`a11y: no serious violations in the ${name} theme on each screen and dialog`, async ({ page }) => {
    const api = await setup(page);
    await openPoints(page);
    await theme(page, name);
    await expectNoSeriousA11yViolations(page);

    await page.getByRole('button', { name: SLOT_0800 }).click();
    await expect(dialog(page, 'Confirma tu reserva')).toBeVisible();
    await expectNoSeriousA11yViolations(page);

    await dialog(page, 'Confirma tu reserva').getByRole('button', { name: 'Confirmar reserva' }).click();
    await expect(dialog(page, 'Tu cita está reservada')).toBeVisible();
    await expectNoSeriousA11yViolations(page);

    // A failure inside the dialog.
    await dialog(page, 'Tu cita está reservada').getByRole('button', { name: 'Cerrar', exact: true }).click();
    api.notEligibleUntil('2027-03-04');
    await page.getByRole('button', { name: SLOT_0830 }).click();
    await dialog(page, 'Confirma tu reserva').getByRole('button', { name: 'Confirmar reserva' }).click();
    await expect(page.getByRole('alert')).toContainText('Puedes donar desde');
    await expectNoSeriousA11yViolations(page);
    await dialog(page, 'Confirma tu reserva').getByRole('button', { name: 'Cerrar', exact: true }).click();
    await expectNoSeriousA11yViolations(page);

    await openAppointments(page);
    await theme(page, name);
    await expectNoSeriousA11yViolations(page);

    await page.getByRole('button', { name: 'Reprogramar la cita el lunes 14 de diciembre a las 08:00' }).click();
    await expect(dialog(page, 'Reprograma tu cita').getByRole('button', { name: /^Reprogramar para/ }).first()).toBeVisible();
    await expectNoSeriousA11yViolations(page);
    await dialog(page, 'Reprograma tu cita').getByRole('button', { name: /^Reprogramar para/ }).first().click();
    await expect(dialog(page, 'Confirma la reprogramación')).toBeVisible();
    await expectNoSeriousA11yViolations(page);
    await dialog(page, 'Confirma la reprogramación').getByRole('button', { name: 'Elegir otro horario' }).click();
    await dialog(page, 'Reprograma tu cita').getByRole('button', { name: 'Cerrar', exact: true }).click();

    await page.getByRole('button', { name: 'Cancelar cita el lunes 14 de diciembre a las 08:00' }).click();
    await expect(dialog(page, '¿Cancelar tu cita?')).toBeVisible();
    await expectNoSeriousA11yViolations(page);
  });
}

for (const width of [320, 360]) {
  test(`layout at ${width} px: no horizontal scroll with the dialogs open, and every control is at least 44 px tall`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    const api = await setup(page);
    await openPoints(page);
    const tall = async (locators: Locator[]) => {
      for (const locator of locators) expect((await locator.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    };
    expect(await noHorizontalScroll(page)).toBe(true);
    await tall(await page.getByRole('button', { name: /^Reservar el / }).all());

    await page.getByRole('button', { name: SLOT_0800 }).click();
    expect(await noHorizontalScroll(page)).toBe(true);
    await tall(await dialog(page, 'Confirma tu reserva').getByRole('button').all());
    await dialog(page, 'Confirma tu reserva').getByRole('button', { name: 'Confirmar reserva' }).click();
    await expect(dialog(page, 'Tu cita está reservada')).toBeVisible();
    expect(await noHorizontalScroll(page)).toBe(true);
    await tall(await dialog(page, 'Tu cita está reservada').getByRole('link').all());
    await dialog(page, 'Tu cita está reservada').getByRole('link', { name: 'Ver mis citas' }).click();

    await expect(h1(page, 'Mis citas')).toBeFocused();
    expect(await noHorizontalScroll(page)).toBe(true);
    await tall(await page.getByRole('button', { name: /Reprogramar|Cancelar cita/ }).all());

    await page.getByRole('button', { name: 'Reprogramar la cita el lunes 14 de diciembre a las 08:00' }).click();
    await expect(dialog(page, 'Reprograma tu cita').getByRole('button', { name: /^Reprogramar para/ }).first()).toBeVisible();
    expect(await noHorizontalScroll(page)).toBe(true);
    await tall(await dialog(page, 'Reprograma tu cita').getByRole('button').all());
    await dialog(page, 'Reprograma tu cita').getByRole('button', { name: 'Cerrar', exact: true }).click();

    await page.getByRole('button', { name: 'Cancelar cita el lunes 14 de diciembre a las 08:00' }).click();
    expect(await noHorizontalScroll(page)).toBe(true);
    await tall(await dialog(page, '¿Cancelar tu cita?').getByRole('button').all());
    expect(api.active()).toHaveLength(1);
  });
}
