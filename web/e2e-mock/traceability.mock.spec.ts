import { UNIT_AVAILABLE } from '@yawar/shared/testing/inventory';
import { CHAIN_DELIVERED, CHAIN_DISCARDED, CHAIN_INCOMPLETE, DONATION_ID, DONOR_ID, TRACE_NOW } from '@yawar/shared/testing/traceability';
import { expect, type Page } from '@playwright/test';
import { expectNoSeriousA11yViolations } from './a11y';
import { test } from './fixtures';
import { inventoryBackend } from './inventoryBackend';
import { mockBackend } from './mockBackend';
import { notificationsBackend } from './notificationsBackend';
import { traceabilityBackend } from './traceabilityBackend';

// The traceability (ms-traceability, HU-38): logistics, audit and administration follow a unit from the donation to the hospital;
// only audit and administration see the donor. The simulated service (traceabilityBackend.ts) follows
// contracts/ms-traceability.openapi.yaml and every body it serves is checked against it (fixtures.ts).

async function setup(page: Page, roles: string[]) {
  await page.clock.setFixedTime(TRACE_NOW);
  await mockBackend(page, roles);
  await inventoryBackend(page);
  // The administrator also sees the messages sent to the donor.
  await notificationsBackend(page);
  return traceabilityBackend(page);
}

const h1 = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const nameOf = ({ unitId }: { unitId: string }) => `Unidad ${unitId.slice(0, 8)}`;
const steps = (page: Page) => page.getByRole('region', { name: 'Línea de tiempo' }).getByRole('listitem');
const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test('logistics: finds the units of a donation from the panel and follows one, without a trace of the donor', async ({ page }) => {
  const api = await setup(page, ['logistics']);
  await page.goto('/staff');
  await page.getByRole('link', { name: 'Historial de una unidad' }).click();
  await expect(h1(page, 'Trazabilidad de unidades')).toBeFocused();
  await expect(page.getByText('Mostrando 1–3 de 3 unidades')).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  await page.getByLabel('Buscar por').selectOption({ label: 'Donación' });
  await page.getByLabel('Identificador').fill(DONATION_ID);
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect(page.getByText('Mostrando 1–2 de 2 unidades')).toBeVisible();
  await page.getByRole('link', { name: nameOf(CHAIN_DELIVERED) }).click();

  await expect(h1(page, 'Trazabilidad de la unidad')).toBeFocused();
  await expect(steps(page)).toHaveCount(8);
  await expect(steps(page).first()).toContainText('Donación registrada');
  await expect(page.getByText('La cadena está completa.')).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText(/donante/i);
  await expectNoSeriousA11yViolations(page);
  expect(api.calls.join()).not.toContain('donorId');

  await page.goBack();
  await expect(page.getByLabel('Identificador')).toHaveValue(DONATION_ID);
});

test('logistics: opens the chain from the unit of the inventory and sees what it lacks, not an error', async ({ page }) => {
  await setup(page, ['logistics']);
  await page.goto(`/staff/inventory/units/${UNIT_AVAILABLE.id}`);
  await page.getByRole('link', { name: 'Ver la trazabilidad de la unidad' }).click();

  await expect(page.getByText('La cadena está incompleta')).toBeVisible();
  await expect(steps(page)).toHaveText([/^Falta el registro de la donación$/, /^Falta el ingreso de la unidad al inventario$/, /^Unidad liberada y disponible/]);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expectNoSeriousA11yViolations(page);
});

for (const role of ['auditor', 'administrator']) {
  test(`${role}: goes from a unit to the other units of its donor, whose id is never in the address`, async ({ page }) => {
    await setup(page, [role]);
    await page.goto(`/staff/traceability/units/${CHAIN_DELIVERED.unitId}`);
    const others = page.getByRole('region', { name: 'Otras unidades del donante' });
    await expect(page.getByRole('region', { name: 'Donación' })).toContainText(DONOR_ID);
    await expectNoSeriousA11yViolations(page);

    await others.getByRole('link', { name: nameOf(CHAIN_DISCARDED) }).click();

    await expect(others.getByRole('link', { name: nameOf(CHAIN_DELIVERED) })).toBeVisible();
    await expect(page.getByText('Descartada').first()).toBeVisible();
    expect(page.url()).not.toContain(DONOR_ID);
  });
}

for (const role of ['donor', 'recruitment', 'hospital']) {
  test(`${role}: cannot open the traceability`, async ({ page }) => {
    const api = await setup(page, [role]);
    await page.goto('/staff/traceability');
    await expect(h1(page, 'Acceso no autorizado')).toBeVisible();
    expect(api.calls).toEqual([]);
  });
}

test('an unknown unit is explained with the words of the service', async ({ page }) => {
  await setup(page, ['auditor']);
  await page.goto(`/staff/traceability/units/${DONOR_ID}`);
  await expect(page.getByText('Unidad no encontrada. No hay ningún registro de esa unidad.')).toBeVisible();
});

test('fits a 360 px phone, with cards in place of the table', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await setup(page, ['logistics']);
  await page.goto('/staff/traceability');
  await expect(page.getByRole('list', { name: 'Unidades' }).getByRole('article')).toHaveCount(3);
  await expect(page.getByRole('table')).toHaveCount(0);
  expect(await noHorizontalScroll(page)).toBe(true);
  await page.getByRole('link', { name: nameOf(CHAIN_INCOMPLETE) }).click();
  await expect(steps(page)).toHaveCount(3);
  expect(await noHorizontalScroll(page)).toBe(true);
});

test('auditor: reads the ledger, checks it, filters it and downloads the CSV', async ({ page }) => {
  const api = await setup(page, ['auditor']);
  await page.goto('/staff');
  await page.getByRole('link', { name: 'Registro de eventos' }).click();
  await expect(h1(page, 'Registro de eventos')).toBeFocused();
  const events = page.getByRole('list', { name: 'Eventos' }).getByRole('listitem');
  await expect(events).toHaveCount(4);
  await events.first().getByText('Ver contenido y huella').click();
  await expect(events.first()).toContainText('"reason": "DAMAGED"');
  await expectNoSeriousA11yViolations(page);

  await page.getByRole('button', { name: 'Verificar integridad' }).click();
  await expect(page.getByText('El registro está íntegro')).toBeVisible();
  await expect(page.getByText(/Se revisaron 141 eventos/)).toBeVisible();

  await page.getByLabel('Tipo de evento').selectOption({ label: 'Unidad descartada' });
  await page.getByLabel('Desde').fill('2026-12-01');
  await page.getByLabel('Hasta').fill('2026-12-14');
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect(events).toHaveCount(1);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar CSV' }).click();
  expect((await download).suggestedFilename()).toBe('yawar-events-2026-12-01-2026-12-14.csv');
  await expect(page.getByText('Archivo descargado.')).toBeVisible();
  expect(api.calls.at(-1)).toBe('/events/export?eventType=inventory.unit.discarded&from=2026-12-01&to=2026-12-14');
  await expectNoSeriousA11yViolations(page);
});

test('administrator: an altered ledger names the first altered position, also on a 360 px phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.clock.setFixedTime(TRACE_NOW);
  await mockBackend(page, ['administrator']);
  await traceabilityBackend(page, { broken: true });
  await page.goto('/staff/traceability/events');
  await page.getByRole('button', { name: 'Verificar integridad' }).click();

  await expect(page.getByRole('alert')).toContainText('Primera posición alterada: 132.');
  await page.getByText('Ver contenido y huella').first().click();
  expect(await noHorizontalScroll(page)).toBe(true);
  await expectNoSeriousA11yViolations(page);
});

test('logistics: has no way into the ledger', async ({ page }) => {
  const api = await setup(page, ['logistics']);
  await page.goto('/staff/traceability');
  await expect(page.getByText('Mostrando 1–3 de 3 unidades')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver el registro de eventos' })).toHaveCount(0);
  await page.goto('/staff/traceability/events');
  await expect(h1(page, 'Acceso no autorizado')).toBeVisible();
  expect(api.calls.filter((call) => call.startsWith('/events'))).toEqual([]);
});
