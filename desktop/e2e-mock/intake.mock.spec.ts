import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { POINT_FIXED } from '@yawar/shared/testing';
import { _electron, expect, type ElectronApplication, type Page } from '@playwright/test';
import { test } from '../../web/e2e-mock/fixtures';
import { appointmentsBackend } from '../../web/e2e-mock/appointmentsBackend';
import { mockBackend } from '../../web/e2e-mock/mockBackend';

// Record the donation of an appointment at intake (HU-11, YAW-240) in the Electron window, against the stateful simulation of
// ms-appointments (web/e2e-mock/appointmentsBackend.ts). The same flows run in the browser (web/e2e-mock/intake.mock.spec.ts)
// and in the phone profile (mobile/e2e-mock/intake.mock.spec.ts).
const APP = 'http://localhost:5180';
/** Monday 14 December 2026, 07:30 in Ecuador: the 08:00 slot of the fixture is today. */
const MONDAY = '2026-12-14T12:30:00Z';
const MON_0800 = POINT_FIXED.freeSlots[0];
const LINE_1 = '000 001';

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

/** The services are routed once the window exists, so the first load is repeated with them in place. Recruitment, with two bookings of today. */
async function open(roles = ['recruitment']) {
  await page.clock.setFixedTime(MONDAY);
  await mockBackend(app.context(), roles, APP);
  const api = await appointmentsBackend(app.context(), { origin: APP, now: MONDAY, points: [POINT_FIXED] });
  api.seed(MON_0800.id);
  api.seed(MON_0800.id);
  await page.goto(`${APP}/staff/intake`);
  return api;
}

const row = (reference: string) => page.getByRole('row').filter({ hasText: reference });
const dialog = () => page.getByRole('dialog', { name: /^(Registrar donación|Donación registrada)$/ });

test('record a donation: choose the line, confirm, read the result; the row says «Donación registrada»', async () => {
  const api = await open();
  await expect(page.getByRole('heading', { level: 1, name: 'Recepción de donantes' })).toBeFocused();
  await expect(row(LINE_1)).toContainText('08:00');

  await row(LINE_1).getByRole('button', { name: /^Registrar donación/ }).click();
  await expect(dialog().getByText('Desde aquí no se puede deshacer.')).toBeVisible();
  await dialog().getByRole('button', { name: 'Registrar donación' }).click();

  await expect(dialog().getByText('Donación registrada: código 0 0 0 0 0 1, 08:00. La cita quedó completada.')).toBeVisible();
  await dialog().getByRole('button', { name: 'Cerrar', exact: true }).click();
  await expect(row(LINE_1)).toContainText('Donación registrada');
  expect(api.donations()).toHaveLength(1);
  const post = api.calls.find((call) => call.method === 'POST');
  expect(post?.idempotencyKey).toMatch(/^[A-Za-z0-9._:-]{8,64}$/);
  expect(api.violations()).toEqual([]);
});

test('a lost answer: the retry sends the same key and only one donation exists', async () => {
  const api = await open();
  await row(LINE_1).getByRole('button', { name: /^Registrar donación/ }).click();
  api.loseNextPostAnswer();

  await dialog().getByRole('button', { name: 'Registrar donación' }).click();
  await expect(dialog().getByRole('status')).toContainText('no sabemos si la donación quedó registrada');
  await dialog().getByRole('button', { name: 'Reintentar' }).click();

  await expect(dialog().getByText(/Donación registrada: código 0 0 0 0 0 1/)).toBeVisible();
  const keys = api.calls.filter((call) => call.method === 'POST').map((call) => call.idempotencyKey);
  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);
  expect(api.donations()).toHaveLength(1);
  expect(api.violations()).toEqual([]);
});

test('the administrator cannot open the reception: the not-authorised page, and no request is sent', async () => {
  const api = await open(['administrator']);

  await expect(page.getByRole('heading', { level: 1, name: 'Acceso no autorizado' })).toBeVisible();
  expect(api.calls.filter((call) => call.path === '/api/v1/appointments')).toHaveLength(0);
});
