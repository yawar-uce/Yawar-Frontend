import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { POINT_FIXED } from '@yawar/shared/testing';
import { _electron, expect, type ElectronApplication, type Page } from '@playwright/test';
import { test } from '../../web/e2e-mock/fixtures';
import { APPOINTMENTS_NOW, appointmentsBackend } from '../../web/e2e-mock/appointmentsBackend';
import { mockBackend } from '../../web/e2e-mock/mockBackend';

// Move and cancel an appointment (HU-08, YAW-239) in the Electron window, against the stateful simulation of
// ms-appointments (web/e2e-mock/appointmentsBackend.ts). The same flows run in the browser
// (web/e2e-mock/appointments.mock.spec.ts) and in the phone profile (mobile/e2e-mock/appointments.mock.spec.ts).
const APP = 'http://localhost:5180';
const MON_0800 = POINT_FIXED.freeSlots[0];
const MON_0830 = POINT_FIXED.freeSlots[1];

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

test('reschedule: choose another slot and confirm with If-Match', async () => {
  const api = await open('/donor/appointments');
  api.seed(MON_0800.id);
  await page.reload();

  await page.getByRole('button', { name: 'Reprogramar la cita el lunes 14 de diciembre a las 08:00' }).click();
  await dialog('Reprograma tu cita').getByRole('button', { name: 'Reprogramar para el lunes 14 de diciembre a las 08:30, 1 cupo' }).click();
  await dialog('Confirma la reprogramación').getByRole('button', { name: 'Confirmar reprogramación' }).click();
  await expect(dialog('Tu cita se reprogramó')).toBeVisible();

  expect(api.calls.find((call) => call.method === 'PUT')?.ifMatch).toBe('"0"');
  expect(api.active()[0].slotId).toBe(MON_0830.id);
  expect(api.violations()).toEqual([]);
});

test('cancel: asks first and frees the place', async () => {
  const api = await open('/donor/appointments');
  api.seed(MON_0800.id);
  await page.reload();

  await page.getByRole('button', { name: 'Cancelar cita el lunes 14 de diciembre a las 08:00' }).click();
  await dialog('¿Cancelar tu cita?').getByRole('button', { name: 'Sí, cancelar cita' }).click();

  await expect(page.getByText(/^Cancelaste tu cita en Cruz Roja Quito/)).toBeVisible();
  expect(api.active()).toHaveLength(0);
  expect(api.free(MON_0800.id)).toBe(MON_0800.free);
});
