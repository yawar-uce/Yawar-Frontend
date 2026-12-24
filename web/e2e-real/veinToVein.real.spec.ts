import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { GRAFANA, linesWith, logsSince, publish, queues, runOnce, runningServices, sql, start, stop, waitingIn, type DomainEvent } from './stack';
import { API, COLD_CHAIN, MAILPIT, createPointOpenToday, dialog, h1, refreshUntil, shot, signIn, signOut, signUpDonor, staff, tokenOf, value, type Account } from './support';

// From vein to vein with the messages and the ledger (ms-notifications, ms-traceability): a donor books, is told, donates; the
// unit goes to a hospital; the ledger tells the whole story to who may read it, and the account is deleted at the end. Then the
// same stack with something broken, and what the donor left behind in logs, queues and the ledger.
//
// It stops services and alters one row of the ledger of the TEST database (and restores it), so it runs alone and only when
// asked for: E2E_REAL_VEIN_TO_VEIN=1, --project=veinToVein (README.md). The reminders need a short lead in the stack:
// NOTIFICATIONS_REMINDER_LEAD of the backend, two minutes here unless E2E_REAL_REMINDER_LEAD_MINUTES says another.

const run = `${Date.now()}`.slice(-6);
const POINT = `Punto vena a vena ${run}`;
const ADDRESS = 'Av. Amazonas y Naciones Unidas, Quito';
const LEAD_MS = Number(process.env.E2E_REAL_REMINDER_LEAD_MINUTES ?? 2) * 60_000;
const SLOT_MS = 5 * 60_000;
const ECUADOR = 'America/Guayaquil';
const began = new Date();
// A stand-in of Telegram in the stack (E2E_REAL_TELEGRAM_STAND_IN, its address): with it a donor links a chat, and the phone, the
// Telegram user and the chat of that donor are looked for too in what the services leave behind. All three are made up.
const TELEGRAM = process.env.E2E_REAL_TELEGRAM_STAND_IN;
const PHONE = `+5939${run}77`;
const HANDLE = `yawar_e2e_${run}`;
const CHAT = `770${run}0${run}`;

const hour = (at: Date) => new Intl.DateTimeFormat('es-EC', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: ECUADOR }).format(at);
const day = (at: Date) => new Intl.DateTimeFormat('es-EC', { day: 'numeric', month: 'long', timeZone: ECUADOR }).format(at);
/** The first slot that begins at least `ahead` milliseconds from now. */
const slotAfter = (ahead: number) => new Date(Math.ceil((Date.now() + ahead) / SLOT_MS) * SLOT_MS);
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const bell = (page: Page) => page.getByRole('banner').getByRole('link', { name: /^Notificaciones/ });
const messages = (page: Page, title: string) =>
  page.getByRole('list', { name: 'Mensajes' }).getByRole('listitem').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
const badge = (page: Page) => page.locator('.inv-unit-head .inv-badge');
const lastOfPath = (page: Page) => new URL(page.url()).pathname.split('/').pop()!;
const count = (database: string, statement: string) => Number(sql(database, statement));

/** A note for the report of the run, next to the screenshots. */
function note(name: string, lines: readonly string[]) {
  const folder = process.env.E2E_REAL_SHOTS;
  if (!folder) return;
  mkdirSync(folder, { recursive: true });
  writeFileSync(`${folder}/${name}.txt`, `${lines.join('\n')}\n`);
}

/** The texts of the mails Mailpit holds for an address whose subject or text has `words`. */
async function mails(page: Page, address: string, words: string): Promise<string[]> {
  const search = await page.request.get(`${MAILPIT}/api/v1/search`, { params: { query: `to:${address}` } });
  const found: string[] = [];
  for (const { ID } of (await search.json()).messages as Array<{ ID: string }>) {
    const { Subject, Text } = (await (await page.request.get(`${MAILPIT}/api/v1/message/${ID}`)).json()) as { Subject: string; Text: string };
    if (`${Subject}\n${Text}`.includes(words)) found.push(Text);
  }
  return found;
}

/**
 * The id of the donor of the session, which no answer of the API gives: ms-notifications joins it to the `sub` of the token, and
 * takes the verified address from the token once it knows the donor.
 */
async function knownToNotifications(page: Page): Promise<string> {
  const authorization = await tokenOf(page, () => page.goto('/donor/notifications'));
  const { sub } = JSON.parse(Buffer.from(authorization.split('.')[1], 'base64url').toString()) as { sub: string };
  let id = '';
  await expect
    .poll(
      async () => {
        await page.request.get(`${API}/api/v1/notifications/unread-count`, { headers: { authorization } });
        id = sql('notifications_db', `select r.donor_id from recipient r join contact c using (donor_id) where r.user_id = '${sub}' and c.email is not null`);
        return id;
      },
      { message: 'ms-notifications keeps the verified address of the donor', timeout: 45_000 },
    )
    .toMatch(/^[0-9a-f-]{36}$/);
  return id;
}

/** Books the slot of the point that begins at `at`, and returns the code reception asks for. */
async function book(page: Page, at: Date): Promise<string> {
  const article = page.getByRole('article', { name: POINT });
  // The list has arrived before «Cargar más» is looked for: the point of this run may be pages below.
  await expect(page.getByRole('article').first()).toBeVisible();
  for (const more = page.getByRole('button', { name: 'Cargar más' }); !(await article.isVisible()) && (await more.isVisible().catch(() => false)); ) await more.click();
  await article.getByRole('button', { name: new RegExp(`^Reservar el .* a las ${hour(at)}`) }).click();
  await dialog(page, 'Confirma tu reserva').getByRole('button', { name: 'Confirmar reserva' }).click();
  const booked = dialog(page, 'Tu cita está reservada');
  await expect(booked).toBeVisible({ timeout: 45_000 });
  return (await booked.locator('.appointment-code__value [aria-hidden="true"]').innerText()).trim();
}

async function recordDonation(page: Page, code: string) {
  await signIn(page, staff('yw.recruit01'), '/staff/intake');
  await page.getByLabel('Punto de donación').selectOption({ label: POINT });
  const row = page.getByRole('row').filter({ hasText: code });
  await row.getByRole('button', { name: /^Registrar donación/ }).click();
  await dialog(page).getByRole('button', { name: 'Registrar donación' }).click();
  await expect(dialog(page).getByText(/^Donación registrada: código/)).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Cerrar', exact: true }).click();
  await expect(row).toContainText('Donación registrada');
}

/** Logistics opens the unit of the point that waits in quarantine. */
async function openQuarantinedUnit(page: Page): Promise<string> {
  await page.getByLabel('Banco').selectOption({ label: POINT });
  await page.getByRole('button', { name: 'Filtrar' }).click();
  const link = page.getByRole('row').filter({ hasText: 'En cuarentena' }).getByRole('link', { name: /^Unidad / });
  await refreshUntil(page, () => expect(link).toHaveCount(1, { timeout: 1_000 }));
  await link.click();
  await expect(value(page, 'Estado')).toHaveText('En cuarentena');
  return lastOfPath(page);
}

/** A hospital asks for one unit of whole blood of a type, and the saga reserves it. Returns the id of the request. */
async function askFor(page: Page, bloodType: string): Promise<string> {
  await page.goto('/staff/requests/new');
  await page.getByLabel('Tipo de sangre').selectOption({ label: bloodType });
  await page.getByLabel('Componente').selectOption({ label: 'Sangre total' });
  await page.getByLabel('Cantidad de unidades').fill('1');
  await page.getByLabel('Prioridad').selectOption({ label: 'Urgente' });
  await expect(page.getByText(/^Disponible en la red: \d+ unidad/)).toBeVisible();
  await page.getByRole('button', { name: 'Enviar solicitud' }).click();
  await expect(h1(page, 'Detalle de la solicitud')).toBeVisible();
  await expect(badge(page)).toHaveText('Reservada');
  return lastOfPath(page);
}

async function dispatchAndDeliver(page: Page, request: string) {
  await signIn(page, staff('yw.logistics01'), `/staff/requests/${request}`);
  await page.getByRole('button', { name: 'Despachar' }).click();
  await dialog(page).getByRole('button', { name: 'Despachar' }).click();
  await expect(badge(page)).toHaveText('Despachada');
  await page.getByRole('button', { name: 'Confirmar entrega' }).click();
  await dialog(page).getByRole('button', { name: 'Confirmar entrega' }).click();
  await expect(badge(page)).toHaveText('Entregada');
}

const WHOLE_CHAIN = ['Donación registrada', 'Unidad ingresada al inventario', 'Unidad liberada y disponible', 'Unidad reservada para una solicitud', 'Solicitud despachada', 'Unidad entregada al hospital', 'Solicitud entregada'];

/** The chain of a unit, complete: every step of its life and no warning of a missing one. */
async function expectWholeChain(page: Page, unit: string) {
  await page.goto(`/staff/traceability/units/${unit}`);
  await expect(h1(page, 'Trazabilidad de la unidad')).toBeVisible();
  const timeline = page.getByRole('region', { name: 'Línea de tiempo' });
  await expect(async () => {
    await page.getByRole('button', { name: 'Actualizar' }).click();
    for (const step of WHOLE_CHAIN) await expect(timeline).toContainText(step, { timeout: 1_000 });
  }).toPass({ timeout: 90_000, intervals: [2_000, 3_000] });
  await expect(page.getByText('La cadena está incompleta')).toHaveCount(0);
}

let donor: Account;
let second: Account;
let third: Account;
let thirdCode = '';
let donorId = '';
let secondId = '';
let unit = '';
let correlation = '';

test.describe.configure({ mode: 'serial' });
// The waits are long here: a click that cannot be done must not use up the whole time of the test.
test.use({ actionTimeout: 30_000 });

test('before: two donors who verified their email, and a point open today with slots of five minutes', async ({ browser }) => {
  test.setTimeout(180_000);
  const [visitor, other, another, recruiter] = await Promise.all([
    browser.newPage(),
    (await browser.newContext()).newPage(),
    (await browser.newContext()).newPage(),
    (await browser.newContext()).newPage(),
  ]);
  await Promise.all([
    signUpDonor(visitor, run).then((account) => (donor = account)),
    signUpDonor(other, `${run}b`).then((account) => (second = account)),
    signUpDonor(another, `${run}c`).then((account) => (third = account)),
    signIn(recruiter, staff('yw.recruit01'), '/staff/points').then(() => createPointOpenToday(recruiter, POINT, 5)),
  ]);
  await expect(h1(visitor, 'Mi perfil')).toBeVisible();
  await shot(visitor, 'v01-donante-registrado');
});

test('from vein to vein: the donor is told each step, the hospital too, and the ledger keeps the story', async ({ page }) => {
  test.setTimeout(30 * 60_000);
  let code = '';
  let request = '';
  // The first appointment has its reminder before the second one: if the change did not cancel it, two reminders would arrive.
  const first = slotAfter(LEAD_MS + 90_000);
  const moved = new Date(first.getTime() + SLOT_MS);

  await test.step('1) the donor opens the app, and ms-notifications learns the verified address', async () => {
    await signIn(page, donor, '/donor');
    await expect(h1(page, 'Portal del donante')).toBeVisible();
    donorId = await knownToNotifications(page);
    await expect(bell(page)).toHaveAccessibleName('Notificaciones: Sin mensajes nuevos');
  });

  await test.step('2) books: the confirmation has the day, the hour, the place and the address, and the bell goes up with no reload', async () => {
    await page.goto('/donor/points');
    await page.evaluate(() => Object.assign(window, { sameLoad: true }));
    const answer = page.waitForResponse((response) => response.url() === `${API}/api/v1/appointments` && response.request().method() === 'POST' && response.status() === 201);
    code = await book(page, first);
    correlation = (await answer).headers()['x-correlation-id'];
    expect(correlation).toBeTruthy();
    await shot(page, 'v02-cita-reservada');
    await dialog(page).getByRole('link', { name: 'Ver mis citas' }).click();
    await expect(bell(page)).toHaveAccessibleName('Notificaciones: 1 mensaje sin leer', { timeout: 30_000 });
    expect(await page.evaluate(() => (window as { sameLoad?: boolean }).sameLoad), 'the page was not loaded again').toBe(true);

    await bell(page).click();
    const confirmation = messages(page, 'Tu cita para donar está confirmada');
    await expect(confirmation).toHaveCount(1);
    for (const part of [day(first), `a las ${hour(first)}`, POINT, ADDRESS]) await expect(confirmation).toContainText(part);
    await shot(page, 'v02-confirmacion-en-la-bandeja');
    await expect.poll(() => mails(page, donor.username, 'Tu cita para donar está confirmada'), { timeout: 45_000 }).toHaveLength(1);
    const [mail] = await mails(page, donor.username, 'Tu cita para donar está confirmada');
    for (const part of [day(first), `a las ${hour(first)}`, POINT, ADDRESS]) expect(mail).toContain(part);
  });

  await test.step('3) changes the appointment: the notice names the new hour and one reminder is left', async () => {
    await page.goto('/donor/appointments');
    await page.getByRole('button', { name: /^Reprogramar la cita/ }).click();
    await dialog(page, 'Reprograma tu cita')
      .getByRole('region', { name: new RegExp(escaped(POINT)) })
      .getByRole('button', { name: new RegExp(`^Reprogramar para el .* a las ${hour(moved)}`) })
      .click();
    await dialog(page, 'Confirma la reprogramación').getByRole('button', { name: 'Confirmar reprogramación' }).click();
    await expect(page.getByText('Tu cita se reprogramó').first()).toBeVisible();
    await shot(page, 'v03-cita-reprogramada');
    await dialog(page, 'Tu cita se reprogramó').getByRole('button', { name: 'Cerrar', exact: true }).click();

    await bell(page).click();
    const change = messages(page, 'Tu cita para donar cambió');
    await expect(change).toHaveCount(1, { timeout: 30_000 });
    for (const part of [day(moved), `a las ${hour(moved)}`, POINT, ADDRESS]) await expect(change).toContainText(part);
    const reminders = sql('notifications_db', `select to_char(remind_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') from appointment where donor_id = '${donorId}' and remind_at is not null`);
    expect(reminders.split('\n'), 'one reminder, of the new hour').toEqual([new Date(moved.getTime() - LEAD_MS).toISOString().replace('.000', '')]);
    await shot(page, 'v03-aviso-del-cambio');
  });

  await test.step('4) the reminder arrives with the lead of the stack, once, and the page shows it by itself', async () => {
    const reminder = messages(page, 'Recuerda tu cita para donar');
    await expect(reminder).toHaveCount(0);
    const due = moved.getTime() - LEAD_MS;
    // The job of the reminders looks every minute, and the sender every two seconds.
    await expect(reminder).toHaveCount(1, { timeout: Math.max(due - Date.now(), 0) + 100_000 });
    expect(Date.now(), 'not before its time').toBeGreaterThanOrEqual(due);
    await expect(reminder).toContainText(`a las ${hour(moved)}`);
    await expect(reminder).toContainText(POINT);
    await page.waitForTimeout(5_000);
    await expect(reminder).toHaveCount(1);
    expect(count('notifications_db', `select count(*) from notification where audiences @> ARRAY['donor:${donorId}'] and kind = 'APPOINTMENT_REMINDER'`)).toBe(1);
    await expect.poll(() => mails(page, donor.username, 'Recuerda tu cita para donar'), { timeout: 45_000 }).toHaveLength(1);
    await shot(page, 'v04-recordatorio');
    await signOut(page);
  });

  await test.step('5) reception records the donation, and the donor is thanked', async () => {
    await recordDonation(page, code);
    await shot(page, 'v05-donacion-registrada');
    await signOut(page);
    await expect.poll(() => mails(page, donor.username, 'Gracias por donar'), { timeout: 45_000 }).toHaveLength(1);
  });

  await test.step('6) logistics releases the unit with its blood type', async () => {
    await signIn(page, staff('yw.logistics01'), '/staff/inventory/units');
    unit = await openQuarantinedUnit(page);
    await page.getByRole('button', { name: 'Liberar unidad' }).click();
    await dialog(page).getByLabel('Tipo de sangre').selectOption({ label: 'O-' });
    await dialog(page).getByRole('button', { name: 'Liberar unidad' }).click();
    await expect(page.getByText('Unidad liberada: ya está disponible.')).toBeVisible();
    await expect(value(page, 'Estado')).toHaveText('Disponible');
    await shot(page, 'v06-unidad-liberada');
    await signOut(page);
  });

  await test.step('7) a hospital asks: it is told «reservada», «en camino» and «entregada», and another hospital is told nothing', async () => {
    await signIn(page, staff('yw.hospital01'), '/staff/stock');
    request = await askFor(page, 'O-');
    await expect(value(page, 'Unidades asignadas')).toContainText(/\S/);
    await signOut(page);
    await dispatchAndDeliver(page, request);
    await signOut(page);

    const ofTheRequest = (target: Page) => target.getByRole('list', { name: 'Mensajes' }).getByRole('listitem').filter({ has: target.locator(`a[href$="/staff/requests/${request}"]`) });
    await signIn(page, staff('yw.hospital01'), '/staff/notifications');
    await expect(ofTheRequest(page)).toHaveCount(3, { timeout: 45_000 });
    for (const title of ['Solicitud reservada', 'Solicitud en camino', 'Solicitud entregada']) {
      await expect(ofTheRequest(page).filter({ has: page.getByRole('heading', { name: title, exact: true }) })).toHaveCount(1);
    }
    await expect(ofTheRequest(page).first()).toContainText('1 unidad de sangre total O-');
    await shot(page, 'v07-avisos-del-hospital');
    await signOut(page);

    await signIn(page, staff('yw.hospital02'), '/staff/notifications');
    await expect(page.getByText(/^Mostrando|^No tienes mensajes$/).first()).toBeVisible();
    await expect(ofTheRequest(page)).toHaveCount(0);
    expect(count('notifications_db', `select count(distinct audience) from notification, unnest(audiences) audience where link like '%${request}'`), 'one hospital only').toBe(1);
    await shot(page, 'v07-otro-hospital-sin-avisos');
    await signOut(page);
  });

  await test.step('8) the ledger: logistics sees the whole chain without the donor, and the auditor also who donated', async () => {
    const bodies: string[] = [];
    const listen = async (response: { url(): string; text(): Promise<string> }) => {
      if (response.url().includes('/api/v1/traceability/')) bodies.push(await response.text().catch(() => ''));
    };
    page.on('response', listen);
    await signIn(page, staff('yw.logistics01'), '/staff/traceability');
    await expectWholeChain(page, unit);
    await expect(page.getByRole('main')).not.toContainText(/donante/i);
    await expect(page.getByRole('main')).not.toContainText(donorId);
    expect(bodies.length).toBeGreaterThan(0);
    expect(bodies.join('')).not.toContain('donorId');
    expect(bodies.join('')).not.toContain(donorId);
    await shot(page, 'v08-cadena-logistica-sin-donante');
    await signOut(page);
    page.off('response', listen);

    await signIn(page, staff('yw.auditor01'), '/staff/traceability');
    await expectWholeChain(page, unit);
    await expect(page.getByRole('region', { name: 'Donación' })).toContainText(donorId);
    await shot(page, 'v08-cadena-auditoria-con-donante');
  });

  await test.step('9) the ledger is whole; with one row altered it names its position, and whole again once restored', async () => {
    await page.goto('/staff/traceability/events');
    const verify = page.getByRole('button', { name: 'Verificar integridad' });
    await verify.click();
    await expect(page.getByText('El registro está íntegro')).toBeVisible({ timeout: 60_000 });
    await shot(page, 'v09-registro-integro');

    const position = count('traceability_db', `select position from event_ledger where event_type = 'inventory.unit.registered' and payload like '%${unit}%'`);
    const alter = (by: number) =>
      sql('traceability_db', `ALTER TABLE event_ledger DISABLE TRIGGER event_ledger_append_only; UPDATE event_ledger SET aggregate_version = aggregate_version + (${by}) WHERE position = ${position}; ALTER TABLE event_ledger ENABLE TRIGGER event_ledger_append_only;`);
    const before = sql('traceability_db', `select aggregate_version from event_ledger where position = ${position}`);
    alter(1_000_000);
    try {
      await verify.click();
      await expect(page.getByText(`Primera posición alterada: ${position}.`)).toBeVisible({ timeout: 60_000 });
      await shot(page, 'v09-registro-alterado');
    } finally {
      alter(-1_000_000);
    }
    expect(sql('traceability_db', `select aggregate_version from event_ledger where position = ${position}`)).toBe(before);
    expect(sql('traceability_db', `select tgenabled from pg_trigger where tgname = 'event_ledger_append_only'`), 'the ledger refuses changes again').toBe('O');
    await verify.click();
    await expect(page.getByText('El registro está íntegro')).toBeVisible({ timeout: 60_000 });
    await signOut(page);
  });

  await test.step('10) the administrator asks the donor to contact the blood bank: a fixed text, once, even with two clicks', async () => {
    await signIn(page, staff('yw.admin01'), '/staff/traceability');
    await page.goto(`/staff/traceability/units/${unit}`);
    const contact = page.getByRole('region', { name: 'Contactar al donante' });
    await expect(contact).toContainText('Recibirá el mensaje por el canal que eligió y en sus notificaciones.');
    await contact.getByRole('button', { name: 'Pedir al donante que nos contacte' }).click();
    const ask = dialog(page, 'Pedir al donante que nos contacte');
    await expect(ask).toContainText('«Comunícate con el banco de sangre»');
    await expect(ask.getByRole('textbox')).toHaveCount(0);
    await shot(page, 'v10-pedir-contacto');
    await ask.getByRole('button', { name: 'Enviar mensaje' }).dblclick();
    await expect(contact.getByRole('list', { name: 'Mensajes enviados al donante' }).getByRole('listitem')).toHaveCount(1);
    await shot(page, 'v10-mensaje-enviado');
    await signOut(page);

    await expect.poll(() => mails(page, donor.username, 'Comunícate con el banco de sangre'), { timeout: 45_000 }).toHaveLength(1);
    const [mail] = await mails(page, donor.username, 'Comunícate con el banco de sangre');
    expect(mail).toContain('Te pedimos que te comuniques con el banco de sangre.');
    expect(mail).not.toMatch(/motivo|resultado|enfermedad|diagn[oó]stico|examen|prueba de|reactiv|positiv/i);
    expect(count('notifications_db', `select count(*) from contact_request where donor_id = '${donorId}'`)).toBe(1);

    await signIn(page, donor, '/donor/notifications');
    const asked = messages(page, 'Comunícate con el banco de sangre');
    await expect(asked).toHaveCount(1);
    await expect(asked).toContainText('Te pedimos que te comuniques con el banco de sangre.');
    await expect(messages(page, 'Gracias por donar')).toHaveCount(1);
    await shot(page, 'v10-bandeja-del-donante');
  });

  await test.step('11) the donor deletes the account: ms-notifications keeps no contact, and the administrator sees it', async () => {
    await page.goto('/donor/profile');
    await page.getByRole('link', { name: 'Eliminar mi cuenta' }).click();
    await page.getByLabel(/escribe el correo de tu cuenta/i).fill(donor.username);
    await page.getByRole('checkbox', { name: 'Entiendo que es irreversible' }).check();
    await shot(page, 'v11-eliminar-cuenta');
    await page.getByRole('button', { name: 'Eliminar mi cuenta definitivamente' }).click();
    await expect(page.getByRole('button', { name: 'Iniciar sesión' }).first()).toBeVisible({ timeout: 45_000 });

    const left = () =>
      sql(
        'notifications_db',
        `select (select count(*) from contact where donor_id = '${donorId}') || ' contact, ' || (select count(*) from retained_contact where donor_id = '${donorId}') || ' retained, ' ||
           (select count(*) from telegram_link where donor_id = '${donorId}') || ' links, ' || (select count(*) from appointment where donor_id = '${donorId}') || ' appointments, ' ||
           (select count(*) from notification where audiences @> ARRAY['donor:${donorId}']) || ' messages, ' || (select count(*) from delivery where donor_id = '${donorId}') || ' deliveries'`,
      );
    await expect.poll(left, { timeout: 60_000 }).toBe('0 contact, 0 retained, 0 links, 0 appointments, 0 messages, 0 deliveries');
    expect(sql('notifications_db', `select erased from recipient where donor_id = '${donorId}'`)).toBe('t');
    expect(linesWith('notifications_db', donor.username), 'the address is nowhere in notifications_db').toBe(0);

    await signIn(page, staff('yw.admin01'), '/staff/traceability');
    await page.goto(`/staff/traceability/units/${unit}`);
    const contact = page.getByRole('region', { name: 'Contactar al donante' });
    await expect(contact).toContainText('Ya no es posible contactar a esta persona: eliminó su cuenta.');
    await expect(contact.getByRole('button', { name: 'Pedir al donante que nos contacte' })).toHaveCount(0);
    await shot(page, 'v11-ya-no-es-contactable');
    await signOut(page);
  });
});

test('with something broken: a service that was down catches up once, nothing is told twice, and a mail waits for its server', async ({ page }) => {
  test.setTimeout(25 * 60_000);
  const FRIDGE = randomUUID();
  const LABEL = `Refrigerador de prueba ${run}`;
  let code = '';
  let secondUnit = '';
  const confirmations = () => count('notifications_db', `select count(*) from notification where audiences @> ARRAY['donor:${secondId}'] and kind = 'APPOINTMENT_BOOKED'`);

  await test.step('ms-notifications is down while a donor books: the confirmation arrives when it is back, once', async () => {
    await signIn(page, second, '/donor');
    secondId = await knownToNotifications(page);
    stop('ms-notifications');
    try {
      await page.goto('/donor/points');
      // A confirmation of an appointment that has begun is not sent: the slot leaves time for the service to come back.
      code = await book(page, slotAfter(10 * 60_000));
      await shot(page, 'f1-reserva-sin-notificaciones');
    } finally {
      await start('ms-notifications');
    }
    await expect.poll(confirmations, { timeout: 120_000 }).toBe(1);
    await expect(async () => {
      await page.goto('/donor/notifications');
      await expect(messages(page, 'Tu cita para donar está confirmada')).toHaveCount(1, { timeout: 5_000 });
    }).toPass({ timeout: 90_000 });
    await page.waitForTimeout(5_000);
    expect(confirmations()).toBe(1);
    await shot(page, 'f1-confirmacion-al-volver');
    await signOut(page);
  });

  await test.step('ms-traceability is down during a whole saga, with an excursion of the fridge: its chain is complete when it is back', async () => {
    stop('ms-traceability');
    try {
      await recordDonation(page, code);
      await signOut(page);

      // The fridges come from ms-cold-chain, which this stack may not run: the release names one through the API, as the screen does.
      const authorization = await tokenOf(page, () => signIn(page, staff('yw.logistics01'), '/staff/inventory/units'));
      secondUnit = await openQuarantinedUnit(page);
      const read = await page.request.get(`${API}/api/v1/units/${secondUnit}`, { headers: { authorization } });
      const released = await page.request.post(`${API}/api/v1/units/${secondUnit}/release`, { headers: { authorization, 'if-match': read.headers().etag }, data: { bloodType: 'AB_NEG', fridgeId: FRIDGE } });
      expect(released.status()).toBe(200);
      await signOut(page);

      // Valid coldchain.excursion.* events of docs/asyncapi/ms-cold-chain.yaml: an excursion of that fridge that did not exceed the allowed time.
      const excursionId = randomUUID();
      const locationId = randomUUID();
      const startedAt = new Date().toISOString();
      const endedAt = new Date(Date.now() + 5_000).toISOString();
      const same = { excursionId, fridgeId: FRIDGE, label: LABEL, locationId, startedAt, demo: false };
      const event = (type: string, version: number, payload: object): DomainEvent => ({ eventId: randomUUID(), eventType: `coldchain.excursion.${type}`, aggregateId: excursionId, aggregateVersion: version, occurredAt: new Date().toISOString(), correlationId: randomUUID(), producer: 'ms-cold-chain', payload });
      const before = count('notifications_db', 'select count(*) from notification');
      await publish(page.request, event('started', 1, { ...same, temperature: 9.5, rangeMin: 2, rangeMax: 6, detectedAt: startedAt, detectedLate: false }));
      await publish(page.request, event('closed', 3, { ...same, endedAt, durationSeconds: 5, exceededAllowedTime: false, minTemperature: 4.2, maxTemperature: 9.5 }));

      await signIn(page, staff('yw.hospital01'), '/staff/stock');
      const request = await askFor(page, 'AB-');
      await signOut(page);
      await dispatchAndDeliver(page, request);
      await signOut(page);
      // ms-notifications does not listen to the cold chain: the three messages of the request are all that is new.
      await expect.poll(() => count('notifications_db', 'select count(*) from notification') - before, { timeout: 45_000 }).toBe(3);
      expect(count('notifications_db', `select count(*) from notification where body like '%${LABEL}%' or title ilike '%excursi%' or title ilike '%temperatura%'`)).toBe(0);
    } finally {
      await start('ms-traceability');
    }

    await signIn(page, staff('yw.logistics01'), '/staff/traceability');
    await expectWholeChain(page, secondUnit);
    const excursions = page.getByRole('region', { name: 'Excursiones de temperatura' });
    await expect(excursions).toContainText(LABEL);
    await expect(excursions).toContainText('No afectó a la unidad.');
    await shot(page, 'f2-cadena-completa-con-excursion');
    await signOut(page);
  });

  await test.step('an event that was already processed is delivered again: no second message and no second row', async () => {
    const row = sql(
      'traceability_db',
      `select json_build_object('eventId', event_id, 'eventType', event_type, 'aggregateId', aggregate_id, 'aggregateVersion', aggregate_version,
         'occurredAt', to_char(occurred_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), 'correlationId', correlation_id, 'producer', producer, 'payload', payload::json)
       from event_ledger where event_type = 'appointments.appointment.booked' and payload like '%${secondId}%' order by position desc limit 1`,
    );
    const booked = JSON.parse(row) as DomainEvent;
    const rows = count('traceability_db', 'select count(*) from event_ledger');
    await publish(page.request, booked);
    await expect.poll(async () => (await queues(page.request)).filter(({ name }) => /^(notifications\.appointments|traceability\.events)$/.test(name)).reduce((sum, queue) => sum + (queue.messages ?? 0), 0), { timeout: 30_000 }).toBe(0);
    await page.waitForTimeout(5_000);
    expect(confirmations(), 'still one confirmation').toBe(1);
    expect(count('traceability_db', `select count(*) from event_ledger where event_id = '${booked.eventId}'`)).toBe(1);
    expect(count('traceability_db', 'select count(*) from event_ledger'), 'no new row in the ledger').toBe(rows);
  });

  await test.step('the mail server is down: the message waits, the rest goes on, and it is delivered when the server is back', async () => {
    const delivery = () => sql('notifications_db', `select status from delivery where donor_id = '${secondId}' and kind = 'CONTACT_BLOOD_BANK' and channel = 'EMAIL'`);
    const tries = () => count('notifications_db', `select coalesce(max(attempts), 0) from delivery where donor_id = '${secondId}' and kind = 'CONTACT_BLOOD_BANK' and channel = 'EMAIL'`);
    stop('mailpit');
    try {
      await signIn(page, staff('yw.admin01'), '/staff/traceability');
      await page.goto(`/staff/traceability/units/${secondUnit}`);
      const contact = page.getByRole('region', { name: 'Contactar al donante' });
      await contact.getByRole('button', { name: 'Pedir al donante que nos contacte' }).click();
      await dialog(page, 'Pedir al donante que nos contacte').getByRole('button', { name: 'Enviar mensaje' }).click();
      await expect(contact.getByRole('list', { name: 'Mensajes enviados al donante' }).getByRole('listitem')).toHaveCount(1);
      await signOut(page);
      await expect.poll(tries, { message: 'a first try failed', timeout: 60_000 }).toBeGreaterThan(0);
      expect(delivery(), 'it waits for another try').toBe('PENDING');

      // The consumers are not held by the mail: the message is in the inbox, and a new event is processed meanwhile.
      await signIn(page, second, '/donor/notifications');
      await expect(messages(page, 'Comunícate con el banco de sangre')).toHaveCount(1);
      await page.goto('/donor/appointments');
      await signOut(page);
      const waiting = (await queues(page.request)).filter(({ name }) => name.startsWith('notifications.') && !/\.(retry|dlq)$/.test(name));
      expect(waiting.map(({ name, messages, consumers }) => `${name}: ${messages} waiting, ${consumers} consumer`)).toEqual(waiting.map(({ name }) => `${name}: 0 waiting, 1 consumer`));
      await shot(page, 'f4-correo-caido');
    } finally {
      await start('mailpit');
    }
    await expect.poll(delivery, { message: 'delivered at a later try', timeout: 240_000, intervals: [5_000] }).toBe('SENT');
    expect(tries()).toBeGreaterThan(1);
    await expect.poll(() => mails(page, second.username, 'Comunícate con el banco de sangre'), { timeout: 30_000 }).toHaveLength(1);
  });
});

test('with a phone, a Telegram user and a linked chat: the confirmation of the appointment goes to that chat', async ({ page }) => {
  test.skip(!TELEGRAM, 'the stack has no stand-in of Telegram (E2E_REAL_TELEGRAM_STAND_IN)');
  test.setTimeout(10 * 60_000);
  const sent = async () => ((await (await page.request.get(`${TELEGRAM}/control/sent`)).json()) as { sent: Array<{ chat_id: string; text: string }> }).sent;

  await test.step('the donor writes a phone and a Telegram user in the profile', async () => {
    await signIn(page, third, '/donor/profile/edit');
    await page.getByLabel('Teléfono (opcional)').fill(PHONE);
    await page.getByLabel('Usuario de Telegram (opcional)').fill(HANDLE);
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByText('Cambios guardados.')).toBeVisible();
  });

  await test.step('links the chat with the one-time link, as writing /start to the bot does', async () => {
    await knownToNotifications(page);
    const authorization = await tokenOf(page, () => page.goto('/donor/notifications/settings'));
    const link = await page.request.post(`${API}/api/v1/notifications/telegram-links`, { headers: { authorization } });
    expect(link.status()).toBe(201);
    const code = new URL(((await link.json()) as { url: string }).url).searchParams.get('start');
    const written = await page.request.post(`${TELEGRAM}/control/start`, { data: { code, chatId: Number(CHAT), username: HANDLE } });
    expect(written.status()).toBe(200);
    const settings = () => page.request.get(`${API}/api/v1/notifications/settings`, { headers: { authorization } });
    await expect.poll(async () => ((await (await settings()).json()) as { telegram: { linked: boolean } }).telegram.linked, { timeout: 60_000 }).toBe(true);
    const read = await settings();
    const chosen = await page.request.put(`${API}/api/v1/notifications/settings`, { headers: { authorization, 'if-match': read.headers().etag }, data: { channel: 'TELEGRAM' } });
    expect(chosen.status()).toBe(200);
    await page.reload();
    await expect(page.getByText('Ahora te escribimos por Telegram.')).toBeVisible();
    await shot(page, 't1-telegram-vinculado');
  });

  await test.step('books, and the confirmation arrives in that chat', async () => {
    await page.goto('/donor/points');
    thirdCode = await book(page, slotAfter(10 * 60_000));
    await expect.poll(async () => (await sent()).filter(({ chat_id, text }) => chat_id === CHAT && text.includes(POINT)).length, { timeout: 60_000 }).toBe(1);
    // The dialog of the booking covers the header: the next page has none.
    await page.goto('/donor');
    await signOut(page);
  });
});

test('with the cold chain: the sensors of a fridge report an excursion beyond the allowed time, its unit is quarantined, the chain shows it and nobody is messaged', async ({ page }) => {
  test.skip(!COLD_CHAIN, 'the stack runs without ms-cold-chain');
  test.setTimeout(20 * 60_000);
  const LABEL = `Refrigerador con sensor ${run}`;
  const told = () => `${count('notifications_db', 'select count(*) from notification')} messages, ${count('notifications_db', 'select count(*) from delivery')} deliveries`;
  let fridge = { id: '', tempMin: 0, tempMax: 0 };
  let traced = '';

  await test.step('a donation becomes a unit, which logistics releases into a fridge that ms-cold-chain knows', async () => {
    if (!thirdCode) {
      await signIn(page, third, '/donor/points');
      thirdCode = await book(page, slotAfter(10 * 60_000));
      await page.goto('/donor');
      await signOut(page);
    }
    await recordDonation(page, thirdCode);
    await signOut(page);
    const authorization = await tokenOf(page, () => signIn(page, staff('yw.logistics01'), '/staff/inventory/units'));
    const created = await page.request.post(`${API}/api/v1/fridges`, {
      headers: { authorization, 'Idempotency-Key': randomUUID() },
      data: { label: LABEL, locationId: randomUUID(), component: 'WHOLE_BLOOD', demo: false },
    });
    expect(created.status()).toBe(201);
    fridge = (await created.json()) as typeof fridge;
    traced = await openQuarantinedUnit(page);
    const read = await page.request.get(`${API}/api/v1/units/${traced}`, { headers: { authorization } });
    const released = await page.request.post(`${API}/api/v1/units/${traced}/release`, { headers: { authorization, 'if-match': read.headers().etag }, data: { bloodType: 'B_NEG', fridgeId: fridge.id } });
    expect(released.status()).toBe(200);
    await page.reload();
    await expect(value(page, 'Estado')).toHaveText('Disponible');
  });

  // The thanks for the donation and the like have been sent by now: what is counted from here on is what the excursion causes.
  await page.waitForTimeout(15_000);
  const before = told();

  await test.step('the simulated sensor of that fridge reports above its range for a minute, by MQTT', async () => {
    const log = runOnce('coldchain-simulator', ['coldchain', 'coldchain-simulator'], {
      SIMULATOR_FRIDGE_IDS: fridge.id,
      SIMULATOR_SCENARIO: 'EXCURSION',
      SIMULATOR_SCENARIO_START_S: '5',
      SIMULATOR_SCENARIO_DURATION_S: '60',
      SIMULATOR_RATE: '1',
      SIMULATOR_RUN_SECONDS: '80',
      SIMULATOR_TEMP_MIN: String(fridge.tempMin),
      SIMULATOR_TEMP_MAX: String(fridge.tempMax),
    });
    expect(log.length).toBeGreaterThan(0);
  });

  await test.step('the unit is back in quarantine', async () => {
    await expect(async () => {
      await page.reload();
      await expect(value(page, 'Estado')).toHaveText('En cuarentena', { timeout: 3_000 });
    }).toPass({ timeout: 120_000 });
    await shot(page, 'c1-unidad-en-cuarentena');
  });

  await test.step('the chain of the unit shows the excursion, and that it blocked the unit', async () => {
    await page.goto(`/staff/traceability/units/${traced}`);
    const excursions = page.getByRole('region', { name: 'Excursiones de temperatura' });
    await expect(async () => {
      await page.getByRole('button', { name: 'Actualizar' }).click();
      await expect(excursions).toContainText(LABEL, { timeout: 2_000 });
      await expect(excursions).toContainText('Bloqueó o descartó la unidad.', { timeout: 2_000 });
    }).toPass({ timeout: 90_000, intervals: [2_000, 3_000] });
    await expect(page.getByRole('region', { name: 'Línea de tiempo' })).toContainText('excursión de temperatura');
    await shot(page, 'c2-excursion-en-la-cadena');
  });

  await test.step('ms-notifications tells nobody', async () => {
    await page.waitForTimeout(15_000);
    const after = told();
    const events = sql('traceability_db', `select event_type from event_ledger where event_type like 'coldchain.%' and payload::text like '%${fridge.id}%' order by position`).split('\n').filter(Boolean);
    note('cadena-de-frio', [
      `fridge ${fridge.id} «${LABEL}», range ${fridge.tempMin} to ${fridge.tempMax} °C; unit ${traced}`,
      `events of the cold chain in the ledger for that fridge: ${events.join(', ')}`,
      `ms-notifications before the excursion: ${before}`,
      `ms-notifications after the excursion: ${after}`,
    ]);
    expect(events).toContain('coldchain.excursion.detected');
    expect(after).toBe(before);
    await signOut(page);
  });
});

test('after it all: no address of a donor in logs, queues or the ledger, nothing in a dead-letter queue, and a booking can be followed', async ({ page }) => {
  test.setTimeout(180_000);
  const addresses = `e2e.real.${run}`;

  await test.step('privacy: the address of the donors', async () => {
    const services = runningServices();
    const inLogs = services.filter((service) => logsSince(service, began).toLowerCase().includes(addresses));
    const all = await queues(page.request);
    const inQueues: string[] = [];
    for (const { name, messages } of all) {
      if ((messages ?? 0) > 0 && (await waitingIn(page.request, name)).some((body) => body.toLowerCase().includes(addresses))) inQueues.push(name);
    }
    const inLedger = linesWith('traceability_db', addresses);
    // The phone, the Telegram user and the chat of the third donor, when a chat was linked.
    const more = TELEGRAM ? { phone: PHONE.slice(1), 'Telegram user': HANDLE, chat: CHAT } : {};
    const found: string[] = [];
    for (const [what, needle] of Object.entries(more)) {
      for (const service of services) if (logsSince(service, began).includes(needle)) found.push(`${what} in the logs of ${service}`);
      for (const { name, messages } of all) {
        if ((messages ?? 0) > 0 && (await waitingIn(page.request, name)).some((body) => body.includes(needle))) found.push(`${what} in the queue ${name}`);
      }
      if (linesWith('traceability_db', needle) > 0) found.push(`${what} in traceability_db`);
    }
    const dead = all.filter(({ name, messages }) => name.endsWith('.dlq') && (messages ?? 0) > 0).map(({ name, messages }) => `${name}: ${messages}`);
    note('privacidad', [
      `needle: the addresses of the two donors of the run (${addresses}…); they have no name in the app`,
      `services whose logs were read since ${began.toISOString()}: ${services.join(', ')}`,
      `services whose logs hold it: ${inLogs.join(', ') || 'none'}`,
      `queues with a message that holds it: ${inQueues.join(', ') || 'none'}`,
      `lines of traceability_db that hold it: ${inLedger}`,
      `also looked for: ${Object.entries(more).map(([what, needle]) => `${what} ${needle}`).join(', ') || 'nothing more (no chat was linked)'}`,
      `where they were found: ${found.join('; ') || 'nowhere'}`,
      `dead-letter queues with messages: ${dead.join(', ') || 'none'}`,
    ]);
    // Mailpit is the mail server of the test and Keycloak the directory of the accounts: both work with the address itself.
    expect(inLogs.filter((service) => !['mailpit', 'keycloak'].includes(service)), 'no service writes the address of a donor').toEqual([]);
    expect(inQueues).toEqual([]);
    expect(inLedger).toBe(0);
    // The stand-in of Telegram is the recipient of the chat, as Telegram is.
    expect(found.filter((place) => !/ of (keycloak|fake-telegram)$/.test(place)), 'no phone, Telegram user or chat of a donor is left behind').toEqual([]);
    expect(dead).toEqual([]);
  });

  await test.step('observability: the correlation id of the booking is in the ledger and leads to its trace in Grafana', async () => {
    const inLedger = sql('traceability_db', `select event_type from event_ledger where correlation_id = '${correlation}' order by position`).split('\n').filter(Boolean);
    expect(inLedger).toContain('appointments.appointment.booked');
    const context = sql('appointments_db', `select trace_context from outbox where trace_context::text like '%${correlation}%' limit 1`);
    const traceId = /"traceparent"\s*:\s*"00-([0-9a-f]{32})-/.exec(context)?.[1] ?? '';
    expect(traceId, 'the outbox of ms-appointments kept the trace of the request').toMatch(/^[0-9a-f]{32}$/);
    const inLogs = runningServices().filter((service) => {
      const log = logsSince(service, began);
      return log.includes(correlation) || log.includes(traceId);
    });
    const trace = await page.request.get(`${GRAFANA}/api/datasources/proxy/uid/tempo/api/traces/${traceId}`);
    const spans = trace.ok() ? await trace.text() : '';
    const traced = ['api-gateway', 'ms-appointments', 'ms-notifications', 'ms-traceability'].filter((service) => spans.includes(`"${service}"`));
    note('observabilidad', [
      `correlationId of the booking: ${correlation}`,
      `events of the ledger with it: ${inLedger.join(', ')}`,
      `traceId: ${traceId}`,
      `services whose logs hold one of them: ${inLogs.join(', ') || 'none'}`,
      `services in the trace of Tempo (HTTP ${trace.status()}): ${traced.join(', ') || 'none'}`,
    ]);
    expect(traced).toEqual(expect.arrayContaining(['api-gateway', 'ms-appointments']));
    // The services write nothing for a request that goes well, so the logs are only noted: a line of them carries both ids when
    // something is worth a warning.

    const panes = { a: { datasource: 'tempo', queries: [{ refId: 'A', datasource: { type: 'tempo', uid: 'tempo' }, queryType: 'traceql', query: traceId }], range: { from: 'now-3h', to: 'now' } } };
    await page.goto(`${GRAFANA}/explore?schemaVersion=1&orgId=1&panes=${encodeURIComponent(JSON.stringify(panes))}`);
    await expect(page.getByText(new RegExp(escaped(traceId.slice(0, 7)))).first()).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(/ms-appointments/).first()).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(3_000);
    await shot(page, 'o1-traza-en-grafana');
  });
});
