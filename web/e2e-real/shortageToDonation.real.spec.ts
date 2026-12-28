import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { sql } from './stack';
import { API, createPointOpenToday, dialog, h1, MAILPIT, refreshUntil, shot, signIn, signOut, signUpDonor, staff, tokenOf, value, WEB, type Account } from './support';

// «Blood is short: from the alert to the donation», against the real local stack (E2E_REAL_STORIES=1, --project=shortageToDonation).
// Each run makes its own point. The stock rule, the alert draft and the audience are of that point only (the draft born from a
// stock alert keeps the bank, and the audience is the donors who prefer it), so donors of other runs never count. The blood type
// is B+, which no other suite uses. At the end the rule of the run is removed and its open campaigns are ended.
//
// A donor cannot write a blood type in the profile form, and releasing a unit does not confirm it in ms-donors: recruitment
// confirms it on screen, from the line of the appointment at the reception (YAW-431). So each donor books a slot of today,
// recruitment confirms the type on that line, and the donor cancels the appointment: a cancelled one does not stop another
// booking the same day. Nothing of this goes through the API; GET /donors/me only gives the id the report and the checks
// of the databases use.

const run = `${Date.now()}`.slice(-6);
const POINT = `Punto escasez ${run}`;
const TYPE = 'B+';
const OTHER_TYPE = 'A+';
/** The stock of the point is one unit: with 0 it is not short, with 3 it is. */
const MINIMUM = 3;
const URGENT = {
  subject: 'Tu donación puede ayudar esta semana',
  body: 'Hola. En este momento necesitamos más donantes de sangre. Si puedes donar, reserva tu cita en el punto de donación que prefieras. Gracias por ser parte de Yawar.',
};
const COMMUNITY = { name: 'Invitación general', subject: 'Te invitamos a donar sangre' };
const NEARBY = { name: 'Citas disponibles en el punto', subject: 'Hay citas disponibles para donar' };
const INVITATIONS = [URGENT.subject, COMMUNITY.subject, NEARBY.subject];
const CONFIRMED = 'Tu cita para donar está confirmada';

interface Donor extends Account {
  page: Page;
  id: string;
}

let pointId = '';
const donors: Record<string, Donor> = {};
const report: string[] = [];

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 30_000 });

function note(line: string) {
  report.push(line);
  const folder = process.env.E2E_REAL_SHOTS;
  if (!folder) return;
  mkdirSync(folder, { recursive: true });
  writeFileSync(`${folder}/a00-shortage-to-donation.txt`, `${report.join('\n')}\n`);
}

const newPage = async (browser: Browser) => (await browser.newContext()).newPage();

/** The mails Mailpit holds for an address, with their subject and their texts. */
async function mails(page: Page, address: string): Promise<Array<{ subject: string; text: string; html: string }>> {
  const search = await page.request.get(`${MAILPIT}/api/v1/search`, { params: { query: `to:${address}`, limit: '100' } });
  const found = [];
  for (const { ID } of (await search.json()).messages as Array<{ ID: string }>) {
    const { Subject, Text, HTML } = (await (await page.request.get(`${MAILPIT}/api/v1/message/${ID}`)).json()) as { Subject: string; Text: string; HTML: string };
    found.push({ subject: Subject, text: Text ?? '', html: HTML ?? '' });
  }
  return found;
}

const mailsWith = async (page: Page, address: string, subject: string) => (await mails(page, address)).filter((mail) => mail.subject === subject);

/** ms-notifications learns the verified address of a donor from a token, once it knows the donor. */
async function knownToNotifications(page: Page) {
  const authorization = await tokenOf(page, () => page.goto('/donor/notifications'));
  const { sub } = JSON.parse(Buffer.from(authorization.split('.')[1], 'base64url').toString()) as { sub: string };
  await expect
    .poll(
      async () => {
        await page.request.get(`${API}/api/v1/notifications/unread-count`, { headers: { authorization } });
        return sql('notifications_db', `select count(*) from recipient r join contact c using (donor_id) where r.user_id = '${sub}' and c.email is not null`);
      },
      { message: 'ms-notifications keeps the verified address of the donor', timeout: 60_000, intervals: [2_000] },
    )
    .toBe('1');
}

async function setCommunications(page: Page, wanted: boolean) {
  await page.goto('/donor/consents');
  const box = page.getByRole('checkbox', { name: 'Quiero recibir mensajes de campañas' });
  await expect(box).toBeEnabled();
  await box.click();
  await expect(page.getByText(wanted ? 'Aceptaste recibir mensajes de campañas.' : 'Ya no recibirás mensajes de campañas.')).toBeVisible();
}

/** A new donor who prefers the point of the run, with the consent asked for, and known to ms-notifications. */
async function prepareDonor(browser: Browser, key: string, consent: boolean): Promise<Donor> {
  const page = await newPage(browser);
  const account = await signUpDonor(page, `${run}${key}`);
  await page.goto('/donor/profile/edit');
  const select = page.getByLabel('Punto de donación preferido');
  const option = select.locator('option', { hasText: POINT });
  await expect(option).toHaveCount(1);
  const chosen = (await option.getAttribute('value'))!;
  pointId ||= chosen;
  await select.selectOption(chosen);
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByText('Cambios guardados.')).toBeVisible();
  if (consent) await setCommunications(page, true);
  await knownToNotifications(page);
  const authorization = await tokenOf(page, () => page.goto('/donor/profile'));
  const me = await page.request.get(`${API}/api/v1/donors/me`, { headers: { authorization } });
  expect(me.status()).toBe(200);
  return { ...account, page, id: ((await me.json()) as { id: string }).id };
}

/** Recruitment confirms a blood type on screen, from the line of the appointment at the reception: choose, read it back, confirm. */
async function confirmBloodType(reception: Page, code: string, bloodType: string) {
  await reception.goto('/staff/intake');
  await reception.getByLabel('Punto de donación').selectOption({ label: POINT });
  await reception.getByRole('row').filter({ hasText: code }).getByRole('button', { name: /^Confirmar tipo de sangre/ }).click();
  const confirming = dialog(reception, 'Confirmar tipo de sangre');
  await confirming.getByRole('radio', { name: new RegExp(`^${bloodType.replace('+', '\\+')} `) }).check();
  await confirming.getByRole('button', { name: 'Continuar' }).click();
  await expect(confirming).toContainText(`Vas a confirmar ${bloodType}. Después el donante no podrá cambiarlo.`);
  await confirming.getByRole('button', { name: `Sí, confirmar ${bloodType}` }).click();
  await expect(confirming.getByRole('status')).toHaveText('Tipo de sangre confirmado. Desde ahora el donante no puede cambiarlo.', { timeout: 30_000 });
  await confirming.getByRole('button', { name: 'Cerrar', exact: true }).click();
  // The type is health data: it stays neither in the address nor in the storage of the browser.
  expect(new URL(reception.url()).href).not.toContain(encodeURIComponent(bloodType));
  expect(await reception.evaluate(() => JSON.stringify([{ ...sessionStorage }, history.state]))).not.toContain(`"${bloodType}"`);
}

/** The donor cancels the appointment they have, on their own screen. */
async function cancelAppointment(page: Page) {
  await page.goto('/donor/appointments');
  await page.getByRole('button', { name: /^Cancelar cita/ }).click();
  await dialog(page, '¿Cancelar tu cita?').getByRole('button', { name: 'Sí, cancelar cita' }).click();
  await expect(page.getByRole('button', { name: /^Cancelar cita/ })).toHaveCount(0, { timeout: 45_000 });
}

/** A donor without an appointment gets their type confirmed: books, recruitment confirms at the reception, cancels. */
async function confirmWithAnAppointment(reception: Page, donor: Donor, bloodType: string) {
  await donor.page.goto('/donor/points');
  const code = await book(donor.page);
  await confirmBloodType(reception, code, bloodType);
  await cancelAppointment(donor.page);
}

/** Books a free slot of today in the point of the run on the screen that is open, and returns the code of the appointment. */
async function book(page: Page): Promise<string> {
  const article = page.getByRole('article', { name: POINT });
  await expect(page.getByRole('article').first()).toBeVisible();
  for (const more = page.getByRole('button', { name: 'Cargar más' }); !(await article.isVisible()) && (await more.isVisible().catch(() => false)); ) await more.click();
  // Not the first slot: it can start while the screen is open, and a started slot is refused. The next one is half an
  // hour later.
  const slots = article.getByRole('button', { name: /^Reservar el/ });
  await expect(slots.first()).toBeVisible();
  await ((await slots.count()) > 1 ? slots.nth(1) : slots.first()).click();
  await dialog(page, 'Confirma tu reserva').getByRole('button', { name: 'Confirmar reserva' }).click();
  const booked = dialog(page, 'Tu cita está reservada');
  await expect(booked).toBeVisible({ timeout: 45_000 });
  return (await booked.locator('.appointment-code__value [aria-hidden="true"]').innerText()).trim();
}

async function recordDonation(reception: Page, code: string) {
  await reception.goto('/staff/intake');
  await reception.getByLabel('Punto de donación').selectOption({ label: POINT });
  const row = reception.getByRole('row').filter({ hasText: code });
  await row.getByRole('button', { name: /^Registrar donación/ }).click();
  await dialog(reception).getByRole('button', { name: 'Registrar donación' }).click();
  await expect(dialog(reception).getByText(/^Donación registrada: código/)).toBeVisible();
  await dialog(reception).getByRole('button', { name: 'Cerrar', exact: true }).click();
  await expect(row).toContainText('Donación registrada');
}

const eligible = (donor: Donor) => sql('donors_db', `select eligible from donor where id = '${donor.id}'`);

/** Adds the rule of the point of the run, or changes its minimum, on the screen of the thresholds. */
async function setMinimum(admin: Page, minimum: number) {
  await admin.goto('/staff/inventory/thresholds');
  await admin.getByRole('button', { name: 'Editar umbrales' }).click();
  await expect(admin.getByRole('button', { name: 'Guardar umbrales' })).toBeVisible();
  const rules = admin.getByRole('group', { name: /^Regla \d+$/ });
  let mine = -1;
  for (let index = 0; index < (await rules.count()); index += 1) {
    if ((await rules.nth(index).getByLabel('Banco').inputValue()) === pointId) mine = index;
  }
  if (mine < 0) {
    mine = await rules.count();
    await admin.getByRole('button', { name: 'Agregar regla' }).click();
    await rules.nth(mine).getByLabel('Banco').selectOption(pointId);
    await rules.nth(mine).getByLabel('Tipo de sangre').selectOption({ label: TYPE });
  }
  await rules.nth(mine).getByLabel('Mínimo').fill(`${minimum}`);
  await admin.getByRole('button', { name: 'Guardar umbrales' }).click();
  await dialog(admin, 'Guardar umbrales').getByRole('button', { name: 'Reemplazar umbrales' }).click();
  await expect(admin.getByText('Umbrales guardados.').first()).toBeVisible();
}

/** The list of the campaigns of the point of the run. */
async function campaignsOfThePoint(page: Page) {
  await page.goto(`/staff/campaigns`);
  await page.getByLabel('Punto', { exact: true }).selectOption({ label: POINT });
}

const campaignLinks = (page: Page) => page.getByRole('main').getByRole('link', { name: `${TYPE} · ${POINT}` });
const results = (page: Page) => page.getByRole('region', { name: 'Resultados' });
const figure = (page: Page, label: string) => results(page).getByRole('row').filter({ has: page.getByRole('rowheader', { name: label, exact: true }) }).getByRole('cell');

async function expectCounted(page: Page, total: number) {
  // Not refreshUntil: on the detail «Actualizar el conteo» matches its «Actualizar» too.
  await expect(async () => {
    await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
    await expect(value(page, 'Personas a invitar')).toHaveText(`Hasta ${total} personas`, { timeout: 1_000 });
  }).toPass({ timeout: 60_000, intervals: [2_000, 3_000] });
}

async function expectResults(page: Page, totals: Record<string, number>) {
  await expect(async () => {
    await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
    for (const [label, total] of Object.entries(totals)) await expect(figure(page, label)).toHaveText(`${total}`, { timeout: 1_000 });
  }).toPass({ timeout: 120_000, intervals: [3_000, 5_000] });
}

/** Recruitment writes a campaign for the type and the point of the run, and leaves it open on screen. */
async function createCampaign(page: Page, template: { name: string }) {
  await page.goto('/staff/campaigns/new');
  await page.getByLabel('Tipo de sangre').selectOption({ label: TYPE });
  await page.getByLabel('Punto de donación').selectOption({ label: POINT });
  await page.getByLabel('Plantilla del mensaje').selectOption({ label: template.name });
  await page.getByRole('button', { name: 'Crear campaña' }).click();
  await expect(h1(page, 'Detalle de la campaña')).toBeVisible();
}

async function launch(page: Page) {
  await page.getByRole('button', { name: 'Lanzar campaña' }).click();
  await dialog(page).getByRole('button', { name: 'Lanzar campaña' }).click();
  await expect(page.getByText('Campaña lanzada. Las invitaciones salen en segundo plano.').first()).toBeVisible();
}

async function closeCampaign(page: Page) {
  await page.getByRole('button', { name: 'Cerrar campaña' }).click();
  await dialog(page).getByRole('button', { name: 'Cerrar campaña' }).click();
  await expect(page.getByText('Campaña cerrada.').first()).toBeVisible();
}

// Whatever happened, the rule of the run is removed and no campaign of its point stays open.
test.afterAll(async ({ browser }) => {
  test.setTimeout(180_000);
  if (!pointId) return;

  const recruiter = await newPage(browser);
  await signIn(recruiter, staff('yw.recruit02'), '/staff/campaigns');
  const campaigns = `${API}/api/v1/campaigns`;
  let authorization = await tokenOf(recruiter, () => recruiter.reload());
  const listed = await recruiter.request.get(campaigns, { headers: { authorization }, params: { pointId, size: '50' } });
  expect(listed.status()).toBe(200);
  for (const { id, status } of ((await listed.json()) as { items: Array<{ id: string; status: string }> }).items) {
    if (status === 'CLOSED' || status === 'CANCELLED') continue;
    const read = await recruiter.request.get(`${campaigns}/${id}`, { headers: { authorization } });
    const ended = await recruiter.request.post(`${campaigns}/${id}/${status === 'ACTIVE' ? 'close' : 'cancel'}`, { headers: { authorization, 'if-match': read.headers().etag } });
    expect(ended.status(), `ends the campaign left ${status}`).toBe(200);
  }

  const admin = await newPage(browser);
  await signIn(admin, staff('yw.admin01'), '/staff/inventory/thresholds');
  authorization = await tokenOf(admin, () => admin.reload());
  const thresholds = `${API}/api/v1/thresholds`;
  const read = await admin.request.get(thresholds, { headers: { authorization } });
  const stored = (await read.json()) as { defaultMinimum: number; rules: Array<{ bankId: string | null }> };
  const rules = stored.rules.filter((rule) => rule.bankId !== pointId);
  if (rules.length !== stored.rules.length) {
    const saved = await admin.request.put(thresholds, { headers: { authorization, 'if-match': read.headers().etag }, data: { defaultMinimum: stored.defaultMinimum, rules } });
    expect(saved.status(), 'removes the rule of the run').toBe(200);
  }
  expect(sql('inventory_db', `select count(*) from stock_threshold where bank_id = '${pointId}'`)).toBe('0');
  note(`cleanup: rule of the point removed (default minimum ${stored.defaultMinimum} untouched), no campaign of the point left open`);
});

test('blood is short: from the alert to the donation', async ({ browser }) => {
  test.setTimeout(25 * 60_000);
  const recruiter = await newPage(browser); // campaigns
  const reception = await newPage(browser);
  const logistics = await newPage(browser);
  const admin = await newPage(browser);
  let campaign = '';
  let invitation = '';

  await test.step('1) donors are prepared: two who meet everything, another type, no consent, donated recently, unsubscribed', async () => {
    await signIn(reception, staff('yw.recruit01'), '/staff/points');
    await createPointOpenToday(reception, POINT);
    for (const [key, consent] of [['a', true], ['b', true], ['other', true], ['silent', false], ['recent', true], ['out', true]] as const) {
      donors[key] = await prepareDonor(browser, key, consent);
    }
    note(`point ${POINT} (${pointId}); blood type ${TYPE}`);
    for (const [key, donor] of Object.entries(donors)) note(`donor ${key}: ${donor.username} (${donor.id})`);

    await signIn(recruiter, staff('yw.recruit02'), '/staff/campaigns');
    for (const [key, donor] of Object.entries(donors)) if (key !== 'recent') await confirmWithAnAppointment(reception, donor, key === 'other' ? OTHER_TYPE : TYPE);
    await shot(reception, 'a00-blood-types-confirmed-at-the-reception');
    await donors.a.page.goto('/donor/profile');
    await expect(donors.a.page.getByText(`${TYPE} (confirmado por el personal)`)).toBeVisible();

    // The one who unsubscribed did it in their own settings.
    const out = donors.out.page;
    await out.goto('/donor/notifications/settings');
    const invitations = out.getByRole('switch', { name: 'Recibir invitaciones a donar' });
    await expect(invitations).toBeChecked();
    await invitations.click();
    await expect(out.getByText('Ya no recibirás invitaciones a donar. Los avisos de tus citas siguen llegando.').first()).toBeVisible();
    await expect(invitations).not.toBeChecked();

    // The stock rule of the point starts at 0, so the unit that is released now does not raise the alert by itself.
    await signIn(admin, staff('yw.admin01'), '/staff/inventory/thresholds');
    await setMinimum(admin, 0);

    // The donor who donated recently: their unit is the whole stock of this type at the point.
    await donors.recent.page.goto('/donor/points');
    const code = await book(donors.recent.page);
    await confirmBloodType(reception, code, TYPE);
    await recordDonation(reception, code);
    await signIn(logistics, staff('yw.logistics01'), '/staff/inventory/units');
    await logistics.getByLabel('Banco').selectOption({ label: POINT });
    await logistics.getByRole('button', { name: 'Filtrar' }).click();
    const unit = logistics.getByRole('row').filter({ hasText: 'En cuarentena' }).getByRole('link', { name: /^Unidad / });
    await refreshUntil(logistics, () => expect(unit).toHaveCount(1, { timeout: 1_000 }));
    await unit.click();
    await logistics.getByRole('button', { name: 'Liberar unidad' }).click();
    await dialog(logistics).getByLabel('Tipo de sangre').selectOption({ label: TYPE });
    await dialog(logistics).getByRole('button', { name: 'Liberar unidad' }).click();
    await expect(value(logistics, 'Estado')).toHaveText('Disponible');

    await expect.poll(() => eligible(donors.recent), { timeout: 60_000 }).toBe('f');
    for (const key of ['a', 'b', 'other', 'silent', 'out']) expect(eligible(donors[key]), `donor ${key} may donate`).toBe('t');
    await shot(logistics, 'a01-donors-ready-and-one-unit-in-stock');
  });

  await test.step('2) the administrator raises the minimum above the stock: one draft, born from a critical stock', async () => {
    await campaignsOfThePoint(recruiter);
    await expect(recruiter.getByText('Ninguna campaña coincide con los filtros elegidos.')).toBeVisible();
    await setMinimum(admin, MINIMUM);
    await shot(admin, 'a02-threshold-raised');

    await refreshUntil(recruiter, () => expect(campaignLinks(recruiter)).toHaveCount(1, { timeout: 1_000 }));
    await recruiter.waitForTimeout(10_000);
    await recruiter.getByRole('button', { name: 'Actualizar', exact: true }).click();
    await expect(campaignLinks(recruiter)).toHaveCount(1);
    await campaignLinks(recruiter).click();
    await expect(value(recruiter, 'Origen')).toHaveText(`Stock crítico en ${POINT}`);
    campaign = new URL(recruiter.url()).pathname;
    note(`campaign 1 (from the alert): ${campaign}`);
    await shot(recruiter, 'a02-draft-from-the-alert');
  });

  await test.step('3) recruitment sees how many people and the exact message', async () => {
    // a, b and out: out unsubscribed in ms-notifications, which the count of ms-donors does not know. Only donors who prefer the
    // point of this run count, so there are no leftovers of earlier runs.
    await expectCounted(recruiter, 3);
    const message = recruiter.getByRole('group', { name: 'Mensaje que recibirán' });
    await expect(message.getByText(URGENT.subject, { exact: true })).toBeVisible();
    await expect(message.getByText(URGENT.body, { exact: true })).toBeVisible();
    await shot(recruiter, 'a03-count-and-message');
  });

  await test.step('4) launches with a double click: launched once', async () => {
    const launches: number[] = [];
    recruiter.on('response', (response) => {
      if (response.request().method() === 'POST' && response.url().endsWith('/launch')) launches.push(response.status());
    });
    await recruiter.getByRole('button', { name: 'Lanzar campaña' }).click();
    await dialog(recruiter).getByRole('button', { name: 'Lanzar campaña' }).dblclick();
    await expect(recruiter.getByText('Campaña lanzada. Las invitaciones salen en segundo plano.').first()).toBeVisible();
    await expect(recruiter.getByRole('button', { name: 'Lanzar campaña' })).toHaveCount(0);
    await recruiter.waitForTimeout(3_000);
    expect(launches, 'one POST /launch, taken').toEqual([202]);
    await shot(recruiter, 'a04-launched-once');
  });

  await test.step('5) only the two who meet everything and did not unsubscribe get the invitation, with nothing clinical', async () => {
    await expectResults(recruiter, { 'Invitaciones enviadas': 2, 'Invitaciones no enviadas': 1, 'Invitaciones por enviar': 0 });
    for (const key of ['a', 'b']) {
      await expect.poll(async () => (await mailsWith(recruiter, donors[key].username, URGENT.subject)).length, { message: `donor ${key} is invited`, timeout: 60_000 }).toBe(1);
    }
    for (const key of ['other', 'silent', 'recent', 'out']) {
      expect((await mails(recruiter, donors[key].username)).filter(({ subject }) => INVITATIONS.includes(subject)), `donor ${key} is not invited`).toHaveLength(0);
    }
    for (const key of ['a', 'b']) {
      const [mail] = await mailsWith(recruiter, donors[key].username, URGENT.subject);
      // The links carry random codes: they are left out of the words that are looked for.
      const words = `${mail.subject}\n${mail.text}\n${mail.html.replace(/<[^>]+>/g, ' ')}`.replace(/https?:\/\/[^\s"<]+/g, ' ');
      expect(words).toContain(URGENT.body);
      expect(words, 'no blood type').not.toMatch(/(^|[^A-Za-z])(AB|A|B|O)[+−-](?![A-Za-z])|tipo de sangre|grupo sangu[ií]neo|positivo|negativo|\bRh\b/i);
      expect(words, 'nothing clinical').not.toMatch(/diagn[oó]stico|resultado|enfermedad|examen|hemoglobina|paciente|reactiv|escasez|stock|cr[ií]tic/i);
      if (key === 'a') invitation = mail.text;
    }
    await donors.a.page.goto(MAILPIT);
    await donors.a.page.getByText(URGENT.subject).first().click();
    await donors.a.page.waitForTimeout(1_000);
    await shot(donors.a.page, 'a05-invitation-in-mailpit');
    await shot(recruiter, 'a05-two-sent-one-not-sent');
  });

  await test.step('6) one books from the link of the mail and donates: invited, appointment and donation', async () => {
    const link = new URL(/https?:\/\/[^\s"<>)]+\/donor\/points/.exec(invitation)![0]);
    expect(link.origin).toBe(WEB);
    const page = donors.a.page;
    await page.goto(link.href);
    // The session of the app is the donor's: the link may ask to sign in again.
    const signInAgain = page.getByRole('main').getByRole('button', { name: 'Iniciar sesión' });
    await expect(signInAgain.or(page.getByRole('article').first())).toBeVisible();
    if (await signInAgain.isVisible()) await signIn(page, donors.a, link.pathname);
    const code = await book(page);
    await shot(page, 'a06-booked-from-the-mail');
    await recordDonation(reception, code);
    await shot(reception, 'a06-donation-recorded');
    await expectResults(recruiter, { 'Invitaciones enviadas': 2, 'Citas reservadas': 1, Donaciones: 1 });
    await expect(results(recruiter)).toContainText('De 2 personas invitadas, 1 reservó una cita y 1 donó.');
    await shot(recruiter, 'a06-results-invited-appointment-donation');
    await closeCampaign(recruiter);
  });

  await test.step('7) the unsubscribe link does nothing until the button; then no campaign reaches them, the appointment mail does', async () => {
    const [mail] = await mailsWith(recruiter, donors.b.username, URGENT.subject);
    const link = /https?:\/\/[^\s"<>)]+\/unsubscribe#[A-Za-z0-9_-]+/.exec(mail.text)![0];
    const visitor = await newPage(browser);
    const posts: number[] = [];
    visitor.on('request', (request) => {
      if (request.method() === 'POST' && request.url().includes('/unsubscribe')) posts.push(1);
    });
    await visitor.goto(link);
    await expect(h1(visitor, 'Invitaciones a donar')).toBeVisible();
    await expect(visitor.getByRole('button', { name: 'No recibir más invitaciones' })).toBeVisible();
    await visitor.waitForTimeout(3_000);
    expect(posts, 'opening the link sends nothing').toHaveLength(0);
    const b = donors.b.page;
    await b.goto('/donor/notifications/settings');
    await expect(b.getByRole('switch', { name: 'Recibir invitaciones a donar' })).toBeChecked();
    await shot(visitor, 'a07-link-opened-nothing-changed');

    await visitor.getByRole('button', { name: 'No recibir más invitaciones' }).click();
    await expect(visitor.getByText('Listo. No te enviaremos más invitaciones a donar.')).toBeVisible();
    expect(posts).toHaveLength(1);
    await shot(visitor, 'a07-unsubscribed');
    await b.reload();
    await expect(b.getByRole('switch', { name: 'Recibir invitaciones a donar' })).not.toBeChecked();

    // b was invited less than 30 days ago, which alone would keep the next campaign away. Withdrawing the consent erases that
    // mark in ms-campaigns; given again, only the switch is left to stop the invitation.
    await setCommunications(b, false);
    await b.waitForTimeout(5_000);
    await setCommunications(b, true);
    await b.waitForTimeout(5_000);
    await b.goto('/donor/notifications/settings');
    await expect(b.getByRole('switch', { name: 'Recibir invitaciones a donar' })).not.toBeChecked();

    // A new donor who meets everything shows that the later campaign does send.
    donors.fresh = await prepareDonor(browser, 'fresh', true);
    note(`donor fresh: ${donors.fresh.username} (${donors.fresh.id})`);
    await confirmWithAnAppointment(reception, donors.fresh, TYPE);
    await expect.poll(() => eligible(donors.a), { timeout: 60_000 }).toBe('f');

    await createCampaign(recruiter, COMMUNITY);
    await expectCounted(recruiter, 3); // b, out and fresh
    await launch(recruiter);
    await expectResults(recruiter, { 'Personas a invitar': 3, 'Invitaciones enviadas': 1, 'Invitaciones no enviadas': 2, 'Invitaciones por enviar': 0 });
    await expect.poll(async () => (await mailsWith(recruiter, donors.fresh.username, COMMUNITY.subject)).length, { timeout: 60_000 }).toBe(1);
    expect(await mailsWith(recruiter, donors.b.username, COMMUNITY.subject), 'the later campaign does not reach who unsubscribed').toHaveLength(0);
    expect(await mailsWith(recruiter, donors.out.username, COMMUNITY.subject)).toHaveLength(0);
    await shot(recruiter, 'a07-later-campaign-skips-the-unsubscribed');
    await closeCampaign(recruiter);

    const before = (await mailsWith(recruiter, donors.b.username, CONFIRMED)).length;
    await b.goto('/donor/points');
    await book(b);
    await expect.poll(async () => (await mailsWith(recruiter, donors.b.username, CONFIRMED)).length, { message: 'the confirmation of the appointment does arrive', timeout: 60_000 }).toBe(before + 1);
    await b.goto('/donor/notifications');
    await expect(b.getByRole('heading', { name: CONFIRMED, exact: true }).first()).toBeVisible();
    await shot(b, 'a07-appointment-confirmation-still-arrives');
  });

  await test.step('8) another campaign does not invite again who got one in the last 30 days', async () => {
    // fresh was invited a moment ago, may donate and did not unsubscribe: only the 30 days keep them out. a donated, so is not
    // eligible; b and out are unsubscribed and are the only two it takes.
    await createCampaign(recruiter, NEARBY);
    await expectCounted(recruiter, 3); // b, out and fresh: the count does not look at earlier invitations
    await launch(recruiter);
    await expectResults(recruiter, { 'Personas a invitar': 2, 'Invitaciones enviadas': 0, 'Invitaciones no enviadas': 2, 'Invitaciones por enviar': 0 });
    for (const donor of Object.values(donors)) expect(await mailsWith(recruiter, donor.username, NEARBY.subject), donor.username).toHaveLength(0);
    await shot(recruiter, 'a08-nobody-invited-twice');
    await closeCampaign(recruiter);
  });

  await test.step('9) the auditor sees the campaign and cannot launch it; a donor and a hospital cannot open the screen', async () => {
    // A campaign that is ready to launch, so that the missing button means something.
    await createCampaign(recruiter, COMMUNITY);
    await expectCounted(recruiter, 3);
    await expect(recruiter.getByRole('button', { name: 'Lanzar campaña' })).toBeVisible();
    const path = new URL(recruiter.url()).pathname;

    const auditor = await newPage(browser);
    await signIn(auditor, staff('yw.auditor01'), path);
    // Who reads the ledger never gets a total of 1 to 4: the service hides it, not only the screen.
    await expect(value(auditor, 'Personas a invitar')).toHaveText('Hasta menos de 5 personas');
    await expect(auditor.getByText('Tu rol solo permite consultar las campañas.')).toBeVisible();
    await expect(auditor.getByRole('button', { name: 'Lanzar campaña' })).toHaveCount(0);
    await shot(auditor, 'a09-auditor-reads-only');
    const authorization = await tokenOf(auditor, () => auditor.reload());
    const id = path.split('/').pop()!;
    const read = await auditor.request.get(`${API}/api/v1/campaigns/${id}`, { headers: { authorization } });
    const audience = (await read.json()).audience;
    expect(audience.masked, 'the service hides the small total from the auditor').toBe(true);
    expect(audience.total ?? null).toBeNull();
    const forced = await auditor.request.post(`${API}/api/v1/campaigns/${id}/launch`, { headers: { authorization, 'if-match': read.headers().etag } });
    expect(forced.status(), 'the service refuses the auditor too').toBe(403);

    const hospital = await newPage(browser);
    await signIn(hospital, staff('yw.hospital01'), path);
    await expect(h1(hospital, 'Acceso no autorizado')).toBeVisible();
    await shot(hospital, 'a09-hospital-refused');
    await donors.b.page.goto(path);
    await expect(h1(donors.b.page, 'Acceso no autorizado')).toBeVisible();
    await shot(donors.b.page, 'a09-donor-refused');

    await recruiter.getByRole('button', { name: 'Cancelar campaña' }).click();
    await dialog(recruiter).getByRole('button', { name: 'Cancelar campaña' }).click();
    await expect(recruiter.getByText('Campaña cancelada.').first()).toBeVisible();
    await signOut(recruiter);
  });
});
