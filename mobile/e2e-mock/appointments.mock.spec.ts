import { POINT_FIXED } from '@yawar/shared/testing';
import { expect, type Page } from '@playwright/test';
import { test } from '../../web/e2e-mock/fixtures';
import { APPOINTMENTS_NOW, appointmentsBackend } from '../../web/e2e-mock/appointmentsBackend';
import { mockBackend } from '../../web/e2e-mock/mockBackend';

// Book an appointment (HU-07, YAW-239) in the phone profile of the Android bundle, against the
// stateful simulation of ms-appointments (web/e2e-mock/appointmentsBackend.ts). The same flows run in the browser
// (web/e2e-mock/appointments.mock.spec.ts) and in the desktop window (desktop/e2e-mock/appointments.mock.spec.ts).
const ORIGIN = 'http://localhost:4174';
const MON_0800 = POINT_FIXED.freeSlots[0];
const MON_0830 = POINT_FIXED.freeSlots[1];
const SLOT_0800 = 'Reservar el lunes 14 de diciembre a las 08:00, 3 cupos';
const SLOT_0830 = 'Reservar el lunes 14 de diciembre a las 08:30, 1 cupo';

/** Signs in (this build has no silent check) and returns the simulated services. The clock is Saturday 12 December 2026. */
async function signIn(page: Page) {
  await page.clock.setFixedTime(APPOINTMENTS_NOW);
  await mockBackend(page, ['donor'], ORIGIN);
  const api = await appointmentsBackend(page, { origin: ORIGIN });
  await page.goto('/donor');
  await page.getByRole('main').getByRole('button', { name: 'Iniciar sesión' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Portal del donante' })).toBeVisible();
  return api;
}

async function openPoints(page: Page) {
  await page.getByRole('link', { name: 'Puntos de donación', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Puntos de donación' })).toBeVisible();
}

const dialog = (page: Page, name: string) => page.getByRole('dialog', { name });
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('book in three taps: choose the slot, confirm, read the appointment', async ({ page }) => {
  const api = await signIn(page);
  await openPoints(page);

  await page.getByRole('button', { name: SLOT_0800 }).tap();
  await expect(dialog(page, 'Confirma tu reserva').getByText('08:00 (hora de Ecuador)')).toBeVisible();
  expect(await fits(page)).toBe(true);
  await dialog(page, 'Confirma tu reserva').getByRole('button', { name: 'Confirmar reserva' }).tap();

  await expect(dialog(page, 'Tu cita está reservada')).toContainText('el lunes 14 de diciembre a las 08:00');
  expect(api.active()).toHaveLength(1);
  expect(api.free(MON_0800.id)).toBe(MON_0800.free - 1);
  const post = api.calls.find((call) => call.method === 'POST');
  expect(post?.idempotencyKey).toMatch(/^[A-Za-z0-9._:-]{8,64}$/);
  expect(api.violations()).toEqual([]);
});

test('409 slot-full: the last place goes to another donor between choosing and confirming', async ({ page }) => {
  const api = await signIn(page);
  await openPoints(page);
  await page.getByRole('button', { name: SLOT_0830 }).tap();
  api.takeElsewhere(MON_0830.id);

  await dialog(page, 'Confirma tu reserva').getByRole('button', { name: 'Confirmar reserva' }).tap();

  await expect(page.getByRole('alert')).toContainText('Ese cupo ya no está disponible.');
  await dialog(page, 'Confirma tu reserva').getByRole('button', { name: 'Ver otros horarios' }).tap();
  await expect(page.getByRole('button', { name: SLOT_0800 })).toBeFocused();
  await expect(page.getByRole('button', { name: SLOT_0830 })).toHaveCount(0);
  expect(api.appointments()).toHaveLength(0);
});
