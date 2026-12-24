import { CHAIN_INCOMPLETE, TRACE_NOW } from '@yawar/shared/testing/traceability';
import { expect, type Page } from '@playwright/test';
import { test } from '../../web/e2e-mock/fixtures';
import { inventoryBackend } from '../../web/e2e-mock/inventoryBackend';
import { mockBackend } from '../../web/e2e-mock/mockBackend';
import { traceabilityBackend } from '../../web/e2e-mock/traceabilityBackend';

// The traceability (ms-traceability, HU-38) in the phone profile of the Android bundle, against the simulated service written from
// the contract. The same flows run in the browser (web/e2e-mock) and in the desktop window (desktop/e2e-mock).
const ORIGIN = 'http://localhost:4174';

/** Signs in (this build has no silent check) with the roles and lands on the panel. */
async function signIn(page: Page, roles: string[]) {
  await page.clock.setFixedTime(TRACE_NOW);
  await mockBackend(page, roles, ORIGIN);
  await inventoryBackend(page, { origin: ORIGIN });
  const api = await traceabilityBackend(page, { origin: ORIGIN });
  await page.goto('/staff');
  await page.getByRole('main').getByRole('button', { name: 'Iniciar sesión' }).tap();
  return api;
}
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('logistics opens an incomplete chain on the phone, without a trace of the donor', async ({ page }) => {
  const api = await signIn(page, ['logistics']);
  await page.getByRole('link', { name: 'Historial de una unidad' }).tap();
  await expect(page.getByRole('list', { name: 'Unidades' }).getByRole('article')).toHaveCount(3);
  await expect(page.getByRole('table')).toHaveCount(0);
  expect(await fits(page)).toBe(true);
  await page.getByRole('link', { name: `Unidad ${CHAIN_INCOMPLETE.unitId.slice(0, 8)}` }).tap();

  await expect(page.getByText('La cadena está incompleta')).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText(/donante/i);
  expect(await fits(page)).toBe(true);
  expect(api.calls.join()).not.toContain('donorId');
});

test('the administrator checks the ledger on the phone', async ({ page }) => {
  await signIn(page, ['administrator']);
  await page.getByRole('link', { name: 'Registro de eventos' }).tap();
  await page.getByRole('button', { name: 'Verificar integridad' }).tap();

  await expect(page.getByText('El registro está íntegro')).toBeVisible();
  expect(await fits(page)).toBe(true);
});
