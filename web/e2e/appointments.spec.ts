import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { ADMIN_PASSWORD, createStaffUser, newAccount, removeUsers, signIn, signUpDonor } from './support';

// Appointments (HU-07, HU-08, YAW-239) against the real local stack: Keycloak, API Gateway, ms-donors, ms-appointments.
// Nothing is simulated here; the simulated twin of these scenarios is e2e-mock/appointments.mock.spec.ts.
//
// Accounts: donors register through the real sign-up screens (like donor.spec.ts). A recruitment user, who creates and closes
// the points of the run, can only be made with the Keycloak admin password (E2E_KEYCLOAK_ADMIN_PASSWORD, the same variable
// donor.spec.ts uses for its clean-up). Without it the staff scenarios are skipped with that reason, and the donor journey
// uses a bookable slot of the points that already exist. Every user and point of a run is named e2e.* or E2E <run>.

const run = `${Date.now()}`;
const donorA = newAccount('donor-a', run);
const donorB = newAccount('donor-b', run);
const staff = newAccount('staff', run);
const POINT = `E2E ${run} abierto`;
const POINT_ONE = `E2E ${run} cupo uno`;

const hasAdmin = Boolean(ADMIN_PASSWORD);
let staffReady = false;

const SLOT = /^Reservar el .+ a las \d{2}:\d{2}, \d+ cupos?$/;
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name });
const h1 = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

// One worker runs them in file order (playwright.config.ts). Serial mode is not used: it would skip the donor journey
// whenever the staff scenario is skipped for lack of the admin password.
test.setTimeout(180_000);

/** The accessible name of a locator (the label of a slot button), to find the same control on another page. */
async function nameOf(locator: Locator): Promise<string> {
  return locator.evaluate((element) => element.getAttribute('aria-label') ?? element.textContent ?? '');
}

async function createPoint(page: Page, name: string, capacity: string) {
  await page.goto('/staff/points/new');
  await page.getByLabel(/Nombre del punto/).fill(name);
  await page.getByLabel(/Dirección/).fill('Av. de las pruebas y calle e2e, Quito');
  await page.getByLabel(/Latitud/).fill('-0.1807');
  await page.getByLabel(/Longitud/).fill('-78.4678');
  // One weekly window with the defaults of the form (Monday 08:00 to 12:00, 30-minute slots); only the places change.
  await page.getByLabel(/Personas por cupo/).fill(capacity);
  await page.getByRole('button', { name: 'Crear punto' }).click();
  await expect(page.getByRole('status').first()).toContainText('Punto creado', { timeout: 15_000 });
}

async function closePoint(page: Page, name: string) {
  await page.goto('/staff/points');
  await page.getByRole('button', { name: `Cerrar punto ${name}` }).click();
  await dialog(page, '¿Cerrar este punto?').getByRole('button', { name: 'Cerrar punto' }).click();
  await expect(page.getByRole('status').first()).toContainText('Punto cerrado', { timeout: 15_000 });
}

async function staffPage(browser: Browser) {
  const page = await browser.newPage();
  await signIn(page, staff, '/staff/points');
  await expect(h1(page, 'Gestión de puntos')).toBeVisible();
  return page;
}

/**
 * Presses «Confirmar reserva» and waits for the answer of the real service. A new donor may be refused with 409
 * `donor-not-ready` until the eligibility projection of ms-appointments has the donor: the app then says «Estamos preparando
 * tu cuenta…» and repeats the same request. When the projection never arrives the scenario is marked fixme with that reason
 * (never skipped silently, never faked) after the screen was checked to take that path.
 */
async function confirmBooking(page: Page, who: string) {
  await dialog(page, 'Confirma tu reserva').getByRole('button', { name: 'Confirmar reserva' }).click();
  const booked = dialog(page, 'Tu cita está reservada');
  const preparing = page.getByText('Estamos preparando tu cuenta…');
  const refused = page.getByRole('alert');
  await expect(booked.or(preparing).or(refused).first()).toBeVisible({ timeout: 30_000 });
  if (await booked.isVisible()) return booked;

  if (await preparing.isVisible()) {
    // The path of the contract: the same request is repeated by itself, then a clear message offers a manual retry.
    await expect(booked.or(refused).first()).toBeVisible({ timeout: 40_000 });
    if (await booked.isVisible()) return booked;
    await expect(refused).toContainText('Todavía estamos preparando tu cuenta');
    const reason = `ms-appointments answers 409 donor-not-ready for the new donor ${who}: the eligibility projection is not fed yet`;
    test.info().annotations.push({ type: 'blocked-by-backend', description: reason });
    test.fixme(true, reason);
  }
  throw new Error(`the booking of ${who} ended with: ${await refused.first().innerText()}`);
}

test.afterAll(async ({ browser, request }) => {
  if (staffReady) {
    const page = await staffPage(browser);
    for (const name of [POINT, POINT_ONE]) {
      await closePoint(page, name).catch((error: Error) => console.warn(`could not close "${name}": ${error.message}`));
    }
    await page.close();
  }
  // Only the e2e.* accounts of this run; a no-op without the admin password.
  await removeUsers(request, [donorA.email, donorB.email, staff.email]);
});

test.describe('staff', () => {
  test.skip(!hasAdmin, 'needs E2E_KEYCLOAK_ADMIN_PASSWORD to create a recruitment user (and to remove it afterwards)');

  test('a recruitment user creates the points of the run', async ({ browser, request }) => {
    await createStaffUser(request, staff, 'recruitment');
    staffReady = true;
    const page = await staffPage(browser);
    await createPoint(page, POINT, '4');
    await createPoint(page, POINT_ONE, '1');
    await expect(page.getByRole('rowheader', { name: new RegExp(POINT) })).toBeVisible();
    await page.close();
  });
});

test('a donor books a slot, sees it in Mis citas, reschedules it and cancels it', async ({ page, request }) => {
  await signUpDonor(page, request, donorA);

  await test.step('the gateway routes the reads of Mis citas and of the points, and exposes what the client needs', async () => {
    const read = (path: string) => page.waitForResponse((response) => response.request().method() === 'GET' && new URL(response.url()).pathname === path);
    const mine = read('/api/v1/appointments/me');
    await page.goto('/donor/appointments');
    expect((await mine).status()).toBe(200);
    // A new donor has no appointments.
    await expect(page.getByText('Aún no tienes citas.')).toBeVisible();

    const points = read('/api/v1/donation-points');
    await page.getByRole('link', { name: 'Ver puntos de donación' }).click();
    const answer = await points;
    expect(answer.status()).toBe(200);
    // A browser hides every header the gateway does not list in Access-Control-Expose-Headers: without ETag the list of
    // appointments cannot offer «Reprogramar», and without Retry-After the client cannot wait before repeating.
    expect(await answer.headerValue('access-control-expose-headers')).toMatch(/ETag/i);
  });

  await test.step('step 1: choose a free slot of a real point', async () => {
    await expect(h1(page, 'Puntos de donación')).toBeFocused();
    // The gateway answered, with points or with none: no error state.
    await expect(page.getByRole('alert')).toHaveCount(0);
    const scope = staffReady ? page.getByRole('article', { name: POINT }) : page;
    const slots = scope.getByRole('button', { name: SLOT });
    if ((await slots.count()) === 0) {
      const reason = 'the stack has no bookable slot and no recruitment user could be made to create a point (see the staff scenario)';
      test.info().annotations.push({ type: 'blocked-by-environment', description: reason });
      test.fixme(true, reason);
    }
    await slots.first().click();
  });

  await test.step('step 2: confirm; step 3: read the appointment', async () => {
    const booked = await confirmBooking(page, 'A');
    await expect(booked.getByText(/^Tu cita quedó reservada en .+ \(hora de Ecuador\)\. Código de cita: .+\.$/)).toBeVisible();
    await booked.getByRole('link', { name: 'Ver mis citas' }).click();
  });

  await test.step('Mis citas shows it, with its actions', async () => {
    await expect(h1(page, 'Mis citas')).toBeFocused();
    await expect(page.getByText('Reservada', { exact: true })).toBeVisible();
    // The list item carries the ETag only when the gateway exposes it to the browser; without it «Reprogramar» is not offered.
    await expect(page.getByRole('button', { name: /^Reprogramar la cita/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Cancelar cita el/ })).toBeVisible();
  });

  await test.step('reschedule with If-Match', async () => {
    await page.getByRole('button', { name: /^Reprogramar la cita/ }).click();
    const picker = dialog(page, 'Reprograma tu cita');
    const options = picker.getByRole('button', { name: /^Reprogramar para el/ });
    await expect(options.first()).toBeVisible({ timeout: 15_000 });
    const put = page.waitForResponse((response) => response.request().method() === 'PUT' && response.url().includes('/api/v1/appointments/'));
    await options.first().click();
    await dialog(page, 'Confirma la reprogramación').getByRole('button', { name: 'Confirmar reprogramación' }).click();
    await expect(dialog(page, 'Tu cita se reprogramó')).toBeVisible();
    const response = await put;
    expect(response.status()).toBe(200);
    expect(response.request().headers()['if-match']).toMatch(/^"\d+"$/);
    expect(await response.headerValue('etag')).toMatch(/^"\d+"$/);
    await dialog(page, 'Tu cita se reprogramó').getByRole('button', { name: 'Cerrar', exact: true }).click();
    await expect(page.getByText('Reservada', { exact: true })).toBeVisible();
  });

  await test.step('cancel', async () => {
    await page.getByRole('button', { name: /^Cancelar cita el/ }).click();
    await dialog(page, '¿Cancelar tu cita?').getByRole('button', { name: 'Sí, cancelar cita' }).click();
    await expect(page.getByText(/^Cancelaste tu cita en /)).toBeVisible();
    await expect(page.getByText('Cancelada por ti')).toBeVisible();
    await expect(page.getByRole('button', { name: /^(Reprogramar|Cancelar cita)/ })).toHaveCount(0);
  });
});

test.describe('race', () => {
  test.skip(!hasAdmin, 'needs the recruitment user that creates the point with one place per slot');

  test('two donors want the last place: one books and the other gets slot-full', async ({ browser, request }) => {
    const pageA = await browser.newPage();
    const pageB = await browser.newPage();
    await signUpDonor(pageB, request, donorB);
    await signIn(pageA, donorA, '/donor/points');
    await expect(h1(pageA, 'Portal del donante').or(h1(pageA, 'Puntos de donación'))).toBeVisible();

    const open = async (page: Page, label?: string) => {
      await page.goto('/donor/points');
      await expect(h1(page, 'Puntos de donación')).toBeFocused();
      const article = page.getByRole('article', { name: POINT_ONE });
      const slot = label === undefined ? article.getByRole('button', { name: SLOT }).first() : article.getByRole('button', { name: label, exact: true });
      return { slot, label: label ?? (await nameOf(slot)) };
    };

    // Donor A already has no active appointment (the journey cancelled it) and both want the same slot, which has one place.
    const first = await open(pageB);
    await first.slot.click();
    await expect(dialog(pageB, 'Confirma tu reserva')).toBeVisible();
    const second = await open(pageA, first.label);
    await second.slot.click();

    const booked = await confirmBooking(pageA, 'A');
    await expect(booked).toBeVisible();

    await dialog(pageB, 'Confirma tu reserva').getByRole('button', { name: 'Confirmar reserva' }).click();
    const refused = pageB.getByRole('alert');
    await expect(refused).toContainText('Ese cupo ya no está disponible.', { timeout: 30_000 });
    await dialog(pageB, 'Confirma tu reserva').getByRole('button', { name: 'Ver otros horarios' }).click();
    await expect(pageB.getByRole('button', { name: first.label, exact: true })).toHaveCount(0);

    await pageA.close();
    await pageB.close();
  });
});
