import { expect, test } from '@playwright/test';
import { bookFirstSlot, createPointOpenToday, dialog, h1, historyItems, refreshUntil, shot, signIn, signOut, signUpDonor, staff, value, type Account } from './support';

// The whole chain with real people of the local directory: a donor books, reception records the donation, logistics releases the
// unit, a hospital asks for it, logistics sends it and the hospital sees it delivered. One page and one test, so the video and
// the trace (E2E_REAL_RECORD=1) show it from the beginning to the end.

const run = `${Date.now()}`.slice(-6);
const POINT = `Banco móvil E2E ${run}`;
const record = process.env.E2E_REAL_RECORD === '1';
let donor: Account;

test.describe.configure({ mode: 'serial' });
test.use(record ? { video: { mode: 'on', size: { width: 1280, height: 800 } }, trace: 'on' } : {});

test('before: a donor with a complete profile and a donation point open today', async ({ browser }) => {
  const [visitor, recruiter] = await Promise.all([browser.newPage(), browser.newPage()]);
  await Promise.all([
    signUpDonor(visitor, run).then((account) => (donor = account)),
    signIn(recruiter, staff('yw.recruit01'), '/staff/points').then(() => createPointOpenToday(recruiter, POINT)),
  ]);
});

test('the chain: from the booking of a donor to the delivery in the hospital', async ({ page }) => {
  test.setTimeout(300_000);
  let code = '';
  let unit = '';
  let request = '';

  await test.step('a) the donor books an appointment', async () => {
    await signIn(page, donor, '/donor');
    await expect(h1(page, 'Portal del donante')).toBeVisible();
    code = await bookFirstSlot(page, POINT);
    await shot(page, 'a1-cita-reservada');
    await dialog(page).getByRole('link', { name: 'Ver mis citas' }).click();
    await expect(page.getByText('Reservada', { exact: true })).toBeVisible();
    await signOut(page);
  });

  await test.step('b) recruitment records the donation at reception', async () => {
    await signIn(page, staff('yw.recruit01'), '/staff/intake');
    await expect(h1(page, 'Recepción de donantes')).toBeVisible();
    await page.getByLabel('Punto de donación').selectOption({ label: POINT });
    const row = page.getByRole('row').filter({ hasText: code });
    await row.getByRole('button', { name: /^Registrar donación/ }).click();
    await dialog(page).getByRole('button', { name: 'Registrar donación' }).click();
    await expect(dialog(page).getByText(/^Donación registrada: código/)).toBeVisible();
    await shot(page, 'b1-donacion-registrada');
    await dialog(page).getByRole('button', { name: 'Cerrar', exact: true }).click();
    await expect(row).toContainText('Donación registrada');
    await signOut(page);
  });

  await test.step('c) the unit is «Sin tipificar» in quarantine and logistics releases it with its blood type', async () => {
    await signIn(page, staff('yw.logistics01'), '/staff/inventory/units');
    await page.getByLabel('Banco').selectOption({ label: POINT });
    await page.getByRole('button', { name: 'Filtrar' }).click();
    const link = page.getByRole('link', { name: /^Unidad / });
    await refreshUntil(page, () => expect(link).toHaveCount(1, { timeout: 1_000 }));
    unit = (await link.innerText()).trim();
    await expect(page.getByRole('row').filter({ hasText: unit })).toContainText('Sin tipificar');
    await expect(page.getByRole('row').filter({ hasText: unit })).toContainText('En cuarentena');
    await link.click();
    await expect(value(page, 'Tipo de sangre')).toHaveText('Sin tipificar');
    await shot(page, 'c1-unidad-sin-tipificar');
    await page.getByRole('button', { name: 'Liberar unidad' }).click();
    await dialog(page).getByLabel('Tipo de sangre').selectOption({ label: 'O-' });
    await dialog(page).getByRole('button', { name: 'Liberar unidad' }).click();
    await expect(page.getByText('Unidad liberada: ya está disponible.')).toBeVisible();
    await expect(value(page, 'Estado')).toHaveText('Disponible');
    await expect(value(page, 'Tipo de sangre')).toHaveText('O-');
    await shot(page, 'c2-unidad-liberada');
    await signOut(page);
  });

  await test.step('d) yw.hospital01 sees it available and asks for it', async () => {
    await signIn(page, staff('yw.hospital01'), '/staff/stock');
    await expect(page.getByRole('region', { name: 'Tipo O-' }).getByRole('listitem').filter({ hasText: POINT })).toContainText('Sangre total');
    await shot(page, 'd1-disponibilidad');
    await page.goto('/staff/requests/new');
    await page.getByLabel('Tipo de sangre').selectOption({ label: 'O-' });
    await page.getByLabel('Componente').selectOption({ label: 'Sangre total' });
    await page.getByLabel('Cantidad de unidades').fill('1');
    await page.getByLabel('Prioridad').selectOption({ label: 'Urgente' });
    await expect(page.getByText(/^Disponible en la red: \d+ unidad/)).toBeVisible();
    await page.getByRole('button', { name: 'Enviar solicitud' }).click();
  });

  await test.step('e) the request is RESERVED with that unit, and yw.hospital02 does not see it', async () => {
    await expect(h1(page, 'Detalle de la solicitud')).toBeVisible();
    request = (await page.getByRole('heading', { level: 2, name: /^Solicitud / }).innerText()).trim();
    await expect(page.locator('.inv-unit-head .inv-badge')).toHaveText('Reservada');
    await expect(value(page, 'Unidades asignadas')).toContainText(unit);
    await shot(page, 'e1-solicitud-reservada');
    const address = new URL(page.url()).pathname;
    await signOut(page);

    await signIn(page, staff('yw.hospital02'), '/staff/requests');
    await expect(h1(page, 'Mis solicitudes')).toBeVisible();
    await expect(page.getByText(/^(Mostrando|0 solicitudes)/).first()).toBeVisible();
    await expect(page.getByRole('link', { name: request })).toHaveCount(0);
    await page.goto(address);
    await expect(page.getByText('No pudimos cargar la solicitud')).toBeVisible();
    await shot(page, 'e2-hospital02-no-la-ve');
    await signOut(page);
  });

  await test.step('f) logistics dispatches and delivers it, and yw.hospital01 sees DELIVERED with the whole history', async () => {
    await signIn(page, staff('yw.logistics01'), '/staff/requests');
    // Logistics reads a work queue, by priority and the oldest first, delivered ones included: in a stack with more
    // than a page of urgent requests this one is not in the first page, so it is looked for by its status.
    await page.getByLabel('Estado').selectOption({ label: 'Reservada' });
    await page.getByRole('link', { name: request }).click();
    await page.getByRole('button', { name: 'Despachar' }).click();
    await dialog(page).getByRole('button', { name: 'Despachar' }).click();
    await expect(page.locator('.inv-unit-head .inv-badge')).toHaveText('Despachada');
    await shot(page, 'f1-despachada');
    await page.getByRole('button', { name: 'Confirmar entrega' }).click();
    await dialog(page).getByRole('button', { name: 'Confirmar entrega' }).click();
    await expect(page.locator('.inv-unit-head .inv-badge')).toHaveText('Entregada');
    await signOut(page);

    await signIn(page, staff('yw.hospital01'), '/staff/requests');
    await page.getByRole('link', { name: request }).click();
    await expect(page.locator('.inv-unit-head .inv-badge')).toHaveText('Entregada');
    await expect(historyItems(page)).toHaveCount(4);
    for (const [index, state] of ['Pendiente', 'Reservada', 'Despachada', 'Entregada'].entries()) await expect(historyItems(page).nth(index)).toContainText(state);
    await shot(page, 'f2-entregada-historial');
    await signOut(page);
  });
});
