import { DISTRIBUTION_NOW, REQUEST_ABANDONED, REQUEST_EXPIRING, REQUEST_RESERVED } from '@yawar/shared/testing/distribution';
import { expect, type Page } from '@playwright/test';
import { distributionBackend } from '../../web/e2e-mock/distributionBackend';
import { test } from '../../web/e2e-mock/fixtures';
import { inventoryBackend } from '../../web/e2e-mock/inventoryBackend';
import { mockBackend } from '../../web/e2e-mock/mockBackend';

// The blood requests (ms-distribution) in the phone profile of the Android bundle, against the simulated service written from the
// contract (web/e2e-mock/distributionBackend.ts). The same flows run in the browser (web/e2e-mock/distribution.mock.spec.ts) and
// in the desktop window (desktop/e2e-mock/distribution.mock.spec.ts).
const ORIGIN = 'http://localhost:4174';

/** Signs in (this build has no silent check) with the roles and lands on the page asked for. */
async function signIn(page: Page, roles: string[], to = '/staff') {
  await page.clock.setFixedTime(DISTRIBUTION_NOW);
  await mockBackend(page, roles, ORIGIN);
  await inventoryBackend(page, { origin: ORIGIN });
  const api = await distributionBackend(page, { origin: ORIGIN });
  await page.goto(to);
  await page.getByRole('main').getByRole('button', { name: 'Iniciar sesión' }).tap();
  return api;
}

const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const badge = (page: Page) => page.locator('.inv-unit-head .inv-badge');
const confirm = (page: Page, name: string) => page.getByRole('dialog').getByRole('button', { name }).tap();

async function fill(page: Page, priority: string) {
  await page.getByLabel('Tipo de sangre').selectOption({ label: 'O-' });
  await page.getByLabel('Componente').selectOption({ label: 'Glóbulos rojos' });
  await page.getByLabel('Cantidad de unidades').fill('2');
  await page.getByLabel('Prioridad').selectOption({ label: priority });
  expect(await fits(page)).toBe(true);
  await page.getByRole('button', { name: 'Enviar solicitud' }).tap();
}

test('the hospital asks for an emergency on the phone, sees it RESERVED and cancels it', async ({ page }) => {
  const api = await signIn(page, ['hospital']);
  await page.getByRole('link', { name: 'Solicitudes de sangre' }).tap();
  // Cards on a phone, never the table.
  await expect(page.getByRole('list', { name: 'Solicitudes de sangre' }).getByRole('article')).toHaveCount(7);
  await expect(page.getByRole('table')).toHaveCount(0);
  expect(await fits(page)).toBe(true);
  await page.getByRole('link', { name: 'Nueva solicitud de sangre' }).tap();
  await fill(page, 'Emergencia');
  expect(await fits(page)).toBe(true);
  await confirm(page, 'Confirmar emergencia');

  await expect(badge(page)).toHaveText('Reservada');
  expect(await fits(page)).toBe(true);
  await page.getByRole('button', { name: 'Cancelar solicitud' }).tap();
  await confirm(page, 'Cancelar solicitud');

  await expect(badge(page)).toHaveText('Cancelada');
  expect(api.writes().map((write) => write.path.split('/').pop())).toEqual(['requests', 'cancel']);
});

test('logistics registers a request for a hospital, dispatches it and confirms the delivery', async ({ page }) => {
  const api = await signIn(page, ['logistics']);
  await page.getByRole('link', { name: 'Despacho de solicitudes' }).tap();
  const first = page.getByRole('article').first();
  await expect(first).toContainText(`Solicitud ${REQUEST_EXPIRING.id.slice(0, 8)}`);
  await expect(first).toContainText('La reserva vence pronto');
  await page.getByRole('link', { name: 'Registrar solicitud para un hospital' }).tap();
  await page.getByLabel('Hospital').selectOption({ label: 'Hospital Carlos Andrade Marín (Quito)' });
  await fill(page, 'Urgente');

  await expect(badge(page)).toHaveText('Reservada');
  await page.getByRole('button', { name: 'Despachar' }).tap();
  await confirm(page, 'Despachar');
  await expect(badge(page)).toHaveText('Despachada');
  await page.getByRole('button', { name: 'Confirmar entrega' }).tap();
  await confirm(page, 'Confirmar entrega');

  await expect(badge(page)).toHaveText('Entregada');
  expect(await fits(page)).toBe(true);
  expect(api.writes().map((write) => write.ifMatch)).toEqual([null, '"2"', '"4"']);
});

test('the auditor reads a request with no button that writes', async ({ page }) => {
  const api = await signIn(page, ['auditor'], `/staff/requests/${REQUEST_RESERVED.id}`);

  await expect(page.getByText('Tu rol solo permite consultar las solicitudes.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Despachar|Confirmar|Cancelar/ })).toHaveCount(0);
  expect(api.writes()).toEqual([]);
});

test('the hospital reads why its request failed', async ({ page }) => {
  await signIn(page, ['hospital'], `/staff/requests/${REQUEST_ABANDONED.id}`);

  await expect(page.getByText(/La reserva venció varias veces sin que nadie la despachara/).first()).toBeVisible();
  expect(await fits(page)).toBe(true);
});

test('a hospital cannot read the request of another hospital', async ({ page }) => {
  await signIn(page, ['hospital'], `/staff/requests/${REQUEST_EXPIRING.id}`);

  await expect(page.getByText('No pudimos cargar la solicitud')).toBeVisible();
  await expect(page.getByText(/Solicitud no encontrada/)).toBeVisible();
});
