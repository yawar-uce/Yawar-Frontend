import { expect, test, type Page } from '@playwright/test';
import { h1, shot, signIn, signOut, staff } from './support';

// Each staff role signs in with its account of the directory, lands on its dashboard and signs out; the auditor reads every
// screen and has nothing to press. The donor signs in at the start of the chain (chain.real.spec.ts).

const WRITES = /Liberar|cuarentena|Descartar|Editar|Guardar|Agregar|Quitar|Despachar|Confirmar entrega|Cancelar solicitud/;

for (const [user, title, forbidden] of [
  ['yw.recruit02', 'Panel de reclutamiento', '/staff/inventory'],
  ['yw.logistics03', 'Panel de logística', '/staff/intake'],
  ['yw.hospital02', 'Panel del hospital', '/staff/inventory/units'],
  ['yw.admin01', 'Panel de administración', '/staff/cold-chain'],
  ['yw.auditor01', 'Panel de auditoría', '/staff/requests/new'],
] as const) {
  test(`${user} signs in, sees «${title}», cannot open ${forbidden} and signs out`, async ({ page }) => {
    await signIn(page, staff(user), '/staff');
    await expect(h1(page, title)).toBeVisible();
    await shot(page, `rol-${user}`);
    await page.goto(forbidden);
    await expect(h1(page, 'Acceso no autorizado')).toBeVisible();
    await signOut(page);
  });
}

test('g) the auditor reads the inventory, the thresholds and the requests with no button that writes', async ({ page }) => {
  const noWrites = async (target: Page) => {
    await expect(target.getByRole('button', { name: 'Actualizar' })).toBeEnabled();
    await expect(target.getByRole('button', { name: WRITES })).toHaveCount(0);
    await expect(target.getByRole('link', { name: /Nueva solicitud|Registrar solicitud/ })).toHaveCount(0);
  };
  await signIn(page, staff('yw.auditor01'), '/staff/inventory');
  await expect(page.getByText(/disponibles, .* en cuarentena/)).toBeVisible();
  await noWrites(page);

  await page.goto('/staff/inventory/units');
  await expect(page.getByText(/^Mostrando/)).toBeVisible();
  await noWrites(page);
  await page.getByRole('link', { name: /^Unidad / }).first().click();
  await expect(page.getByText('Tu rol solo permite consultar: no puedes cambiar el estado de las unidades.')).toBeVisible();
  await noWrites(page);
  await shot(page, 'g1-auditor-unidad');

  await page.goto('/staff/inventory/thresholds');
  await expect(page.getByText(/^Mínimo general \d+/)).toBeVisible();
  await noWrites(page);

  await page.goto('/staff/requests');
  await expect(page.getByText(/^Mostrando/)).toBeVisible();
  await noWrites(page);
  await page.getByRole('link', { name: /^Solicitud / }).first().click();
  await expect(page.getByText('Tu rol solo permite consultar las solicitudes.')).toBeVisible();
  await noWrites(page);
  await shot(page, 'g2-auditor-solicitud');
});
