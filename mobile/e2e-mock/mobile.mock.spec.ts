import { expect } from '@playwright/test';
import { test } from '../../web/e2e-mock/fixtures';
import { mockBackend } from '../../web/e2e-mock/mockBackend';

// The bundle of the Android app in a phone profile, with Keycloak and the API simulated (see web/e2e-mock/mockBackend.ts).
// This build has no silent check: the donor taps "Iniciar sesión", Keycloak (simulated) sends the code back and the app
// exchanges it for the token. The scenarios on a real emulator against the local stack are in ../e2e.
const ORIGIN = 'http://localhost:4174';

async function signIn(page: import('@playwright/test').Page) {
  const backend = await mockBackend(page, ['donor'], ORIGIN);
  await page.goto('/donor');
  await page.getByRole('main').getByRole('button', { name: 'Iniciar sesión' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Portal del donante' })).toBeVisible();
  return backend;
}

test('the donor taps sign in and reaches the portal, with the token in every call', async ({ page }) => {
  const backend = await signIn(page);

  await expect(page.getByRole('listitem')).toContainText('Tratamiento de datos personales');
  expect(backend.calls.length).toBeGreaterThan(0);
  for (const call of backend.calls) expect(call.authorization).toMatch(/^Bearer /);
  const stored = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
  expect(stored).not.toMatch(/eyJ[\w-]+\./);
});

test('the phone layout fits the screen: no horizontal scroll', async ({ page }) => {
  await signIn(page);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

  expect(overflow).toBeLessThanOrEqual(0);
});

test('the profile is completed and saved with its ETag', async ({ page }) => {
  const backend = await signIn(page);
  await page.goto('/donor/profile/edit');
  await page.getByRole('main').getByRole('button', { name: 'Iniciar sesión' }).click();

  await page.getByLabel('Fecha de nacimiento').fill('1995-03-07');
  await page.getByLabel('Femenino').check();
  await page.getByRole('button', { name: 'Guardar cambios' }).click();

  await expect(page.getByText('Cambios guardados.')).toBeVisible();
  const [put] = backend.calls.filter((call) => call.method === 'PUT');
  expect(put.ifMatch).toBe('"1"');
});

test('signing out returns to the home page and the session is gone', async ({ page }) => {
  const backend = await signIn(page);

  await page.getByRole('button', { name: 'Cerrar sesión' }).click();

  await expect(page).toHaveURL(`${ORIGIN}/`);
  expect(backend.signedIn()).toBe(false);
});
