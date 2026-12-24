import { expect, test } from '@playwright/test';
import { h1, shot, signIn, signOut, staff } from './support';

// The traceability (ms-traceability, HU-38) against the real local stack: it only reads. It needs a stock with at least one unit
// the ledger knows, such as the one chain.real.spec.ts leaves.

const steps = /Donación registrada|Unidad ingresada al inventario|Falta el registro de la donación/;

test('logistics follows a unit and no call or screen carries the donor', async ({ page }) => {
  const bodies: string[] = [];
  page.on('response', async (response) => {
    if (response.url().includes('/api/v1/traceability/')) bodies.push(await response.text().catch(() => ''));
  });
  await signIn(page, staff('yw.logistics03'), '/staff/traceability');
  await page.getByRole('link', { name: /^Unidad / }).first().click();
  await expect(h1(page, 'Trazabilidad de la unidad')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Línea de tiempo' })).toContainText(steps);
  await expect(page.getByRole('main')).not.toContainText(/donante/i);
  expect(bodies.length).toBeGreaterThan(1);
  expect(bodies.join('')).not.toContain('donorId');
  await shot(page, 'trazabilidad-logistica');

  await page.goto('/staff/traceability/events');
  await expect(h1(page, 'Acceso no autorizado')).toBeVisible();
  await signOut(page);
});

test('the auditor checks the ledger to its end and downloads the events of today', async ({ page }) => {
  await signIn(page, staff('yw.auditor01'), '/staff/traceability/events');
  await expect(page.getByText(/^Mostrando/)).toBeVisible();
  await page.getByRole('button', { name: 'Verificar integridad' }).click();
  await expect(page.getByText('El registro está íntegro')).toBeVisible({ timeout: 60_000 });
  await shot(page, 'trazabilidad-integridad');

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil' }).format(new Date());
  await page.getByLabel('Desde').fill(today);
  await page.getByLabel('Hasta').fill(today);
  await page.getByRole('button', { name: 'Filtrar' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar CSV' }).click();
  expect((await download).suggestedFilename()).toMatch(/\.csv$/);
  await signOut(page);
});
