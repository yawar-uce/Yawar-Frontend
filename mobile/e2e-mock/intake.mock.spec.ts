import { POINT_FIXED } from '@yawar/shared/testing';
import { expect, type Page } from '@playwright/test';
import { test } from '../../web/e2e-mock/fixtures';
import { appointmentsBackend } from '../../web/e2e-mock/appointmentsBackend';
import { mockBackend } from '../../web/e2e-mock/mockBackend';

// Record the donation of an appointment at intake (HU-11, YAW-240) in the phone profile of the Android bundle, against the
// stateful simulation of ms-appointments (web/e2e-mock/appointmentsBackend.ts). The same flows run in the browser
// (web/e2e-mock/intake.mock.spec.ts) and in the desktop window (desktop/e2e-mock/intake.mock.spec.ts).
const ORIGIN = 'http://localhost:4174';
/** Monday 14 December 2026, 07:30 in Ecuador: the 08:00 slot of the fixture is today. */
const MONDAY = '2026-12-14T12:30:00Z';
const MON_0800 = POINT_FIXED.freeSlots[0];
const LINE_1 = '000 001';

/** Signs in (this build has no silent check) as recruitment and opens the reception from the dashboard card. */
async function openIntake(page: Page, roles = ['recruitment']) {
  await page.clock.setFixedTime(MONDAY);
  await mockBackend(page, roles, ORIGIN);
  const api = await appointmentsBackend(page, { origin: ORIGIN, now: MONDAY, points: [POINT_FIXED] });
  api.seed(MON_0800.id);
  api.seed(MON_0800.id);
  await page.goto('/staff');
  await page.getByRole('main').getByRole('button', { name: 'Iniciar sesión' }).click();
  return api;
}

const card = (page: Page, reference: string) => page.getByRole('article').filter({ hasText: reference });
const dialog = (page: Page) => page.getByRole('dialog', { name: /^(Registrar donación|Donación registrada)$/ });
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('record a donation in three taps: choose the line, confirm, read the result', async ({ page }) => {
  const api = await openIntake(page);
  await page.getByRole('link', { name: /Registrar donación/ }).tap();
  await expect(page.getByRole('heading', { level: 1, name: 'Recepción de donantes' })).toBeVisible();
  await expect(card(page, LINE_1)).toContainText('08:00');
  expect(await fits(page)).toBe(true);

  await card(page, LINE_1).getByRole('button', { name: /^Registrar donación/ }).tap();
  expect(await fits(page)).toBe(true);
  await dialog(page).getByRole('button', { name: 'Registrar donación' }).tap();

  await expect(dialog(page).getByText('Donación registrada: código 0 0 0 0 0 1, 08:00. La cita quedó completada.')).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Cerrar', exact: true }).tap();
  await expect(card(page, LINE_1)).toContainText('Donación registrada');
  expect(api.donations()).toHaveLength(1);
  const post = api.calls.find((call) => call.method === 'POST');
  expect(post?.idempotencyKey).toMatch(/^[A-Za-z0-9._:-]{8,64}$/);
  expect(api.violations()).toEqual([]);
});

test('not eligible: «Puede donar desde el 4 de marzo de 2027.» and nothing is recorded', async ({ page }) => {
  const api = await openIntake(page);
  await page.getByRole('link', { name: /Registrar donación/ }).tap();
  await card(page, LINE_1).getByRole('button', { name: /^Registrar donación/ }).tap();
  api.notEligibleToday('2027-03-04');

  await dialog(page).getByRole('button', { name: 'Registrar donación' }).tap();

  await expect(dialog(page).getByRole('status')).toContainText('Puede donar desde el 4 de marzo de 2027.');
  expect(api.donations()).toHaveLength(0);
  expect(await fits(page)).toBe(true);
  expect(api.violations()).toEqual([]);
});
