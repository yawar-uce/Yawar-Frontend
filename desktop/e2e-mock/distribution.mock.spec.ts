import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DISTRIBUTION_NOW, REQUEST_ABANDONED, REQUEST_EXPIRING, REQUEST_RESERVED } from '@yawar/shared/testing/distribution';
import { _electron, expect, type ElectronApplication, type Page } from '@playwright/test';
import { distributionBackend } from '../../web/e2e-mock/distributionBackend';
import { test } from '../../web/e2e-mock/fixtures';
import { inventoryBackend } from '../../web/e2e-mock/inventoryBackend';
import { mockBackend } from '../../web/e2e-mock/mockBackend';

// The blood requests (ms-distribution) in the Electron window, against the simulated service written from the contract
// (web/e2e-mock/distributionBackend.ts). The same flows run in the browser (web/e2e-mock/distribution.mock.spec.ts) and in the
// phone profile (mobile/e2e-mock/distribution.mock.spec.ts).
const APP = 'http://localhost:5180';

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

/** The services are routed once the window exists, so the first load is repeated with them in place. */
async function open(to: string, roles: string[]) {
  await page.clock.setFixedTime(DISTRIBUTION_NOW);
  await mockBackend(app.context(), roles, APP);
  await inventoryBackend(app.context(), { origin: APP });
  const api = await distributionBackend(app.context(), { origin: APP });
  await page.goto(`${APP}${to}`);
  return api;
}

const badge = () => page.locator('.inv-unit-head .inv-badge');
const confirm = (name: string) => page.getByRole('dialog').getByRole('button', { name }).click();

async function fill(priority: string) {
  await page.getByLabel('Tipo de sangre').selectOption({ label: 'O-' });
  await page.getByLabel('Componente').selectOption({ label: 'Glóbulos rojos' });
  await page.getByLabel('Cantidad de unidades').fill('2');
  await page.getByLabel('Prioridad').selectOption({ label: priority });
  await page.getByRole('button', { name: 'Enviar solicitud' }).click();
}

test('the hospital asks for an emergency, sees it RESERVED and cancels it', async () => {
  const api = await open('/staff/requests/new', ['hospital']);
  await fill('Emergencia');
  await confirm('Confirmar emergencia');

  await expect(badge()).toHaveText('Reservada');
  await page.getByRole('button', { name: 'Cancelar solicitud' }).click();
  await confirm('Cancelar solicitud');

  await expect(badge()).toHaveText('Cancelada');
  expect(api.writes().map((write) => write.path.split('/').pop())).toEqual(['requests', 'cancel']);
});

test('logistics registers a request for a hospital, dispatches it and confirms the delivery', async () => {
  const api = await open('/staff/requests', ['logistics']);
  const first = page.getByRole('table').locator('tbody').getByRole('row').first();
  await expect(first).toContainText(`Solicitud ${REQUEST_EXPIRING.id.slice(0, 8)}`);
  await expect(first).toContainText('La reserva vence pronto');
  await page.getByRole('link', { name: 'Registrar solicitud para un hospital' }).click();
  await page.getByLabel('Hospital').selectOption({ label: 'Hospital Carlos Andrade Marín (Quito)' });
  await fill('Urgente');

  await expect(badge()).toHaveText('Reservada');
  await page.getByRole('button', { name: 'Despachar' }).click();
  await confirm('Despachar');
  await expect(badge()).toHaveText('Despachada');
  await page.getByRole('button', { name: 'Confirmar entrega' }).click();
  await confirm('Confirmar entrega');

  await expect(badge()).toHaveText('Entregada');
  expect(api.writes().map((write) => write.ifMatch)).toEqual([null, '"2"', '"4"']);
});

test('the auditor reads why a request failed, with no button that writes', async () => {
  const api = await open(`/staff/requests/${REQUEST_ABANDONED.id}`, ['auditor']);
  await expect(page.getByText(/La reserva venció varias veces sin que nadie la despachara/).first()).toBeVisible();

  await page.goto(`${APP}/staff/requests/${REQUEST_RESERVED.id}`);

  await expect(page.getByText('Tu rol solo permite consultar las solicitudes.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Despachar|Confirmar|Cancelar/ })).toHaveCount(0);
  expect(api.writes()).toEqual([]);
});

test('a hospital cannot read the request of another hospital: the window says it was not found', async () => {
  await open(`/staff/requests/${REQUEST_EXPIRING.id}`, ['hospital']);

  await expect(page.getByText('No pudimos cargar la solicitud')).toBeVisible();
  await expect(page.getByText(/Solicitud no encontrada/)).toBeVisible();
});
