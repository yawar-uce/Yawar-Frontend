import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron, expect, type ElectronApplication, type Page } from '@playwright/test';
import { test } from '../../web/e2e-mock/fixtures';
import { mockBackend } from '../../web/e2e-mock/mockBackend';

// The desktop app with Keycloak and the API simulated (see web/e2e-mock/mockBackend.ts): the Electron window loads the
// web build from its loopback server and every call to Keycloak and to the gateway is answered by a route of the
// browser context. The scenarios against the real stack are in ../e2e.
const APP = 'http://localhost:5180';

let userData: string;
let app: ElectronApplication;
let page: Page;

test.beforeEach(async () => {
  userData = await mkdtemp(path.join(tmpdir(), 'yawar-e2e-mock-'));
  const args = [`--user-data-dir=${userData}`];
  // The sandbox helper of the npm download is not set up on Linux runners.
  if (process.platform === 'linux') args.push('--no-sandbox');
  app = await _electron.launch({ args: [...args, '.'] });
  page = await app.firstWindow();
});

test.afterEach(async () => {
  await app.close();
  await rm(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

/** Routes are set once the window exists, so the first load is repeated with them in place. */
async function openDonorHome() {
  const backend = await mockBackend(app.context(), ['donor'], APP);
  await page.goto(`${APP}/donor`);
  await expect(page.getByRole('heading', { level: 1, name: 'Portal del donante' })).toBeVisible();
  await expect(page.getByRole('listitem')).toContainText('Tratamiento de datos personales');
  return backend;
}

test('the app signs in with the silent check and shows the donor portal, with the token in every call', async () => {
  const backend = await openDonorHome();

  expect(backend.calls.length).toBeGreaterThan(0);
  for (const call of backend.calls) expect(call.authorization).toMatch(/^Bearer /);
  // Tokens live in memory, never in web storage.
  const stored = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
  expect(stored).not.toMatch(/eyJ[\w-]+\./);
});

test('the menu "Volver al inicio" returns to the home page from any screen', async () => {
  await openDonorHome();
  await page.getByRole('link', { name: 'Mi perfil', exact: true }).click();
  await expect(page).toHaveURL(`${APP}/donor/profile`);

  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('home')?.click());

  await expect(page).toHaveURL(`${APP}/`);
});

test('the profile is completed and saved with its ETag', async () => {
  const backend = await openDonorHome();
  await page.goto(`${APP}/donor/profile/edit`);

  await page.getByLabel('Fecha de nacimiento').fill('1995-03-07');
  await page.getByLabel('Femenino').check();
  await page.getByRole('button', { name: 'Guardar cambios' }).click();

  await expect(page).toHaveURL(`${APP}/donor/profile`);
  await expect(page.getByText('Cambios guardados.')).toBeVisible();
  const [put] = backend.calls.filter((call) => call.method === 'PUT');
  expect(put.ifMatch).toBe('"1"');
  expect(put.body).toMatchObject({ birthDate: '1995-03-07', sex: 'FEMALE' });
});
