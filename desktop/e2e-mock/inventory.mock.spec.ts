import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { INVENTORY_NOW, UNIT_QUARANTINE_TYPED, UNIT_UNTYPED } from '@yawar/shared/testing/inventory';
import { _electron, expect, type ElectronApplication, type Page } from '@playwright/test';
import { test } from '../../web/e2e-mock/fixtures';
import { coldChainBackend } from '../../web/e2e-mock/coldChainBackend';
import { inventoryBackend } from '../../web/e2e-mock/inventoryBackend';
import { mockBackend } from '../../web/e2e-mock/mockBackend';

// The inventory (ms-inventory) in the Electron window, against the simulated service written from the contract
// (web/e2e-mock/inventoryBackend.ts). The same flows run in the browser (web/e2e-mock/inventory.mock.spec.ts) and in the phone
// profile (mobile/e2e-mock/inventory.mock.spec.ts).
const APP = 'http://localhost:5180';
const short = (unit: { id: string }) => unit.id.slice(0, 8);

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
  await page.clock.setFixedTime(INVENTORY_NOW);
  await mockBackend(app.context(), roles, APP);
  await coldChainBackend(app.context(), { origin: APP });
  const api = await inventoryBackend(app.context(), { origin: APP });
  await page.goto(`${APP}${to}`);
  return api;
}

const value = (label: string) => page.locator('dl > div').filter({ has: page.locator('dt', { hasText: new RegExp(`^${label}$`) }) }).locator('dd');

test('logistics: finds the untyped unit in the table, releases it with its blood type and sees it available', async () => {
  const api = await open('/staff/inventory/units', ['logistics']);
  await expect(page.getByRole('heading', { level: 1, name: 'Unidades' })).toBeFocused();
  await expect(page.getByText('Mostrando 1–7 de 7 unidades')).toBeVisible();
  await page.getByLabel('Estado').selectOption({ label: 'En cuarentena' });
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect(page.getByText('Mostrando 1–2 de 2 unidades')).toBeVisible();

  await page.getByRole('table').getByRole('link', { name: `Unidad ${short(UNIT_UNTYPED)}` }).click();

  await expect(value('Tipo de sangre')).toHaveText('Sin tipificar');
  await page.getByRole('button', { name: 'Liberar unidad' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Tipo de sangre').selectOption({ label: 'A+' });
  await dialog.getByRole('button', { name: 'Liberar unidad' }).click();

  await expect(page.getByText('Unidad liberada: ya está disponible.')).toBeVisible();
  await expect(value('Estado')).toHaveText('Disponible');
  // The release is the second entry of the history.
  const history = page.getByRole('region', { name: 'Historial' }).getByRole('listitem');
  await expect(history).toHaveCount(2);
  await expect(history.last()).toContainText(/En cuarentena.*pasa a.*Disponible/);
  await expect(value('Tipo de sangre')).toHaveText('A+');
  expect(api.writes()).toEqual([expect.objectContaining({ method: 'POST', path: `/api/v1/units/${UNIT_UNTYPED.id}/release`, body: { bloodType: 'A_POS' }, ifMatch: '"1"' })]);
  expect(api.violations()).toEqual([]);
});

test('action → visible rejection: a unit that expired meanwhile cannot be released and the window says why', async () => {
  const api = await open(`/staff/inventory/units/${UNIT_QUARANTINE_TYPED.id}`, ['logistics']);
  await page.getByRole('button', { name: 'Liberar unidad' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Tipo actual: B+. Déjalo así para mantenerlo.')).toBeVisible();
  api.expire(UNIT_QUARANTINE_TYPED.id);

  await dialog.getByRole('button', { name: 'Liberar unidad' }).click();

  const alert = page.getByRole('alert').filter({ hasText: 'La unidad está caducada' });
  await expect(alert).toContainText('La acción ya no está disponible para esta unidad.');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Liberar unidad' })).toHaveCount(0);
  expect(api.violations()).toEqual([]);
});

test('the hospital reads the stock but cannot open the units: the not-authorised page, and no unit is requested', async () => {
  const api = await open('/staff/stock', ['hospital']);
  await expect(page.getByRole('heading', { level: 1, name: 'Disponibilidad de sangre' })).toBeFocused();
  await expect(page.getByText('1 unidad disponible con estos filtros.')).toBeVisible();
  // The critical line is marked with words, and the combination that ran out is listed as «Agotado».
  await expect(page.getByRole('region', { name: 'Tipo O-' }).getByRole('listitem')).toContainText('Stock crítico');
  await expect(page.getByRole('region', { name: 'Tipo AB-' }).getByRole('listitem')).toContainText('Agotado');

  await page.goto(`${APP}/staff/inventory/units`);

  await expect(page.getByRole('heading', { level: 1, name: 'Acceso no autorizado' })).toBeVisible();
  expect(api.calls.filter((call) => call.path !== '/api/v1/stock')).toEqual([]);
});

test('the auditor reads a unit, its history and the thresholds with no button that writes', async () => {
  const api = await open(`/staff/inventory/units/${UNIT_UNTYPED.id}`, ['auditor']);
  const writeButtons = page.getByRole('button', { name: /Liberar|cuarentena|Descartar|Editar|Guardar/ });
  await expect(page.getByText('Tu rol solo permite consultar: no puedes cambiar el estado de las unidades.')).toBeVisible();
  await expect(writeButtons).toHaveCount(0);
  // A unit that was never released: its history is its creation, by the service.
  const history = page.getByRole('region', { name: 'Historial' }).getByRole('listitem');
  await expect(history).toHaveCount(1);
  await expect(history).toContainText('Estado inicial: En cuarentena');
  await expect(history).toContainText('Sistema');

  await page.goto(`${APP}/staff/inventory/thresholds`);

  await expect(page.getByText('Mínimo general 5, 2 reglas.')).toBeVisible();
  await expect(writeButtons).toHaveCount(0);
  expect(api.writes()).toEqual([]);
});
