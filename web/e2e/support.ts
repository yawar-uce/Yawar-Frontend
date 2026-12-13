import { expect, type APIRequestContext, type Page } from '@playwright/test';

// Helpers of the real-stack scenarios that need accounts (appointments.spec.ts). donor.spec.ts keeps its own copies of the
// sign-up and sign-in steps: it is the older file and is not touched here.
//
// Running them (from web/, local stack up): `E2E_KEYCLOAK_ADMIN_PASSWORD=<local admin password> npx playwright test e2e/appointments.spec.ts`.
// Optional: E2E_KEYCLOAK_ADMIN_USER (default `admin`), E2E_KEYCLOAK_URL, E2E_MAILPIT_URL. The admin password is the one of the local
// Keycloak container (read it from its environment); never write it in a file or commit it. The admin API is used only to create
// and remove the `e2e.*@example.test` users of the run. Pass `--output /tmp/<dir>` if test-results is not writable.

export const KEYCLOAK = process.env.E2E_KEYCLOAK_URL ?? 'http://localhost:8080';
export const MAILPIT = process.env.E2E_MAILPIT_URL ?? 'http://localhost:8025';
export const REALM = 'yawar-dev';

/** The Keycloak admin password of the local stack. Without it no staff user can be made and no account can be removed. */
export const ADMIN_PASSWORD = process.env.E2E_KEYCLOAK_ADMIN_PASSWORD;

export interface Account {
  email: string;
  password: string;
}

/** A fictional account, new on every run. The password is generated, so none is stored in the repository. */
export function newAccount(kind: string, run: string): Account {
  return { email: `e2e.${kind}.${run}@example.test`, password: `E2e-${crypto.randomUUID()}` };
}

async function mailCount(request: APIRequestContext, address: string): Promise<number> {
  const response = await request.get(`${MAILPIT}/api/v1/search`, { params: { query: `to:${address}` } });
  return (await response.json()).messages_count;
}

async function verificationLink(request: APIRequestContext, address: string): Promise<string> {
  await expect.poll(() => mailCount(request, address)).toBeGreaterThan(0);
  const search = await request.get(`${MAILPIT}/api/v1/search`, { params: { query: `to:${address}` } });
  const [message] = (await search.json()).messages;
  const body = await (await request.get(`${MAILPIT}/api/v1/message/${message.ID}`)).json();
  return body.Text.match(/https?:\/\/\S*action-token\S*/)[0];
}

/** Registers a donor with email and password through the real sign-up screens, verifies the email and lands on the portal. */
export async function signUpDonor(page: Page, request: APIRequestContext, account: Account) {
  await page.goto('/signup');
  await page.getByLabel('Correo electrónico').fill(account.email);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Continuar con correo' }).click();
  await page.locator('input[name="privacy_consent"][value="accepted"]').check();
  await page.locator('[type="submit"]').click();
  await expect(page.getByText('Verificación del email').first()).toBeVisible();

  await page.goto(await verificationLink(request, account.email));
  await page.locator('input[name="password-new"]').fill(account.password);
  await page.locator('input[name="password-confirm"]').fill(account.password);
  await page.locator('[type="submit"]').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Portal del donante' })).toBeVisible();
}

/** Signs in through Keycloak from the page that asks for it (`path` is a screen of the role). */
export async function signIn(page: Page, account: Account, path: string) {
  await page.goto(path);
  await page.getByRole('main').getByRole('button', { name: 'Iniciar sesión' }).click();
  await page.locator('#username').fill(account.email);
  // Keycloak may ask for the username and the password on separate screens.
  if (!(await page.locator('#password').isVisible())) await page.locator('[type="submit"]').click();
  await page.locator('#password').fill(account.password);
  await page.locator('[type="submit"]').click();
}

async function adminHeaders(request: APIRequestContext): Promise<Record<string, string>> {
  const token = await request.post(`${KEYCLOAK}/realms/master/protocol/openid-connect/token`, {
    form: {
      grant_type: 'password',
      client_id: 'admin-cli',
      username: process.env.E2E_KEYCLOAK_ADMIN_USER ?? 'admin',
      password: ADMIN_PASSWORD ?? '',
    },
  });
  expect(token.ok(), 'the Keycloak admin login works').toBe(true);
  return { Authorization: `Bearer ${(await token.json()).access_token}` };
}

/** Creates a verified user with one realm role (for example `recruitment`). Needs the admin password. */
export async function createStaffUser(request: APIRequestContext, account: Account, role: string) {
  const headers = await adminHeaders(request);
  const created = await request.post(`${KEYCLOAK}/admin/realms/${REALM}/users`, {
    headers,
    data: {
      username: account.email,
      email: account.email,
      firstName: 'E2E',
      lastName: 'Staff',
      enabled: true,
      emailVerified: true,
      // The realm's user profile requires the LOPDP consent (privacy_consent = accepted) from every user; without it Keycloak
      // asks the account to be updated at the first sign-in. This user is fictional, so the test records it.
      attributes: { privacy_consent: ['accepted'] },
      credentials: [{ type: 'password', value: account.password, temporary: false }],
    },
  });
  expect(created.status(), 'the staff user is created').toBe(201);
  const id = created.headers().location.split('/').pop()!;
  const found = await request.get(`${KEYCLOAK}/admin/realms/${REALM}/roles/${role}`, { headers });
  expect(found.ok(), `the realm role ${role} exists`).toBe(true);
  const mapped = await request.post(`${KEYCLOAK}/admin/realms/${REALM}/users/${id}/role-mappings/realm`, {
    headers,
    data: [await found.json()],
  });
  expect(mapped.status(), 'the role is mapped to the staff user').toBe(204);
}

/** Removes the accounts of this run, and only those (exact email). Does nothing without the admin password. */
export async function removeUsers(request: APIRequestContext, emails: string[]) {
  if (!ADMIN_PASSWORD) return;
  const headers = await adminHeaders(request);
  for (const email of emails) {
    const users = await request.get(`${KEYCLOAK}/admin/realms/${REALM}/users`, { headers, params: { email, exact: 'true' } });
    for (const user of await users.json()) {
      await request.delete(`${KEYCLOAK}/admin/realms/${REALM}/users/${user.id}`, { headers });
    }
  }
}
