import { POINT_FIXED } from '@yawar/shared/testing';
import { expect, type Page } from '@playwright/test';
import { test } from '../../web/e2e-mock/fixtures';
import { APPOINTMENTS_NOW, appointmentsBackend } from '../../web/e2e-mock/appointmentsBackend';
import { mockBackend } from '../../web/e2e-mock/mockBackend';

// Move and cancel an appointment (HU-08, YAW-239) in the phone profile of the Android bundle, against the
// stateful simulation of ms-appointments (web/e2e-mock/appointmentsBackend.ts). The same flows run in the browser
// (web/e2e-mock/appointments.mock.spec.ts) and in the desktop window (desktop/e2e-mock/appointments.mock.spec.ts).
const ORIGIN = 'http://localhost:4174';
const MON_0800 = POINT_FIXED.freeSlots[0];
const MON_0830 = POINT_FIXED.freeSlots[1];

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

async function openAppointments(page: Page) {
  await page.getByRole('link', { name: /^Mis citas/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Mis citas' })).toBeVisible();
}

const dialog = (page: Page, name: string) => page.getByRole('dialog', { name });
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('reschedule: choose another slot and confirm with If-Match', async ({ page }) => {
  const api = await signIn(page);
  api.seed(MON_0800.id);
  await openAppointments(page);

  await page.getByRole('button', { name: 'Reprogramar la cita el lunes 14 de diciembre a las 08:00' }).tap();
  await dialog(page, 'Reprograma tu cita').getByRole('button', { name: 'Reprogramar para el lunes 14 de diciembre a las 08:30, 1 cupo' }).tap();
  expect(await fits(page)).toBe(true);
  await dialog(page, 'Confirma la reprogramación').getByRole('button', { name: 'Confirmar reprogramación' }).tap();
  await expect(dialog(page, 'Tu cita se reprogramó')).toBeVisible();

  const put = api.calls.find((call) => call.method === 'PUT');
  expect(put?.ifMatch).toBe('"0"');
  expect(api.active()[0].slotId).toBe(MON_0830.id);
  expect(api.violations()).toEqual([]);
});

test('cancel: asks first and frees the place', async ({ page }) => {
  const api = await signIn(page);
  api.seed(MON_0800.id);
  await openAppointments(page);

  await page.getByRole('button', { name: 'Cancelar cita el lunes 14 de diciembre a las 08:00' }).tap();
  await dialog(page, '¿Cancelar tu cita?').getByRole('button', { name: 'Sí, cancelar cita' }).tap();

  await expect(page.getByText(/^Cancelaste tu cita en Cruz Roja Quito/)).toBeVisible();
  expect(api.active()).toHaveLength(0);
  expect(api.free(MON_0800.id)).toBe(MON_0800.free);
  expect(await fits(page)).toBe(true);
});
