import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const KEYCLOAK = process.env.E2E_KEYCLOAK_URL ?? 'http://localhost:8080';
const MAILPIT = process.env.E2E_MAILPIT_URL ?? 'http://localhost:8025';
const REALM = 'yawar-dev';

// Fictional donor, new on every run; the password is generated so none is stored in the repo.
const run = `${Date.now()}`;
const email = `e2e.${run}@example.test`;
const password = `E2e-${crypto.randomUUID()}`;

const CONSENT_REQUIRED =
  'Necesitamos tu consentimiento para tratar tus datos (LOPDP) y crear tu cuenta.';

async function continueWithEmail(page: Page, address: string, consent = true) {
  await page.goto('/signup');
  await page.getByLabel('Correo electrónico').fill(address);
  if (consent) await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Continuar con correo' }).click();
}

async function submitKeycloakRegistration(page: Page) {
  await page.locator('input[name="privacy_consent"][value="accepted"]').check();
  await page.locator('[type="submit"]').click();
}

async function mailCount(request: APIRequestContext, address: string): Promise<number> {
  const response = await request.get(`${MAILPIT}/api/v1/search`, {
    params: { query: `to:${address}` },
  });
  return (await response.json()).messages_count;
}

async function verificationLink(request: APIRequestContext, address: string): Promise<string> {
  await expect.poll(() => mailCount(request, address)).toBeGreaterThan(0);
  const search = await request.get(`${MAILPIT}/api/v1/search`, {
    params: { query: `to:${address}` },
  });
  const [message] = (await search.json()).messages;
  const body = await (await request.get(`${MAILPIT}/api/v1/message/${message.ID}`)).json();
  return body.Text.match(/https?:\/\/\S*action-token\S*/)[0];
}

async function expectDonorHome(page: Page) {
  await expect(page.getByRole('heading', { level: 1, name: 'Portal del donante' })).toBeVisible();
  // Only the answer of GET /api/v1/donors/me through the gateway fills this list.
  await expect(page.getByRole('listitem')).toContainText('Tratamiento de datos personales');
}

// A failure skips the rest: a restarted worker would not know the account of this run.
test.describe.configure({ mode: 'serial' });

/** Removes the account of this run when the local Keycloak admin password is provided. */
test.afterAll(async ({ playwright }) => {
  const adminPassword = process.env.E2E_KEYCLOAK_ADMIN_PASSWORD;
  if (!adminPassword) return;
  const request = await playwright.request.newContext();
  const token = await request.post(`${KEYCLOAK}/realms/master/protocol/openid-connect/token`, {
    form: {
      grant_type: 'password',
      client_id: 'admin-cli',
      username: process.env.E2E_KEYCLOAK_ADMIN_USER ?? 'admin',
      password: adminPassword,
    },
  });
  const headers = { Authorization: `Bearer ${(await token.json()).access_token}` };
  const users = await request.get(`${KEYCLOAK}/admin/realms/${REALM}/users`, {
    headers,
    params: { email, exact: 'true' },
  });
  for (const user of await users.json()) {
    await request.delete(`${KEYCLOAK}/admin/realms/${REALM}/users/${user.id}`, { headers });
  }
  await request.dispose();
});

test('hu01_sc3 without consent no account is created and the reason is explained', async ({
  page,
  request,
}) => {
  const address = `e2e.noconsent.${run}@example.test`;

  await continueWithEmail(page, address, false);

  await expect(page.getByRole('alert')).toHaveText(CONSENT_REQUIRED);
  await expect(page).toHaveURL(/\/signup$/);

  // The identity provider refuses it too, even if the app's check is skipped.
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Continuar con correo' }).click();
  await page.locator('#email').fill(address);
  await page.locator('[type="submit"]').click();
  await expect(page.getByText(CONSENT_REQUIRED)).toBeVisible();
  expect(await mailCount(request, address)).toBe(0);
});

test('hu01_sc1 signs up with email, verifies it and reaches the donor home', async ({
  page,
  request,
}) => {
  await continueWithEmail(page, email);
  await expect(page).toHaveURL(/code_challenge_method=S256/);
  await expect(page.locator('#email')).toHaveValue(email);
  await submitKeycloakRegistration(page);
  await expect(page.getByText('Verificación del email').first()).toBeVisible();

  await page.goto(await verificationLink(request, email));
  await page.locator('input[name="password-new"]').fill(password);
  await page.locator('input[name="password-confirm"]').fill(password);
  await page.locator('[type="submit"]').click();

  await expectDonorHome(page);
});

test('donor signs in, sees their home and signs out', async ({ page }) => {
  await page.goto('/donor');
  await page.getByRole('main').getByRole('button', { name: 'Iniciar sesión' }).click();
  await page.locator('#username').fill(email);
  // Keycloak may ask for the username and the password on separate screens.
  if (!(await page.locator('#password').isVisible())) await page.locator('[type="submit"]').click();
  await page.locator('#password').fill(password);
  await page.locator('[type="submit"]').click();

  await expectDonorHome(page);

  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();
});

test('hu03_sc1 the donor sees a non-blocking notice and their profile with empty values', async ({
  page,
}) => {
  await page.goto('/donor');
  await page.getByRole('main').getByRole('button', { name: 'Iniciar sesión' }).click();
  await page.locator('#username').fill(email);
  if (!(await page.locator('#password').isVisible())) await page.locator('[type="submit"]').click();
  await page.locator('#password').fill(password);
  await page.locator('[type="submit"]').click();
  await expectDonorHome(page);

  await expect(page.getByText('Tu perfil está incompleto')).toBeVisible();
  await page.getByRole('button', { name: 'Más tarde' }).click();
  await expect(page.getByText('Tu perfil está incompleto')).toBeHidden();

  await page.getByRole('link', { name: 'Mi perfil' }).click();
  await expect(page).toHaveURL(/\/donor\/profile$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Mi perfil' })).toBeFocused();
  await expect(page.getByText('falta fecha de nacimiento y sexo')).toBeVisible();
  await expect(page.getByText('Sin registrar').first()).toBeVisible();
});

async function signIn(page: Page) {
  await page.goto('/donor');
  await page.getByRole('main').getByRole('button', { name: 'Iniciar sesión' }).click();
  await page.locator('#username').fill(email);
  if (!(await page.locator('#password').isVisible())) await page.locator('[type="submit"]').click();
  await page.locator('#password').fill(password);
  await page.locator('[type="submit"]').click();
  await expectDonorHome(page);
}

test('after signing in, a reload restores the portal and the sign-in service notice never appears', async ({
  page,
}) => {
  await signIn(page);

  // The session comes back from the Keycloak cookie by the silent check, with nothing stored in the browser.
  await page.reload();
  await expectDonorHome(page);

  // The bound of the app on the identity service is 5 s: past it, a working Keycloak must have left no notice.
  await page.waitForTimeout(6000);
  await expect(page.locator('.auth-notice')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: 'Portal del donante' })).toBeVisible();
});

test('hu03_complete the donor fills birth date and sex and the notice disappears', async ({
  page,
}) => {
  await signIn(page);

  await page.getByRole('link', { name: 'Completar ahora' }).click();
  await expect(page).toHaveURL(/\/donor\/profile\/edit$/);

  // Birth date and sex are mandatory: the form says so and keeps the focus on the first error.
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByLabel('Fecha de nacimiento *')).toBeFocused();
  await expect(page.getByText('Indica tu fecha de nacimiento.')).toBeVisible();

  await page.getByLabel('Fecha de nacimiento *').fill('1995-03-07');
  await page.getByLabel('Femenino').check();
  await page.getByRole('button', { name: 'Guardar cambios' }).click();

  await expect(page).toHaveURL(/\/donor\/profile$/);
  await expect(page.getByText('Cambios guardados.')).toBeVisible();
  await expect(page.getByText('7 de marzo de 1995')).toBeVisible();
  await expect(page.getByText('Femenino')).toBeVisible();

  await page.getByRole('link', { name: 'Volver al portal del donante' }).click();
  await expect(page.getByText('Tu perfil está incompleto')).toBeHidden();
});

test('hu04_sc1 the donor changes the phone and the change is kept', async ({ page }) => {
  await signIn(page);

  await page.getByRole('link', { name: 'Mi perfil' }).click();
  await page.getByRole('link', { name: 'Editar mis datos' }).click();
  await page.getByLabel('Teléfono (opcional)').fill('+593990000001');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();

  await expect(page.getByText('Cambios guardados.')).toBeVisible();
  await expect(page.getByText('+593990000001')).toBeVisible();

  // The mandatory fields saved before are still there: the PUT sent the whole profile.
  await page.reload();
  await expect(page.getByText('7 de marzo de 1995')).toBeVisible();
  await expect(page.getByText('+593990000001')).toBeVisible();
});

test('hu05_sc2 the donor grants and revokes the communications consent', async ({ page }) => {
  await signIn(page);

  await page.getByRole('link', { name: 'Mis consentimientos' }).click();
  await expect(page).toHaveURL(/\/donor\/consents$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Mis consentimientos' })).toBeFocused();

  // Off by default; the data processing consent has no control to revoke it.
  const box = page.getByRole('checkbox', { name: 'Quiero recibir mensajes de campañas' });
  await expect(box).not.toBeChecked();
  await expect(page.getByRole('checkbox')).toHaveCount(1);

  // The box shows what the server answered, never what was asked, so it changes only after the request: click() and wait
  // for the state instead of check()/uncheck(), which fail when the state does not change at once.
  await box.click();
  await expect(box).toBeChecked();
  await expect(page.getByText('Aceptaste recibir mensajes de campañas.')).toBeVisible();
  await page.reload();
  await expect(box).toBeChecked();

  await box.click();
  await expect(box).not.toBeChecked();
  await expect(page.getByText('Ya no recibirás mensajes de campañas.')).toBeVisible();
  await page.reload();
  await expect(box).not.toBeChecked();
});

test('hu05 the donor downloads their data under the name the API gives', async ({ page }) => {
  await signIn(page);

  await page.getByRole('link', { name: 'Descargar mis datos' }).click();
  await expect(page).toHaveURL(/\/donor\/export$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Descargar mis datos' })).toBeFocused();

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar mis datos' }).click();
  const download = await downloading;

  expect(download.suggestedFilename()).toMatch(/^yawar-my-data-.*\.json$/);
  const path = await download.path();
  const { readFile } = await import('node:fs/promises');
  const data = JSON.parse(await readFile(path, 'utf8'));
  expect(data).toHaveProperty('profile');
  expect(data).toHaveProperty('consents');
  await expect(page.getByText('La descarga comenzó.')).toBeVisible();

  // Nothing of the file stays in the browser. The only entry the app keeps from signing in is the path to return to
  // (yawar.returnTo, a route and no data of the donor), which is left out of the count.
  const stored = await page.evaluate(() =>
    [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter((key) => key !== 'yawar.returnTo'),
  );
  expect(stored).toEqual([]);
});

test('hu01_sc2 an already registered email suggests sign-in or password recovery', async ({
  page,
}) => {
  await continueWithEmail(page, email);
  await page.locator('#email').fill(email);
  await submitKeycloakRegistration(page);

  await expect(
    page.getByText('Este correo ya está registrado. Inicia sesión o recupera tu contraseña.'),
  ).toBeVisible();
});

// Keep this scenario last: it removes the account the others use.
test('hu05_sc1 the donor deletes their account after a strong confirmation', async ({ page }) => {
  await signIn(page);

  await page.getByRole('link', { name: 'Mi perfil' }).click();
  await page.getByRole('link', { name: 'Eliminar mi cuenta' }).click();
  await expect(page).toHaveURL(/\/donor\/delete-account$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Eliminar mi cuenta' })).toBeFocused();
  await expect(page.getByText('Esta acción es inmediata e irreversible')).toBeVisible();

  // A wrong email, even with the box ticked, never enables the button: nothing is deleted.
  const confirm = page.getByRole('button', { name: 'Eliminar mi cuenta definitivamente' });
  await page.getByLabel(/escribe el correo de tu cuenta/i).fill('otra.persona@example.test');
  await page.getByLabel('Entiendo que es irreversible').check();
  await expect(page.getByText(/todavía no coincide/i)).toBeVisible();
  await expect(confirm).toBeDisabled();

  // The right email, in other case and with spaces around, is accepted.
  await page.getByLabel(/escribe el correo de tu cuenta/i).fill(`  ${email.toUpperCase()} `);
  await expect(page.getByText('El correo coincide.')).toBeVisible();
  await confirm.click();

  // The session ends and the donor lands on the start page.
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();

  // The account is gone from the identity provider: the same credentials no longer sign in.
  await page.goto('/donor');
  await page.getByRole('main').getByRole('button', { name: 'Iniciar sesión' }).click();
  await page.locator('#username').fill(email);
  if (!(await page.locator('#password').isVisible())) await page.locator('[type="submit"]').click();
  await page.locator('#password').fill(password);
  await page.locator('[type="submit"]').click();
  // Keycloak answers on its own pages (the sign-in form again, at login-actions/authenticate), never on the portal.
  await expect(page).toHaveURL(/\/realms\/[^/]+\/(protocol\/openid-connect|login-actions)\//);
  await expect(page.getByRole('heading', { level: 1, name: 'Portal del donante' })).toHaveCount(0);
});
