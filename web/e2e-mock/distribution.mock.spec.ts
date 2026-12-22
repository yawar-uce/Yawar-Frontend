import { DISTRIBUTION_NOW, REQUEST_ABANDONED, REQUEST_DISPATCHED, REQUEST_EXPIRING, REQUEST_PENDING, REQUEST_RESERVED } from '@yawar/shared/testing/distribution';
import type { Saga } from '@yawar/shared/testing/distributionBackend';
import { expect, type Page } from '@playwright/test';
import { expectNoSeriousA11yViolations } from './a11y';
import { distributionBackend } from './distributionBackend';
import { test } from './fixtures';
import { inventoryBackend } from './inventoryBackend';
import { mockBackend } from './mockBackend';

// The blood requests (ms-distribution): a hospital asks for blood, follows its own requests and cancels them; logistics attends
// the inbox of every hospital; administration and audit only read. The simulated service (distributionBackend.ts) follows
// contracts/ms-distribution.openapi.yaml and every body it serves is checked against it (fixtures.ts).

async function setup(page: Page, roles: string[], saga?: Saga) {
  await page.clock.setFixedTime(DISTRIBUTION_NOW);
  await mockBackend(page, roles);
  // The form reads the stock of ms-inventory.
  await inventoryBackend(page);
  return distributionBackend(page, { saga });
}

const h1 = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const nameOf = ({ id }: { id: string }) => `Solicitud ${id.slice(0, 8)}`;
const value = (page: Page, label: string) => page.locator('dl > div').filter({ has: page.locator('dt', { hasText: new RegExp(`^${label}$`) }) }).locator('dd');
const badge = (page: Page) => page.locator('.inv-unit-head .inv-badge');
const historyItems = (page: Page) => page.getByRole('region', { name: 'Historial' }).getByRole('listitem');
const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

async function openRequest(page: Page, request: { id: string }) {
  await page.goto(`/staff/requests/${request.id}`);
  await expect(page.getByRole('heading', { level: 2, name: nameOf(request) })).toBeVisible();
}

async function fill(page: Page, { type = 'O-', component = 'Glóbulos rojos', quantity = '2', priority = 'Urgente' } = {}) {
  await page.getByLabel('Tipo de sangre').selectOption({ label: type });
  await page.getByLabel('Componente').selectOption({ label: component });
  await page.getByLabel('Cantidad de unidades').fill(quantity);
  await page.getByLabel('Prioridad').selectOption({ label: priority });
}

test('hospital: asks for blood from the panel, sees it RESERVED and cancels it', async ({ page }) => {
  const api = await setup(page, ['hospital']);
  await page.goto('/staff');
  await page.getByRole('link', { name: 'Solicitudes de sangre' }).click();
  await expect(h1(page, 'Mis solicitudes')).toBeFocused();
  await expect(page.getByText('Mostrando 1–7 de 7 solicitudes')).toBeVisible();
  await expectNoSeriousA11yViolations(page);
  await page.getByRole('link', { name: 'Nueva solicitud de sangre' }).click();

  await expect(h1(page, 'Nueva solicitud de sangre')).toBeFocused();
  await expect(page.getByLabel('Hospital')).toHaveCount(0);
  await fill(page);
  await expect(page.getByText('Disponible en la red: 1 unidad')).toBeVisible();
  await expect(page.getByText('Stock crítico')).toBeVisible();
  await expectNoSeriousA11yViolations(page);
  await page.getByRole('button', { name: 'Enviar solicitud' }).click();

  await expect(h1(page, 'Detalle de la solicitud')).toBeFocused();
  await expect(badge(page)).toHaveText('Reservada');
  await expect(value(page, 'Unidades asignadas')).toContainText('Unidad c1000002');
  await expect(historyItems(page)).toHaveCount(2);
  await expectNoSeriousA11yViolations(page);

  await page.getByRole('button', { name: 'Cancelar solicitud' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Volver' })).toBeFocused();
  await expectNoSeriousA11yViolations(page);
  await dialog.getByRole('button', { name: 'Cancelar solicitud' }).click();

  await expect(page.getByText('Solicitud cancelada.')).toBeVisible();
  await expect(badge(page)).toHaveText('Cancelada');
  await expect(historyItems(page).last()).toContainText('Motivo: La canceló el hospital.');
  const [create, cancel] = api.writes();
  expect(create).toMatchObject({ path: '/api/v1/requests', body: { bloodType: 'O_NEG', component: 'RBC', quantity: 2, priority: 'URGENT' } });
  expect(create.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
  expect(cancel.path).toMatch(/\/cancel$/);
  expect(cancel.ifMatch).toBe('"2"');
});

test('hospital: an EMERGENCY is confirmed apart, and a send whose answer was lost is repeated with the same key', async ({ page }) => {
  const api = await setup(page, ['hospital']);
  await page.goto('/staff/requests/new');
  await fill(page, { priority: 'Emergencia' });
  await page.getByRole('button', { name: 'Enviar solicitud' }).click();
  const dialog = page.getByRole('dialog', { name: '¿Es una emergencia?' });
  await expect(dialog).toBeVisible();
  expect(api.writes()).toHaveLength(0);
  api.loseNextAnswer();
  await dialog.getByRole('button', { name: 'Confirmar emergencia' }).click();

  await expect(page.getByText('No sabemos si la solicitud se registró.')).toBeVisible();
  await page.getByRole('button', { name: 'Enviar solicitud' }).click();
  await dialog.getByRole('button', { name: 'Confirmar emergencia' }).click();

  await expect(badge(page)).toHaveText('Reservada');
  await expect(value(page, 'Prioridad')).toHaveText('Emergencia');
  const keys = api.writes().map((write) => write.idempotencyKey);
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBe(keys[1]);
  await page.getByRole('link', { name: 'Volver a las solicitudes' }).click();
  // One request more than at the start, not two.
  await expect(page.getByText('Mostrando 1–8 de 8 solicitudes')).toBeVisible();
});

test('hospital: a change after a lost answer is another request, with its own key', async ({ page }) => {
  const api = await setup(page, ['hospital']);
  await page.goto('/staff/requests/new');
  await fill(page);
  api.loseNextAnswer();
  await page.getByRole('button', { name: 'Enviar solicitud' }).click();
  await expect(page.getByText('No sabemos si la solicitud se registró.')).toBeVisible();

  await page.getByLabel('Cantidad de unidades').fill('1');
  await page.getByRole('button', { name: 'Enviar solicitud' }).click();

  await expect(h1(page, 'Detalle de la solicitud')).toBeVisible();
  await expect(value(page, 'Cantidad')).toHaveText('1 unidad');
  await expect(page.getByText('Esta solicitud ya fue enviada.')).toHaveCount(0);
  const [first, second] = api.writes();
  expect(second.idempotencyKey).not.toBe(first.idempotencyKey);
});

test('hospital: filters by status, reads why a request failed, and cannot open the one of another hospital', async ({ page }) => {
  await setup(page, ['hospital']);
  await page.goto('/staff/requests');
  await page.getByLabel('Estado').selectOption({ label: 'Fallida' });
  await expect(page.getByText('Mostrando 1–1 de 1 solicitud')).toBeVisible();
  await page.getByRole('link', { name: nameOf(REQUEST_ABANDONED) }).click();

  await expect(page.getByText('La reserva venció varias veces sin que nadie la despachara. Las unidades volvieron al inventario.').first()).toBeVisible();
  await expect(historyItems(page).last()).toContainText('Fallida');
  await expect(page.getByRole('button', { name: 'Cancelar solicitud' })).toHaveCount(0);

  await page.goto(`/staff/requests/${REQUEST_EXPIRING.id}`);
  await expect(page.getByText('No pudimos cargar la solicitud')).toBeVisible();
  await expect(page.getByText(/Solicitud no encontrada/)).toBeVisible();
});

test('logistics: registers a request for a hospital, dispatches it and confirms the delivery', async ({ page }) => {
  const api = await setup(page, ['logistics']);
  await page.goto('/staff');
  await page.getByRole('link', { name: 'Despacho de solicitudes' }).click();
  await expect(h1(page, 'Bandeja de solicitudes')).toBeFocused();
  await page.getByRole('link', { name: 'Registrar solicitud para un hospital' }).click();
  await page.getByLabel('Hospital').selectOption({ label: 'Hospital Teodoro Maldonado Carbo (Guayaquil)' });
  await fill(page, { type: 'A+', component: 'Plasma', quantity: '1', priority: 'Rutina' });
  await page.getByRole('button', { name: 'Enviar solicitud' }).click();

  await expect(badge(page)).toHaveText('Reservada');
  await expect(value(page, 'Hospital')).toHaveText('Hospital Teodoro Maldonado Carbo (Guayaquil)');
  await expect(page.getByRole('button', { name: 'Cancelar solicitud' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Despachar' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Despachar' }).click();
  await expect(badge(page)).toHaveText('Despachada');
  await page.getByRole('button', { name: 'Confirmar entrega' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirmar entrega' }).click();

  await expect(badge(page)).toHaveText('Entregada');
  await expect(historyItems(page)).toHaveCount(4);
  await expect(page.getByRole('button', { name: /Despachar|Confirmar entrega/ })).toHaveCount(0);
  expect(api.writes().map(({ path, ifMatch }) => [path.split('/').pop(), ifMatch])).toEqual([
    ['requests', null],
    ['dispatch', '"2"'],
    ['deliver', '"4"'],
  ]);
  expect(api.writes()[0].body).toMatchObject({ hospitalCode: 'guayaquil-htmc' });
});

test('logistics: the inbox keeps the order of the service and marks the reservation that runs out', async ({ page }) => {
  await setup(page, ['logistics']);
  await page.goto('/staff/requests');

  const rows = page.getByRole('table').locator('tbody').getByRole('row');
  await expect(rows.nth(0)).toContainText(nameOf(REQUEST_EXPIRING));
  await expect(rows.nth(0)).toContainText('Emergencia');
  await expect(rows.nth(0)).toContainText('La reserva vence pronto');
  await expect(rows.nth(1)).toContainText(nameOf(REQUEST_RESERVED));
  await expect(page.getByText('La reserva vence pronto')).toHaveCount(1);
  await expectNoSeriousA11yViolations(page);
  await rows.nth(0).getByRole('link').click();
  await expect(page.getByText('Si no se despacha a tiempo, las unidades vuelven al inventario.')).toBeVisible();
});

test('logistics: a request that changed meanwhile is reloaded and the dispatch can be repeated', async ({ page }) => {
  const api = await setup(page, ['logistics']);
  await openRequest(page, REQUEST_RESERVED);
  api.change(REQUEST_RESERVED.id, { reservedUntil: '2026-12-14T15:40:00Z' });
  await page.getByRole('button', { name: 'Despachar' }).click();
  const send = page.getByRole('dialog').getByRole('button', { name: 'Despachar' });
  await send.click();
  await expect(page.getByText('La solicitud cambió, se recargaron los datos.')).toBeVisible();
  await send.click();

  await expect(badge(page)).toHaveText('Despachada');
  expect(api.writes().map((write) => write.ifMatch)).toEqual(['"2"', '"3"']);
});

test('logistics: when the inventory does not answer, the bounded re-read ends in «En proceso» and «Actualizar»', async ({ page }) => {
  test.slow();
  const api = await setup(page, ['logistics'], 'silent');
  await openRequest(page, REQUEST_RESERVED);
  await page.getByRole('button', { name: 'Despachar' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Despachar' }).click();

  await expect(page.getByText('Despacho enviado. Esperando la respuesta del inventario…')).toBeVisible();
  await expect(page.getByText('En proceso')).toBeVisible({ timeout: 15_000 });
  const reads = () => api.calls.filter((call) => call.method === 'GET' && call.path.endsWith(REQUEST_RESERVED.id)).length;
  const before = reads();
  expect(before).toBeLessThanOrEqual(6);
  await page.getByRole('button', { name: 'Actualizar' }).click();
  await expect.poll(reads).toBe(before + 1);
});

for (const role of ['administrator', 'auditor']) {
  test(`${role}: reads the inbox and a request with no button that writes`, async ({ page }) => {
    const api = await setup(page, [role]);
    await page.goto('/staff');
    await page.getByRole('link', { name: 'Solicitudes de sangre' }).click();
    await expect(page.getByText('Mostrando 1–8 de 8 solicitudes')).toBeVisible();
    await expect(page.getByRole('link', { name: /Registrar solicitud|Nueva solicitud/ })).toHaveCount(0);

    for (const request of [REQUEST_PENDING, REQUEST_RESERVED, REQUEST_DISPATCHED]) {
      await openRequest(page, request);
      await expect(page.getByText('Tu rol solo permite consultar las solicitudes.')).toBeVisible();
      await expect(page.getByRole('button', { name: /Despachar|Confirmar|Cancelar/ })).toHaveCount(0);
    }
    await page.goto('/staff/requests/new');
    await expect(h1(page, 'Acceso no autorizado')).toBeVisible();
    expect(api.writes()).toEqual([]);
  });
}

test('a donor and recruitment cannot open the requests, and nothing is asked', async ({ page }) => {
  const api = await setup(page, ['donor', 'recruitment']);
  await page.goto('/staff/requests');

  await expect(h1(page, 'Acceso no autorizado')).toBeVisible();
  expect(api.calls).toHaveLength(0);
});

for (const width of [320, 960, 1440]) {
  test(`layout: no horizontal scroll at ${width} px in the three screens`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await setup(page, ['logistics']);
    await page.goto('/staff/requests');
    await expect(page.getByText('Mostrando 1–8 de 8 solicitudes')).toBeVisible();
    expect(await noHorizontalScroll(page)).toBe(true);
    await page.goto('/staff/requests/new');
    await expect(page.getByLabel('Hospital')).toBeVisible();
    expect(await noHorizontalScroll(page)).toBe(true);
    await openRequest(page, REQUEST_EXPIRING);
    await expect(historyItems(page)).toHaveCount(2);
    expect(await noHorizontalScroll(page)).toBe(true);
  });
}
