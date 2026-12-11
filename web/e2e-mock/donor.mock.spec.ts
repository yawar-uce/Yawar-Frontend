import { expect, type Page } from '@playwright/test';
import { test } from './fixtures';
import { expectNoSeriousA11yViolations } from './a11y';
import { mockBackend } from './mockBackend';

// The scenarios of the donor portal with the API and Keycloak simulated by page.route (see mockBackend.ts): they run in
// every pull request, with no backend. The ones against the real local stack are in ../e2e.
const EMAIL = 'ana.prueba@example.test';

async function openDonorHome(page: Page) {
  await page.goto('/donor');
  await expect(page.getByRole('heading', { level: 1, name: 'Portal del donante' })).toBeVisible();
  await expect(page.getByRole('listitem')).toContainText('Tratamiento de datos personales');
  await expectNoSeriousA11yViolations(page);
}

test('profile: a new donor sees the notice and their profile with empty values', async ({ page }) => {
  const backend = await mockBackend(page);
  await openDonorHome(page);

  await expect(page.getByText('Tu perfil está incompleto')).toBeVisible();
  await page.getByRole('button', { name: 'Más tarde' }).click();
  await expect(page.getByText('Tu perfil está incompleto')).toBeHidden();

  await page.getByRole('link', { name: 'Mi perfil' }).click();
  await expect(page).toHaveURL(/\/donor\/profile$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Mi perfil' })).toBeFocused();
  await expectNoSeriousA11yViolations(page);
  await expect(page.getByText('falta fecha de nacimiento y sexo')).toBeVisible();
  await expect(page.getByText('Sin registrar').first()).toBeVisible();

  // Every call carried the token of the session.
  expect(backend.calls.length).toBeGreaterThan(0);
  for (const call of backend.calls) expect(call.authorization).toMatch(/^Bearer /);
});

test('edit: a typed value is checked for its format, then the whole profile is saved with its ETag', async ({ page }) => {
  const backend = await mockBackend(page);
  await openDonorHome(page);

  await page.getByRole('link', { name: 'Completar ahora' }).click();
  await expect(page).toHaveURL(/\/donor\/profile\/edit$/);
  await expectNoSeriousA11yViolations(page);

  // Birth date and sex say they are needed for the first donation, not to save; a malformed value is still refused.
  await expect(page.getByText('Necesario para registrar una donación.')).toHaveCount(2);
  await page.getByLabel('Teléfono (opcional)').fill('12-34');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByLabel('Teléfono (opcional)')).toBeFocused();
  expect(backend.calls.filter((call) => call.method === 'PUT')).toHaveLength(0);

  await page.getByLabel('Fecha de nacimiento').fill('1995-03-07');
  await page.getByLabel('Femenino').check();
  await page.getByLabel('Teléfono (opcional)').fill('+593990000001');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();

  await expect(page).toHaveURL(/\/donor\/profile$/);
  await expect(page.getByText('Cambios guardados.')).toBeVisible();
  await expect(page.getByText('7 de marzo de 1995')).toBeVisible();
  await expect(page.getByText('+593990000001')).toBeVisible();

  const [put] = backend.calls.filter((call) => call.method === 'PUT');
  expect(put.ifMatch).toBe('"1"');
  expect(put.body).toMatchObject({ birthDate: '1995-03-07', sex: 'FEMALE', phone: '+593990000001' });

  await page.reload();
  await expect(page.getByText('+593990000001')).toBeVisible();
  await expect(page.getByText('7 de marzo de 1995')).toBeVisible();
});

test('edit: a donor with an incomplete profile saves just a phone, with no birth date and no sex (RF-03, RN-11)', async ({ page }) => {
  const backend = await mockBackend(page);
  await openDonorHome(page);
  await page.getByRole('link', { name: 'Completar ahora' }).click();

  await page.getByLabel('Teléfono (opcional)').fill('+593990000001');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();

  await expect(page).toHaveURL(/\/donor\/profile$/);
  await expect(page.getByText('Cambios guardados.')).toBeVisible();
  await expect(page.getByText('+593990000001')).toBeVisible();
  // Still incomplete: the profile says what is missing, and nothing blocked the save.
  await expect(page.getByText('falta fecha de nacimiento y sexo')).toBeVisible();
  const [put] = backend.calls.filter((call) => call.method === 'PUT');
  expect(put.body).toMatchObject({ birthDate: null, sex: null, phone: '+593990000001' });
});

test('edit: a 412 reloads the current version and the donor saves again', async ({ page }) => {
  const backend = await mockBackend(page);
  await openDonorHome(page);
  await page.getByRole('link', { name: 'Completar ahora' }).click();
  await page.getByLabel('Fecha de nacimiento').fill('1995-03-07');
  await page.getByLabel('Femenino').check();

  // Another session saved the profile after this page loaded it.
  backend.changedElsewhere();
  await page.getByRole('button', { name: 'Guardar cambios' }).click();

  await expect(page.getByRole('alert')).toContainText('Tus datos cambiaron en otro lugar');
  await expect(page).toHaveURL(/\/donor\/profile\/edit$/);
  expect(backend.calls.filter((call) => call.method === 'PUT')).toHaveLength(1);

  // The form was reloaded with the new version: the donor reviews the data and saves again.
  await page.getByLabel('Fecha de nacimiento').fill('1995-03-07');
  await page.getByLabel('Femenino').check();
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByText('Cambios guardados.')).toBeVisible();
  const puts = backend.calls.filter((call) => call.method === 'PUT');
  expect(puts).toHaveLength(2);
  expect(puts[1].ifMatch).not.toBe(puts[0].ifMatch);
});

test('consents: grants and revokes the communications consent and keeps it after a reload', async ({ page }) => {
  await mockBackend(page);
  await openDonorHome(page);

  await page.getByRole('link', { name: 'Mis consentimientos' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Mis consentimientos' })).toBeFocused();
  await expectNoSeriousA11yViolations(page);

  const box = page.getByRole('checkbox', { name: 'Quiero recibir mensajes de campañas' });
  await expect(box).not.toBeChecked();
  // The data processing consent has no control to revoke it.
  await expect(page.getByRole('checkbox')).toHaveCount(1);

  // The box follows the answer of the API, so it is clicked and then checked.
  await box.click();
  await expect(page.getByText('Aceptaste recibir mensajes de campañas.')).toBeVisible();
  await page.reload();
  await expect(box).toBeChecked();

  await box.click();
  await expect(page.getByText('Ya no recibirás mensajes de campañas.')).toBeVisible();
  await page.reload();
  await expect(box).not.toBeChecked();
});

test('export: downloads the data under the name the API gives and keeps nothing in the browser', async ({ page }) => {
  await mockBackend(page);
  await openDonorHome(page);

  await page.getByRole('link', { name: 'Descargar mis datos' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Descargar mis datos' })).toBeFocused();
  await expectNoSeriousA11yViolations(page);

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar mis datos' }).click();
  const download = await downloading;

  expect(download.suggestedFilename()).toBe('yawar-my-data-20261209.json');
  const { readFile } = await import('node:fs/promises');
  const data = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(data).toHaveProperty('profile');
  expect(data).toHaveProperty('consents');
  await expect(page.getByText('La descarga comenzó.')).toBeVisible();

  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
});

test('delete account: needs the right email and the box, then deletes and ends the session', async ({ page }) => {
  const backend = await mockBackend(page);
  await openDonorHome(page);

  await page.getByRole('link', { name: 'Mi perfil' }).first().click();
  await page.getByRole('link', { name: 'Eliminar mi cuenta' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Eliminar mi cuenta' })).toBeFocused();
  await expectNoSeriousA11yViolations(page);
  await expect(page.getByText('Esta acción es inmediata e irreversible')).toBeVisible();

  // A wrong email, even with the box ticked, never enables the button: nothing is deleted.
  const confirm = page.getByRole('button', { name: 'Eliminar mi cuenta definitivamente' });
  await page.getByLabel(/escribe el correo de tu cuenta/i).fill('otra.persona@example.test');
  await page.getByLabel('Entiendo que es irreversible').check();
  await expect(page.getByText(/todavía no coincide/i)).toBeVisible();
  await expect(confirm).toBeDisabled();
  expect(backend.deleted()).toBe(false);

  // The right email, in other case and with spaces around, is accepted.
  await page.getByLabel(/escribe el correo de tu cuenta/i).fill(`  ${EMAIL.toUpperCase()} `);
  await expect(page.getByText('El correo coincide.')).toBeVisible();
  await confirm.click();

  await expect(page).toHaveURL('/');
  await expect(page.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();
  expect(backend.deleted()).toBe(true);
  expect(backend.signedIn()).toBe(false);
  expect(backend.calls.filter((call) => call.method === 'DELETE')).toHaveLength(1);
});

test('staff never see donor screens and never call the donor API', async ({ page }) => {
  const backend = await mockBackend(page, ['donor', 'recruitment']);

  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Ir al portal del personal' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ir a mi portal de donante' })).toHaveCount(0);

  for (const path of ['/donor', '/donor/profile', '/donor/profile/edit', '/donor/consents', '/donor/export', '/donor/delete-account']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: 'Acceso no autorizado' }), path).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Portal del donante' })).toHaveCount(0);
  }
  expect(backend.calls).toHaveLength(0);

  await page.goto('/staff');
  await expect(page.getByRole('heading', { level: 1, name: 'Panel de reclutamiento' })).toBeVisible();
});
