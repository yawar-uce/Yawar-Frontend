import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { POINT_FIXED } from '@yawar/shared/testing';
import { _electron, expect, type ElectronApplication, type Page } from '@playwright/test';
import { test } from '../../web/e2e-mock/fixtures';
import { APPOINTMENTS_NOW, appointmentsBackend } from '../../web/e2e-mock/appointmentsBackend';
import { mockBackend } from '../../web/e2e-mock/mockBackend';

// Book an appointment (HU-07, YAW-239) in the Electron window, against the stateful simulation of
// ms-appointments (web/e2e-mock/appointmentsBackend.ts). The same flows run in the browser
// (web/e2e-mock/appointments.mock.spec.ts) and in the phone profile (mobile/e2e-mock/appointments.mock.spec.ts).
const APP = 'http://localhost:5180';
const MON_0800 = POINT_FIXED.freeSlots[0];
const MON_0830 = POINT_FIXED.freeSlots[1];
const SLOT_0800 = 'Reservar el lunes 14 de diciembre a las 08:00, 3 cupos';
const SLOT_0830 = 'Reservar el lunes 14 de diciembre a las 08:30, 1 cupo';

let userData: string;
let app: ElectronApplication;
let page: Page;

test.beforeEach(async () => {
  userData = await mkdtemp(path.join(tmpdir(), 'yawar-e2e-mock-'));
  const args = [`--user-data-dir=${userData}`];
  // The sandbox helper of the npm download is not set up on Linux runners.
  if (process.platform === 'linux') args.push('--no-sandbox');
  app = await _electron.launch({ args: [...args, '.'] });
  page = await app.firstWindow();
});

test.afterEach(async () => {
  await app.close();
  await rm(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

/** The services are routed once the window exists, so the first load is repeated with them in place. The clock is 12 December 2026. */
async function open(path: string) {
  await page.clock.setFixedTime(APPOINTMENTS_NOW);
  await mockBackend(app.context(), ['donor'], APP);
  const api = await appointmentsBackend(app.context(), { origin: APP });
  await page.goto(`${APP}${path}`);
  return api;
}

const dialog = (name: string) => page.getByRole('dialog', { name });

test('book in three steps: choose the slot, confirm, read the appointment', async () => {
  const api = await open('/donor/points');

  await page.getByRole('button', { name: SLOT_0800 }).click();
  await expect(dialog('Confirma tu reserva').getByText('08:00 (hora de Ecuador)')).toBeVisible();
  await dialog('Confirma tu reserva').getByRole('button', { name: 'Confirmar reserva' }).click();

  await expect(dialog('Tu cita está reservada')).toContainText('el lunes 14 de diciembre a las 08:00');
  expect(api.active()).toHaveLength(1);
  expect(api.free(MON_0800.id)).toBe(MON_0800.free - 1);
  expect(api.calls.find((call) => call.method === 'POST')?.idempotencyKey).toMatch(/^[A-Za-z0-9._:-]{8,64}$/);
  expect(api.violations()).toEqual([]);
});

test('«Ver mis citas» is an in-app navigation: it stays in the window and opens no other', async () => {
  await open('/donor/points');
  await page.getByRole('button', { name: SLOT_0800 }).click();
  await dialog('Confirma tu reserva').getByRole('button', { name: 'Confirmar reserva' }).click();

  await dialog('Tu cita está reservada').getByRole('link', { name: 'Ver mis citas' }).click();

  // The navigation guard of the main process only lets the app's own origin load in the window (and sends other links to
  // the system browser): the route changes in the same window.
  await expect(page.getByRole('heading', { level: 1, name: 'Mis citas' })).toBeFocused();
  expect(page.url()).toBe(`${APP}/donor/appointments`);
  expect(app.windows()).toHaveLength(1);
});

test('409 slot-full: the last place goes to another donor between choosing and confirming', async () => {
  const api = await open('/donor/points');
  await page.getByRole('button', { name: SLOT_0830 }).click();
  api.takeElsewhere(MON_0830.id);

  await dialog('Confirma tu reserva').getByRole('button', { name: 'Confirmar reserva' }).click();

  await expect(page.getByRole('alert')).toContainText('Ese cupo ya no está disponible.');
  await dialog('Confirma tu reserva').getByRole('button', { name: 'Ver otros horarios' }).click();
  await expect(page.getByRole('button', { name: SLOT_0800 })).toBeFocused();
  await expect(page.getByRole('button', { name: SLOT_0830 })).toHaveCount(0);
  expect(api.appointments()).toHaveLength(0);
});
