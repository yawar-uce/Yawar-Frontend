import { INVENTORY_NOW, UNIT_AVAILABLE, UNIT_QUARANTINE_TYPED } from '@yawar/shared/testing/inventory';
import { expect, type Page } from '@playwright/test';
import { test } from '../../web/e2e-mock/fixtures';
import { coldChainBackend } from '../../web/e2e-mock/coldChainBackend';
import { inventoryBackend } from '../../web/e2e-mock/inventoryBackend';
import { mockBackend } from '../../web/e2e-mock/mockBackend';

// The inventory (ms-inventory) in the phone profile of the Android bundle, against the simulated service written from the
// contract (web/e2e-mock/inventoryBackend.ts). The phone loads the same web, so the writes are there too. The same flows run in
// the browser (web/e2e-mock/inventory.mock.spec.ts) and in the desktop window (desktop/e2e-mock/inventory.mock.spec.ts).
const ORIGIN = 'http://localhost:4174';
const short = (unit: { id: string }) => unit.id.slice(0, 8);

/** Signs in (this build has no silent check) with the roles and lands on the staff portal. */
async function signIn(page: Page, roles: string[], to = '/staff') {
  await page.clock.setFixedTime(INVENTORY_NOW);
  await mockBackend(page, roles, ORIGIN);
  await coldChainBackend(page, { origin: ORIGIN });
  const api = await inventoryBackend(page, { origin: ORIGIN });
  await page.goto(to);
  await page.getByRole('main').getByRole('button', { name: 'Iniciar sesión' }).tap();
  return api;
}

const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const value = (page: Page, label: string) => page.locator('dl > div').filter({ has: page.locator('dt', { hasText: new RegExp(`^${label}$`) }) }).locator('dd');

test('the hospital reads the available blood on the phone: cards by blood type, nothing overflows', async ({ page }) => {
  const api = await signIn(page, ['hospital']);
  await page.getByRole('link', { name: 'Disponibilidad de sangre' }).tap();

  await expect(page.getByRole('heading', { level: 1, name: 'Disponibilidad de sangre' })).toBeVisible();
  await expect(page.getByText('1 unidad disponible con estos filtros.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Tipo O-' })).toContainText('Glóbulos rojos');
  // The critical line is marked with words, and the combination that ran out is listed as «Agotado».
  await expect(page.getByRole('region', { name: 'Tipo O-' }).getByRole('listitem')).toContainText('Stock crítico');
  await expect(page.getByRole('region', { name: 'Tipo AB-' }).getByRole('listitem')).toContainText('Agotado');
  expect(await fits(page)).toBe(true);
  expect(api.calls.every((call) => call.path === '/api/v1/stock')).toBe(true);
  expect(api.violations()).toEqual([]);
});

test('logistics: the units are cards on the phone; opens one, sees its expiry and discards it after confirming', async ({ page }) => {
  const api = await signIn(page, ['logistics']);
  await page.getByRole('link', { name: 'Inventario' }).tap();
  await expect(page.getByText('1 disponibles, 2 en cuarentena, 1 por vencer.')).toBeVisible();
  await page.getByRole('link', { name: 'Ver unidades', exact: true }).tap();

  await expect(page.getByText('Mostrando 1–7 de 7 unidades')).toBeVisible();
  // One DOM: cards on a phone, never the table.
  await expect(page.getByRole('table')).toHaveCount(0);
  expect(await fits(page)).toBe(true);
  await page.getByRole('link', { name: `Unidad ${short(UNIT_AVAILABLE)}` }).tap();

  await expect(value(page, 'Estado')).toHaveText('Disponible');
  await expect(page.getByText('Esta unidad está por caducar.')).toBeVisible();
  expect(await fits(page)).toBe(true);
  await page.getByRole('button', { name: 'Descartar unidad' }).tap();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Motivo del descarte').selectOption({ label: 'Bolsa dañada' });
  expect(await fits(page)).toBe(true);
  await dialog.getByRole('button', { name: 'Descartar unidad' }).tap();

  await expect(page.getByText('Unidad descartada.')).toBeVisible();
  await expect(value(page, 'Estado')).toHaveText('Descartada');
  // The discard is the newest entry of the history, and the section fits the phone.
  const history = page.getByRole('region', { name: 'Historial' }).getByRole('listitem');
  await expect(history).toHaveCount(3);
  await expect(history.last()).toContainText('Motivo: Bolsa dañada');
  expect(await fits(page)).toBe(true);
  expect(api.writes()).toEqual([
    expect.objectContaining({ method: 'PATCH', path: `/api/v1/units/${UNIT_AVAILABLE.id}/state`, body: { status: 'DISCARDED', reason: 'DAMAGED' }, ifMatch: '"3"' }),
  ]);
  expect(api.violations()).toEqual([]);
});

test('action → visible rejection: a unit that expired meanwhile cannot be released and the phone says why', async ({ page }) => {
  const api = await signIn(page, ['logistics'], `/staff/inventory/units/${UNIT_QUARANTINE_TYPED.id}`);
  await page.getByRole('button', { name: 'Liberar unidad' }).tap();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Tipo actual: B+. Déjalo así para mantenerlo.')).toBeVisible();
  api.expire(UNIT_QUARANTINE_TYPED.id);

  await dialog.getByRole('button', { name: 'Liberar unidad' }).tap();

  const alert = page.getByRole('alert').filter({ hasText: 'La unidad está caducada' });
  await expect(alert).toContainText('La acción ya no está disponible para esta unidad.');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Liberar unidad' })).toHaveCount(0);
  expect(await fits(page)).toBe(true);
  expect(api.violations()).toEqual([]);
});

test('the hospital cannot open the units: after signing in, the not-authorised page, and no request is sent', async ({ page }) => {
  const api = await signIn(page, ['hospital'], '/staff/inventory/units');

  await expect(page.getByRole('heading', { level: 1, name: 'Acceso no autorizado' })).toBeVisible();
  expect(api.calls).toHaveLength(0);
});
