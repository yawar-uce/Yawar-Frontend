import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Locator, type Page } from '@playwright/test';
import { passwordIn } from './localStack';

// Helpers of the suite against the real local stack. Staff are the accounts of the local Active Directory (deploy/ad/users.csv of
// Yawar-Backend); their passwords are read from the file its seed writes and never printed: `fillSecret` hides them from the
// errors of Playwright, which quote what was being typed.

export const WEB = process.env.E2E_REAL_WEB_URL ?? 'http://localhost:5173';
export const API = process.env.E2E_REAL_API_URL ?? 'http://localhost:8000';
export const KEYCLOAK = process.env.E2E_KEYCLOAK_URL ?? 'http://localhost:8080';
export const MAILPIT = process.env.E2E_MAILPIT_URL ?? 'http://localhost:8025';
/** `E2E_REAL_COLD_CHAIN=off`: the stack runs without ms-cold-chain (profile `coldchain`), and what needs it is left out. */
export const COLD_CHAIN = process.env.E2E_REAL_COLD_CHAIN !== 'off';
/** `E2E_REAL_FRONT_DOOR=gateway`: the Spring gateway answers on the port of the API, not the edge proxy that stands for Amazon API Gateway. */
export const SPRING_GATEWAY = process.env.E2E_REAL_FRONT_DOOR === 'gateway';

const SECRETS = process.env.E2E_REAL_STAFF_PASSWORDS ?? resolve(import.meta.dirname, '../../../Yawar-Backend/deploy/ad/.secrets/passwords.env');

export interface Account {
  username: string;
  password: string;
}

export const staff = (username: string): Account => ({ username, password: passwordIn(readFileSync(SECRETS, 'utf8'), username) });

export const h1 = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
export const dialog = (page: Page, name?: string | RegExp) => page.getByRole('dialog', name === undefined ? {} : { name });
/** The value next to a label of the data list of a detail. */
/** The value of a row of a detail: its first `dd`. A second one, when there is one, is a note about the value. */
export const value = (page: Page, label: string) =>
  page.locator('dl > div').filter({ has: page.locator('dt', { hasText: new RegExp(`^${label}$`) }) }).locator('dd').first();
export const historyItems = (page: Page) => page.getByRole('region', { name: 'Historial' }).getByRole('listitem');

async function fillSecret(field: Locator, secret: string) {
  await field.fill(secret).catch(() => {
    throw new Error('could not type the password (its value is not shown)');
  });
}

/** Types the account in the form of Keycloak that is open. */
async function submitCredentials(page: Page, { username, password }: Account) {
  await page.locator('#username').fill(username);
  // Keycloak may ask for the username and the password on separate screens.
  if (!(await page.locator('#password').isVisible())) await page.locator('[type="submit"]').click();
  await fillSecret(page.locator('#password'), password);
  await page.locator('[type="submit"]').click();
}

/** Signs in from a screen of the role, as a person who opens its address does. */
export async function signIn(page: Page, account: Account, path: string) {
  await page.goto(path);
  await page.getByRole('main').getByRole('button', { name: 'Iniciar sesión' }).click();
  await submitCredentials(page, account);
  await page.waitForURL((url) => url.origin === WEB && url.pathname === path.split('?')[0]);
}

export async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page.getByRole('button', { name: 'Iniciar sesión' }).first()).toBeVisible();
}

async function mailTo(page: Page, address: string) {
  const search = await page.request.get(`${MAILPIT}/api/v1/search`, { params: { query: `to:${address}` } });
  return (await search.json()).messages as Array<{ ID: string }>;
}

/** Registers a fictional donor through the real sign-up screens, verifies the email and completes the profile. */
export async function signUpDonor(page: Page, run: string): Promise<Account> {
  const donor = { username: `e2e.real.${run}@example.test`, password: `E2e-${crypto.randomUUID()}` };
  await page.goto('/signup');
  await page.getByLabel('Correo electrónico').fill(donor.username);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Continuar con correo' }).click();
  await page.locator('input[name="privacy_consent"][value="accepted"]').check();
  await page.locator('[type="submit"]').click();
  await expect.poll(async () => (await mailTo(page, donor.username)).length).toBeGreaterThan(0);
  const [message] = await mailTo(page, donor.username);
  const body = await (await page.request.get(`${MAILPIT}/api/v1/message/${message.ID}`)).json();
  await page.goto(/https?:\/\/\S*action-token\S*/.exec(body.Text)![0]);
  await fillSecret(page.locator('input[name="password-new"]'), donor.password);
  await fillSecret(page.locator('input[name="password-confirm"]'), donor.password);
  await page.locator('[type="submit"]').click();
  await expect(h1(page, 'Portal del donante')).toBeVisible();

  await page.goto('/donor/profile/edit');
  await page.getByLabel('Fecha de nacimiento').fill('1995-03-07');
  await page.getByLabel('Femenino').check();
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByText('Cambios guardados.')).toBeVisible();
  return donor;
}

/** The weekday of today in Ecuador, as the form of the points writes it ("Sábado"). */
export function todayInEcuador(): string {
  const name = new Intl.DateTimeFormat('es-EC', { weekday: 'long', timeZone: 'America/Guayaquil' }).format(new Date());
  return name[0].toUpperCase() + name.slice(1);
}

/** Recruitment creates a point that is open today, so a donation can be booked and recorded on the same day. */
export async function createPointOpenToday(page: Page, name: string, slotMinutes = 30) {
  await page.goto('/staff/points/new');
  await page.getByLabel(/Nombre del punto/).fill(name);
  await page.getByLabel(/Dirección/).fill('Av. Amazonas y Naciones Unidas, Quito');
  await page.getByLabel(/Latitud/).fill('-0.1765');
  await page.getByLabel(/Longitud/).fill('-78.4847');
  await page.getByLabel(/^Día/).selectOption({ label: todayInEcuador() });
  await page.getByLabel(/^Abre/).fill('00:00');
  await page.getByLabel(/^Cierra/).fill('23:30');
  await page.getByLabel(/Minutos por cupo/).fill(`${slotMinutes}`);
  await page.getByLabel(/Personas por cupo/).fill('4');
  await page.getByRole('button', { name: 'Crear punto' }).click();
  await expect(page.getByRole('status').first()).toContainText('Punto creado');
}

/**
 * Presses «Cargar más» until the target shows. A list comes in pages, and in a stack that has run for long what a run
 * has just created is pages below; the button is also away while a page is on its way, so each try starts again.
 */
export async function loadMoreUntil(page: Page, target: Locator) {
  await expect(async () => {
    if (await target.isVisible()) return;
    await page.getByRole('button', { name: 'Cargar más' }).click({ timeout: 5_000 });
    throw new Error('not in the pages loaded so far');
  }).toPass({ timeout: 90_000, intervals: [500] });
}

/** Books the first free slot of a point and returns the code of the appointment, the one reception asks for. */
export async function bookFirstSlot(page: Page, point: string): Promise<string> {
  await page.goto('/donor/points');
  const article = page.getByRole('article', { name: point });
  await loadMoreUntil(page, article);
  await article.getByRole('button', { name: /^Reservar el/ }).first().click();
  await dialog(page, 'Confirma tu reserva').getByRole('button', { name: 'Confirmar reserva' }).click();
  const booked = dialog(page, 'Tu cita está reservada');
  // A new donor may wait for the eligibility projection of ms-appointments: the app repeats the request by itself.
  await expect(booked).toBeVisible({ timeout: 45_000 });
  return (await booked.locator('.appointment-code__value [aria-hidden="true"]').innerText()).trim();
}

/** Repeats a read until what another service has to tell arrives (the services talk by events and nothing serves /ws yet). */
export async function refreshUntil(page: Page, check: () => Promise<void>) {
  await expect(async () => {
    // By its whole name: a counted campaign also offers «Actualizar el conteo».
    await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
    await check();
  }).toPass({ timeout: 45_000, intervals: [1_000, 2_000, 3_000] });
}

/** What the container of a service of the local stack has written in the last ten minutes. */
export function logOf(service: string): string {
  const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  const [container] = docker('ps', '-q', '--filter', `label=com.docker.compose.service=${service}`).split('\n');
  if (!container) throw new Error(`no container of ${service} is running`);
  return docker('logs', '--since', '10m', container);
}

/** The access token the app sends, read from its next request to the API. Kept in memory, never printed. */
export async function tokenOf(page: Page, action: () => Promise<unknown>): Promise<string> {
  const request = page.waitForRequest((candidate) => candidate.url().startsWith(API) && 'authorization' in candidate.headers());
  await action();
  return (await request).headers().authorization;
}

/** A screen worth seeing: it stays a moment in a recording, and E2E_REAL_SHOTS names the folder of the screenshots. */
export async function shot(page: Page, name: string) {
  if (process.env.E2E_REAL_RECORD === '1') {
    await page.waitForTimeout(2_000);
    const history = page.getByRole('heading', { name: 'Historial' });
    if (await history.isVisible()) {
      await history.evaluate((heading) => heading.scrollIntoView({ behavior: 'smooth' }));
      await page.waitForTimeout(3_000);
    }
  }
  const folder = process.env.E2E_REAL_SHOTS;
  if (!folder) return;
  mkdirSync(folder, { recursive: true });
  // The backdrop of a dialog covers the window only, so a dialog is shown as the person sees it.
  await page.screenshot({ path: `${folder}/${name}.png`, fullPage: (await dialog(page).count()) === 0 });
}
