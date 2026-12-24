import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CHAIN_DELIVERED, CHAIN_DISCARDED, CHAIN_INCOMPLETE, TRACE_NOW } from '@yawar/shared/testing/traceability';
import { _electron, expect, type ElectronApplication, type Page } from '@playwright/test';
import { test } from '../../web/e2e-mock/fixtures';
import { inventoryBackend } from '../../web/e2e-mock/inventoryBackend';
import { mockBackend } from '../../web/e2e-mock/mockBackend';
import { traceabilityBackend } from '../../web/e2e-mock/traceabilityBackend';

// The traceability (ms-traceability, HU-38) in the Electron window, against the simulated service written from the contract. The
// same flows run in the browser (web/e2e-mock/traceability.mock.spec.ts) and in the phone profile (mobile/e2e-mock).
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
  await page.clock.setFixedTime(TRACE_NOW);
  await mockBackend(app.context(), roles, APP);
  await inventoryBackend(app.context(), { origin: APP });
  const api = await traceabilityBackend(app.context(), { origin: APP });
  await page.goto(`${APP}${to}`);
  return api;
}

const steps = () => page.getByRole('region', { name: 'Línea de tiempo' }).getByRole('listitem');

test('logistics follows a unit in the window and never sees the donor', async () => {
  const api = await open('/staff/traceability', ['logistics']);
  await expect(page.getByRole('table')).toBeVisible();
  await page.getByRole('link', { name: `Unidad ${CHAIN_DELIVERED.unitId.slice(0, 8)}` }).click();

  await expect(steps()).toHaveCount(8);
  await expect(page.getByRole('main')).not.toContainText(/donante/i);
  expect(api.calls.join()).not.toContain('donorId');
});

test('the auditor sees what a chain lacks and the other units of a donor', async () => {
  await open(`/staff/traceability/units/${CHAIN_INCOMPLETE.unitId}`, ['auditor']);
  await expect(page.getByText('La cadena está incompleta')).toBeVisible();
  await expect(steps()).toHaveCount(3);

  await page.goto(`${APP}/staff/traceability/units/${CHAIN_DELIVERED.unitId}`);
  await expect(page.getByRole('region', { name: 'Otras unidades del donante' }).getByRole('link', { name: `Unidad ${CHAIN_DISCARDED.unitId.slice(0, 8)}` })).toBeVisible();
});

test('the auditor checks the ledger', async () => {
  await open('/staff/traceability/events', ['auditor']);
  await page.getByRole('button', { name: 'Verificar integridad' }).click();
  await expect(page.getByText('El registro está íntegro')).toBeVisible();
});
