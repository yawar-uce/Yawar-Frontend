import { FRIDGE_RED } from '@yawar/shared/testing/coldChain';
import { BANK_QUITO, EXCURSION_ID, INVENTORY_NOW, UNIT_AVAILABLE, UNIT_QUARANTINE_TYPED, UNIT_UNTYPED } from '@yawar/shared/testing/inventory';
import { expect, type Page } from '@playwright/test';
import { test } from './fixtures';
import { expectNoSeriousA11yViolations } from './a11y';
import { coldChainBackend } from './coldChainBackend';
import { inventoryBackend, type InventoryBackend } from './inventoryBackend';
import { mockBackend } from './mockBackend';

// The inventory (ms-inventory): the hospital reads the aggregated stock; logistics, administration and audit read the summary,
// the units and the thresholds; only logistics changes a unit and only the administrator replaces the thresholds. The simulated
// service (inventoryBackend.ts) follows contracts/ms-inventory.openapi.yaml and every body it serves is checked against it.

const used: InventoryBackend[] = [];
test.afterEach(() => {
  for (const backend of used.splice(0)) expect(backend.violations()).toEqual([]);
});

async function setup(page: Page, roles: string[]) {
  await page.clock.setFixedTime(INVENTORY_NOW);
  await mockBackend(page, roles);
  // The release dialog lists the refrigerators of ms-cold-chain (logistics only).
  await coldChainBackend(page);
  const api = await inventoryBackend(page);
  used.push(api);
  return api;
}

const h1 = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const short = (unit: { id: string }) => unit.id.slice(0, 8);
const unitUrl = (unit: { id: string }) => `/staff/inventory/units/${unit.id}`;
/** The value next to a label of the data list of the detail. */
const value = (page: Page, label: string) => page.locator('dl > div').filter({ has: page.locator('dt', { hasText: new RegExp(`^${label}$`) }) }).locator('dd');
/** The entries of the «Historial» section of the detail. */
const historyItems = (page: Page) => page.getByRole('region', { name: 'Historial' }).getByRole('listitem');
const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

async function openUnit(page: Page, unit: { id: string }) {
  await page.goto(unitUrl(unit));
  await expect(page.getByRole('heading', { level: 2, name: `Unidad ${short(unit)}` })).toBeVisible();
}

test('hospital: sees the available blood by type and component, filters it, and cannot reach the units', async ({ page }) => {
  const api = await setup(page, ['hospital']);
  await page.goto('/staff');
  await page.getByRole('link', { name: 'Disponibilidad de sangre' }).click();

  await expect(h1(page, 'Disponibilidad de sangre')).toBeFocused();
  await expect(page.getByText('1 unidad disponible con estos filtros.')).toBeVisible();
  const card = page.getByRole('region', { name: 'Tipo O-' });
  await expect(card).toContainText('Glóbulos rojos · Cruz Roja Quito');
  // One unit where the minimum is 15: critical, said with words and not only with colour.
  await expect(card.getByRole('listitem')).toContainText('Stock crítico');
  await expect(card.getByRole('listitem')).toContainText('La primera caduca el');
  // A combination that ran out is still listed: «Agotado», critical and with no expiry date.
  const soldOut = page.getByRole('region', { name: 'Tipo AB-' }).getByRole('listitem');
  await expect(soldOut).toContainText('Glóbulos rojos');
  await expect(soldOut).toContainText('Agotado');
  await expect(soldOut).toContainText('Stock crítico');
  await expect(soldOut).not.toContainText('caduca');
  await expectNoSeriousA11yViolations(page);

  // A filter with no stock: the empty state, asked to the server.
  await page.getByLabel('Tipo de sangre', { exact: true }).selectOption({ label: 'AB+' });
  await expect(page.getByText('0 unidades disponibles con estos filtros.')).toBeVisible();
  expect(api.calls.at(-1)).toMatchObject({ path: '/api/v1/stock', query: { bloodType: 'AB_POS' } });

  // Nothing of the screen leads to a unit, and the address of the units is closed to a hospital.
  await expect(page.getByRole('main').getByRole('link', { name: /unidad/i })).toHaveCount(0);
  await page.goto('/staff/inventory/units');
  await expect(h1(page, 'Acceso no autorizado')).toBeVisible();
  expect(api.calls.filter((call) => call.path !== '/api/v1/stock')).toEqual([]);
});

test('logistics: from the summary filters the units in quarantine, opens the untyped one and releases it with its blood type', async ({ page }) => {
  const api = await setup(page, ['logistics']);
  await page.goto('/staff');
  await page.getByRole('link', { name: 'Inventario' }).click();

  await expect(h1(page, 'Resumen de inventario')).toBeFocused();
  await expect(page.getByText('1 disponibles, 2 en cuarentena, 1 por vencer.')).toBeVisible();
  // Every stock under its minimum is marked, the ones that ran out too.
  const critical = page.getByRole('region', { name: 'Existencias bajo el mínimo' }).getByRole('row');
  await expect(critical.filter({ hasText: 'Stock crítico' })).toHaveCount(6);
  await page.getByRole('link', { name: 'Ver unidades', exact: true }).click();

  await expect(h1(page, 'Unidades')).toBeFocused();
  await expect(page.getByText('Mostrando 1–7 de 7 unidades')).toBeVisible();
  await page.getByLabel('Estado').selectOption({ label: 'En cuarentena' });
  await page.getByLabel('Banco').selectOption({ label: 'Cruz Roja Quito' });
  await page.getByRole('button', { name: 'Filtrar' }).click();

  await expect(page.getByText('Mostrando 1–1 de 1 unidad')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`estado=QUARANTINE&banco=${BANK_QUITO}`));
  expect(api.calls.at(-1)).toMatchObject({ path: '/api/v1/units', query: { status: 'QUARANTINE', bankId: BANK_QUITO, page: '0', size: '20' } });
  await expectNoSeriousA11yViolations(page);

  await page.getByRole('link', { name: `Unidad ${short(UNIT_UNTYPED)}` }).click();

  await expect(h1(page, 'Detalle de unidad')).toBeFocused();
  await expect(value(page, 'Tipo de sangre')).toHaveText('Sin tipificar');
  await expect(value(page, 'Estado')).toHaveText('En cuarentena');
  await page.getByRole('button', { name: 'Liberar unidad' }).click();

  const dialog = page.getByRole('dialog');
  // The blood type is mandatory the first time: without it nothing is sent.
  await dialog.getByRole('button', { name: 'Liberar unidad' }).click();
  await expect(dialog.getByText('Confirma el tipo de sangre: la unidad aún no lo tiene.')).toBeVisible();
  expect(api.writes()).toEqual([]);
  await dialog.getByLabel('Tipo de sangre').selectOption({ label: 'O-' });
  await dialog.getByLabel('Refrigerador').selectOption({ label: FRIDGE_RED.label });
  await expectNoSeriousA11yViolations(page);
  await dialog.getByRole('button', { name: 'Liberar unidad' }).click();

  await expect(page.getByText('Unidad liberada: ya está disponible.')).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(value(page, 'Estado')).toHaveText('Disponible');
  await expect(value(page, 'Tipo de sangre')).toHaveText('O-');
  expect(api.writes()).toEqual([
    expect.objectContaining({ method: 'POST', path: `/api/v1/units/${UNIT_UNTYPED.id}/release`, body: { bloodType: 'O_NEG', fridgeId: FRIDGE_RED.id }, ifMatch: '"1"' }),
  ]);
  expect(api.unit(UNIT_UNTYPED.id)).toMatchObject({ status: 'AVAILABLE', bloodType: 'O_NEG', version: 2 });
});

test('logistics: discards a unit with its mandatory reason after confirming, and the unit admits no more changes', async ({ page }) => {
  const api = await setup(page, ['logistics']);
  await openUnit(page, UNIT_QUARANTINE_TYPED);
  await page.getByRole('button', { name: 'Descartar unidad' }).click();

  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Descartar una unidad es definitivo: no se puede deshacer.')).toBeVisible();
  // «Cancelar» has the focus: Enter by habit discards nothing.
  await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Descartar unidad' }).click();
  await expect(dialog.getByText('Elige el motivo del descarte.')).toBeVisible();
  expect(api.writes()).toEqual([]);

  await dialog.getByLabel('Motivo del descarte').selectOption({ label: 'Ruptura de la cadena de frío' });
  await dialog.getByLabel('Nota').fill('Puerta abierta toda la noche');
  await dialog.getByRole('button', { name: 'Descartar unidad' }).click();

  await expect(page.getByText('Unidad descartada.')).toBeVisible();
  await expect(value(page, 'Estado')).toHaveText('Descartada');
  await expect(value(page, 'Motivo del descarte')).toHaveText('Ruptura de la cadena de frío');
  await expect(page.getByText('Esta unidad ya no admite cambios de estado.')).toBeVisible();
  // The discard is the newest entry of the history, with its reason, its note and who did it.
  await expect(historyItems(page)).toHaveCount(4);
  await expect(historyItems(page).last()).toContainText('Motivo: Ruptura de la cadena de frío');
  await expect(historyItems(page).last()).toContainText('Nota: Puerta abierta toda la noche');
  await expect(historyItems(page).last()).toContainText('Personal · e2e-mock');
  await expect(page.getByRole('button', { name: /Liberar|cuarentena|Descartar/ })).toHaveCount(0);
  expect(api.writes()).toEqual([
    expect.objectContaining({
      method: 'PATCH',
      path: `/api/v1/units/${UNIT_QUARANTINE_TYPED.id}/state`,
      body: { status: 'DISCARDED', reason: 'COLD_CHAIN_BREACH', note: 'Puerta abierta toda la noche' },
      ifMatch: '"2"',
    }),
  ]);
});

test('action → visible rejection: releasing a unit that expired meanwhile shows the reason of the service and withdraws the action', async ({ page }) => {
  const api = await setup(page, ['logistics']);
  await openUnit(page, UNIT_QUARANTINE_TYPED);
  await page.getByRole('button', { name: 'Liberar unidad' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Tipo actual: B+. Déjalo así para mantenerlo.')).toBeVisible();
  // The unit passes its expiry on the server while the dialog is open.
  api.expire(UNIT_QUARANTINE_TYPED.id);

  await dialog.getByRole('button', { name: 'Liberar unidad' }).click();

  const alert = page.getByRole('alert').filter({ hasText: 'Unidad caducada' });
  await expect(alert).toBeVisible();
  await expect(alert).toContainText('La unidad ya caducó y no se puede liberar ni entregar.');
  await expect(alert).toContainText('La acción ya no está disponible para esta unidad.');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Esta unidad está caducada.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Liberar unidad' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Descartar unidad' })).toBeVisible();
  await expect(value(page, 'Estado')).toHaveText('En cuarentena');
  expect(api.writes()).toHaveLength(1);
  expect(api.unit(UNIT_QUARANTINE_TYPED.id)).toMatchObject({ status: 'QUARANTINE', version: 2 });
  await expectNoSeriousA11yViolations(page);
});

test('a unit somebody else changed: the 412 reloads it, says so and the action can be repeated with the new version', async ({ page }) => {
  const api = await setup(page, ['logistics']);
  await openUnit(page, UNIT_AVAILABLE);
  await page.getByRole('button', { name: 'Poner en cuarentena' }).click();
  const dialog = page.getByRole('dialog');
  api.change(UNIT_AVAILABLE.id, { fridgeId: null });

  await dialog.getByRole('button', { name: 'Poner en cuarentena' }).click();

  await expect(dialog.getByRole('alert')).toContainText('La unidad cambió, se recargaron los datos.');
  await expect(value(page, 'Refrigerador')).toHaveText('Sin asignar');
  await dialog.getByRole('button', { name: 'Poner en cuarentena' }).click();

  await expect(page.getByText('Unidad puesta en cuarentena.')).toBeVisible();
  await expect(value(page, 'Estado')).toHaveText('En cuarentena');
  expect(api.writes().map((write) => write.ifMatch)).toEqual(['"3"', '"4"']);
});

test('a write the gateway cut (504): the unit is read again before the action can be repeated', async ({ page }) => {
  const api = await setup(page, ['logistics']);
  await openUnit(page, UNIT_AVAILABLE);
  await page.getByRole('button', { name: 'Poner en cuarentena' }).click();
  const dialog = page.getByRole('dialog');
  api.failWrites(504);

  await dialog.getByRole('button', { name: 'Poner en cuarentena' }).click();

  await expect(dialog.getByRole('alert')).toContainText('No sabemos si el cambio se guardó.');
  expect(api.calls.filter((call) => call.method === 'GET' && call.path === `/api/v1/units/${UNIT_AVAILABLE.id}`).length).toBeGreaterThanOrEqual(2);
  await dialog.getByRole('button', { name: 'Poner en cuarentena' }).click();
  await expect(page.getByText('Unidad puesta en cuarentena.')).toBeVisible();
});

test('administrator: replaces the thresholds after confirming, and cannot change a unit', async ({ page }) => {
  const api = await setup(page, ['administrator']);
  await page.goto('/staff');
  await page.getByRole('link', { name: 'Umbrales de existencias' }).click();

  await expect(h1(page, 'Umbrales de existencias')).toBeFocused();
  await expect(page.getByText('Mínimo general 5, 2 reglas.')).toBeVisible();
  await page.getByRole('button', { name: 'Editar umbrales' }).click();
  await page.getByLabel('Mínimo general').fill('8');
  await page.getByRole('button', { name: 'Agregar regla' }).click();
  const added = page.getByRole('group', { name: 'Regla 3' });
  // A duplicate of rule 1 (every bank, O-) is refused by the form before anything is sent.
  await added.getByLabel('Tipo de sangre').selectOption({ label: 'O-' });
  await added.getByLabel('Mínimo').fill('4');
  await page.getByRole('button', { name: 'Guardar umbrales' }).click();
  await expect(added.getByText('Ya hay otra regla para este banco y tipo de sangre.')).toBeVisible();
  expect(api.writes()).toEqual([]);
  await expectNoSeriousA11yViolations(page);

  await added.getByLabel('Tipo de sangre').selectOption({ label: 'A+' });
  await page.getByRole('button', { name: 'Guardar umbrales' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Se reemplazará toda la configuración: mínimo general 8 y 3 reglas.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Reemplazar umbrales' }).click();

  await expect(page.getByText('Umbrales guardados.')).toBeVisible();
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(4);
  expect(api.writes()).toEqual([
    expect.objectContaining({
      method: 'PUT',
      path: '/api/v1/thresholds',
      ifMatch: '"2"',
      body: {
        defaultMinimum: 8,
        rules: [
          { bloodType: 'O_NEG', minimum: 10 },
          { bankId: BANK_QUITO, bloodType: 'O_NEG', minimum: 15 },
          { bloodType: 'A_POS', minimum: 4 },
        ],
      },
    }),
  ]);
  expect(api.thresholds()).toMatchObject({ defaultMinimum: 8, version: 3 });

  // The administrator reads a unit and is told why there is nothing to press.
  await openUnit(page, UNIT_AVAILABLE);
  await expect(page.getByText('Tu rol solo permite consultar: no puedes cambiar el estado de las unidades.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Liberar|cuarentena|Descartar/ })).toHaveCount(0);
});

test('auditor: reads the summary, the units, a unit and the thresholds, with no button that writes', async ({ page }) => {
  const api = await setup(page, ['auditor']);
  const writeButtons = page.getByRole('button', { name: /Liberar|cuarentena|Descartar|Editar|Guardar|Agregar|Quitar/ });

  await page.goto('/staff');
  await page.getByRole('link', { name: 'Inventario' }).click();
  await expect(page.getByText('1 disponibles, 2 en cuarentena, 1 por vencer.')).toBeVisible();
  await expect(writeButtons).toHaveCount(0);

  await page.getByRole('link', { name: 'Ver unidades', exact: true }).click();
  await expect(page.getByText('Mostrando 1–7 de 7 unidades')).toBeVisible();
  await expect(writeButtons).toHaveCount(0);

  await page.getByRole('link', { name: `Unidad ${short(UNIT_AVAILABLE)}` }).click();
  await expect(value(page, 'Estado')).toHaveText('Disponible');
  await expect(page.getByText('Tu rol solo permite consultar: no puedes cambiar el estado de las unidades.')).toBeVisible();
  await expect(writeButtons).toHaveCount(0);

  await page.goto('/staff/inventory/thresholds');
  await expect(page.getByText('Tu rol solo permite consultar los umbrales: los cambia la administración.')).toBeVisible();
  await expect(writeButtons).toHaveCount(0);
  expect(api.writes()).toEqual([]);
});

test('on a phone the units are cards, the detail and its dialog fit, and nothing overflows', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await setup(page, ['logistics']);
  await page.goto('/staff/inventory/units');

  await expect(page.getByText('Mostrando 1–7 de 7 unidades')).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'Unidades de sangre' }).getByRole('article')).toHaveCount(7);
  expect(await noHorizontalScroll(page)).toBe(true);

  await page.getByRole('link', { name: `Unidad ${short(UNIT_AVAILABLE)}` }).click();
  await expect(historyItems(page)).toHaveCount(2);
  expect(await noHorizontalScroll(page)).toBe(true);
  await page.getByRole('button', { name: 'Descartar unidad' }).click();
  await expect(page.getByRole('dialog').getByLabel('Motivo del descarte')).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);
});

test('logistics: the history of a unit an excursion discarded names the excursion and leads to its refrigerator in the cold chain', async ({ page }) => {
  const api = await setup(page, ['logistics']);
  api.excursion(UNIT_AVAILABLE.id);
  await openUnit(page, UNIT_AVAILABLE);

  await expect(value(page, 'Estado')).toHaveText('Descartada');
  const items = historyItems(page);
  // Oldest first: created in quarantine, released, quarantined by the excursion, discarded by it.
  await expect(items).toHaveCount(4);
  await expect(items.nth(0)).toContainText('Estado inicial: En cuarentena');
  await expect(items.nth(0)).toContainText('Sistema');
  await expect(items.nth(1)).toContainText(/En cuarentena.*pasa a.*Disponible/);
  await expect(items.nth(1)).toContainText('Personal · 0b7f6a3e');
  await expect(items.nth(2)).toContainText(/Disponible.*pasa a.*En cuarentena/);
  await expect(items.nth(2)).toContainText('Motivo: Excursión de cadena de frío');
  await expect(items.nth(2)).toContainText('14 de diciembre de 2026, 07:00');
  await expect(items.nth(3)).toContainText(/En cuarentena.*pasa a.*Descartada/);
  await expect(items.nth(3)).toContainText('Motivo: Ruptura de la cadena de frío');
  await expect(items.nth(3)).toContainText('Sistema');
  expect(api.calls.at(-1)).toMatchObject({ path: `/api/v1/units/${UNIT_AVAILABLE.id}/history`, query: { page: '0', size: '10' } });
  await expectNoSeriousA11yViolations(page);

  await items.nth(3).getByRole('link', { name: `Excursión ${EXCURSION_ID.slice(0, 8)} (ver en la cadena de frío)` }).click();

  await expect(h1(page, 'Cadena de frío')).toBeVisible();
  expect(page.url()).toContain(`/staff/cold-chain?unidad=${UNIT_AVAILABLE.fridgeId}`);
});

test('auditor: reads the history of a unit, and the excursion is named without a link to the cold chain', async ({ page }) => {
  const api = await setup(page, ['auditor']);
  api.excursion(UNIT_AVAILABLE.id);
  await openUnit(page, UNIT_AVAILABLE);

  const section = page.getByRole('region', { name: 'Historial' });
  await expect(historyItems(page)).toHaveCount(4);
  await expect(historyItems(page).last()).toContainText(`Excursión ${EXCURSION_ID.slice(0, 8)}`);
  await expect(section.getByRole('link')).toHaveCount(0);
  expect(api.writes()).toEqual([]);
});

test('the detail of a unit and its history are closed to a hospital: the not-authorised page, and nothing is requested', async ({ page }) => {
  const api = await setup(page, ['hospital']);
  await page.goto(unitUrl(UNIT_AVAILABLE));

  await expect(h1(page, 'Acceso no autorizado')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Historial' })).toHaveCount(0);
  expect(api.calls).toEqual([]);
});
