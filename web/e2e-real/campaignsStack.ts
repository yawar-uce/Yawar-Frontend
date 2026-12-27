import { execFileSync } from 'node:child_process';
import { expect, type Browser, type Page } from '@playwright/test';
import { runningServices, sql, start, stop } from './stack';
import { API, MAILPIT, dialog, h1, signUpDonor, tokenOf, value, type Account } from './support';

// What brokenCampaigns.real.spec.ts does with the screens of the campaigns and reads behind them. The screen helpers are those
// of shortageToDonation.real.spec.ts with the point and the blood type as arguments. MongoDB is read inside its container with
// the account that container already holds, so no secret passes through here.

const PROJECT = process.env.E2E_REAL_COMPOSE_PROJECT;
const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });

function containerOf(service: string): string {
  const [id] = docker(
    'ps',
    '-aq',
    ...(PROJECT ? ['--filter', `label=com.docker.compose.project=${PROJECT}`] : []),
    '--filter',
    `label=com.docker.compose.service=${service}`,
  )
    .split('\n')
    .filter(Boolean);
  if (!id) throw new Error(`the stack has no container of ${service}`);
  return id;
}

/** `healthy` for a container with a health check that passes, its status otherwise. */
const healthOf = (service: string) => docker('inspect', '-f', '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}', containerOf(service)).trim();

const stopped = new Set<string>();

/** Stops a service and remembers it, so that whatever happens it is started again. */
export function takeDown(service: string): void {
  stopped.add(service);
  stop(service);
}

export async function bringUp(service: string): Promise<void> {
  await start(service);
  stopped.delete(service);
}

export async function bringUpAll(): Promise<void> {
  for (const service of [...stopped]) await bringUp(service);
}

/** Waits until every service that ran at the beginning is healthy. */
export async function allHealthy(services: readonly string[] = runningServices()): Promise<void> {
  await expect
    .poll(() => services.filter((service) => !/^(healthy|running)$/.test(healthOf(service))), { message: 'every service of the stack is healthy', timeout: 300_000, intervals: [3_000] })
    .toEqual([]);
}

/** The value of one JavaScript expression on the database of ms-campaigns. Read only. */
export function mongo<Result>(expression: string): Result {
  const out = docker(
    'exec',
    containerOf('mongodb'),
    'sh',
    '-c',
    'mongosh --quiet -u "$CAMPAIGNS_DB_USER" -p "$CAMPAIGNS_DB_PASSWORD" --authenticationDatabase "$CAMPAIGNS_DB_NAME" "$CAMPAIGNS_DB_NAME" --eval "$1"',
    'sh',
    `JSON.stringify(${expression})`,
  );
  return JSON.parse(out.trim()) as Result;
}

export interface OutboxRow {
  _id: string;
  eventType: string;
  aggregateId: string;
  pending?: boolean;
  publishedAt?: string;
}

/** What ms-campaigns wrote to its outbox since a moment. */
export const campaignsOutbox = (since: Date): OutboxRow[] =>
  mongo<OutboxRow[]>(
    `db.outbox.find({ createdAt: { $gte: new Date('${since.toISOString()}') } }, { eventType: 1, aggregateId: 1, pending: 1, publishedAt: 1 }).sort({ createdAt: 1 }).toArray()`,
  );

export interface StoredCampaign {
  _id: string;
  status: string;
  origin: string;
  audience: { status: string; total?: number | null };
}

export const storedCampaigns = (pointId: string, bloodType: string): StoredCampaign[] =>
  mongo<StoredCampaign[]>(`db.campaigns.find({ pointId: '${pointId}', bloodType: '${bloodType}' }, { status: 1, origin: 1, audience: 1 }).toArray()`);

/** How many times the inbox of ms-campaigns holds an event. */
export const campaignsInbox = (eventId: string): number => mongo<number>(`db.inbox.countDocuments({ eventId: '${eventId}' })`);

export interface Donor extends Account {
  page: Page;
  id: string;
}

export const newPage = async (browser: Browser) => (await browser.newContext()).newPage();

export async function mails(page: Page, address: string): Promise<string[]> {
  const search = await page.request.get(`${MAILPIT}/api/v1/search`, { params: { query: `to:${address}`, limit: '100' } });
  return ((await search.json()).messages as Array<{ Subject: string }>).map(({ Subject }) => Subject);
}

export const mailsWith = async (page: Page, address: string, subject: string) => (await mails(page, address)).filter((each) => each === subject).length;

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

/** A new donor who prefers a point, with the consent asked for, and known to ms-notifications. */
export async function prepareDonor(browser: Browser, run: string, point: string, consent: boolean): Promise<Donor & { pointId: string }> {
  const page = await newPage(browser);
  const account = await signUpDonor(page, run);
  await page.goto('/donor/profile/edit');
  const select = page.getByLabel('Punto de donación preferido');
  const option = select.locator('option', { hasText: point });
  await expect(option).toHaveCount(1);
  const pointId = (await option.getAttribute('value'))!;
  await select.selectOption(pointId);
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByText('Cambios guardados.')).toBeVisible();
  if (consent) {
    await page.goto('/donor/consents');
    const box = page.getByRole('checkbox', { name: 'Quiero recibir mensajes de campañas' });
    await expect(box).toBeEnabled();
    await box.click();
    await expect(page.getByText('Aceptaste recibir mensajes de campañas.')).toBeVisible();
  }
  await knownToNotifications(page);
  const authorization = await tokenOf(page, () => page.goto('/donor/profile'));
  const me = await page.request.get(`${API}/api/v1/donors/me`, { headers: { authorization } });
  expect(me.status()).toBe(200);
  return { ...account, page, id: ((await me.json()) as { id: string }).id, pointId };
}

/**
 * Staff confirm the blood type of a donor with PUT /donors/{id}/blood-type. The screen that does it (YAW-431) is used in
 * shortageToDonation.real.spec.ts; here the request keeps the preparation of the run short.
 */
export async function confirmBloodType(recruiter: Page, donor: Donor, bloodType: string) {
  const authorization = await tokenOf(recruiter, () => recruiter.goto('/staff/campaigns'));
  const answer = await recruiter.request.put(`${API}/api/v1/donors/${donor.id}/blood-type`, { headers: { authorization }, data: { bloodType } });
  expect(answer.status(), 'recruitment confirms the blood type').toBe(204);
}

/** Books the first free slot of a point on the screen that is open, and returns the code of the appointment. */
export async function book(page: Page, point: string): Promise<string> {
  const article = page.getByRole('article', { name: point });
  await expect(page.getByRole('article').first()).toBeVisible();
  for (const more = page.getByRole('button', { name: 'Cargar más' }); !(await article.isVisible()) && (await more.isVisible().catch(() => false)); ) await more.click();
  await article.getByRole('button', { name: /^Reservar el/ }).first().click();
  await dialog(page, 'Confirma tu reserva').getByRole('button', { name: 'Confirmar reserva' }).click();
  const booked = dialog(page, 'Tu cita está reservada');
  await expect(booked).toBeVisible({ timeout: 45_000 });
  return (await booked.locator('.appointment-code__value [aria-hidden="true"]').innerText()).trim();
}

export async function recordDonation(reception: Page, point: string, code: string) {
  await reception.goto('/staff/intake');
  await reception.getByLabel('Punto de donación').selectOption({ label: point });
  const row = reception.getByRole('row').filter({ hasText: code });
  await row.getByRole('button', { name: /^Registrar donación/ }).click();
  await dialog(reception).getByRole('button', { name: 'Registrar donación' }).click();
  await expect(dialog(reception).getByText(/^Donación registrada: código/)).toBeVisible();
  await dialog(reception).getByRole('button', { name: 'Cerrar', exact: true }).click();
  await expect(row).toContainText('Donación registrada');
}

/** Adds the rule of a point and a blood type, or changes its minimum, on the screen of the thresholds. */
export async function setMinimum(admin: Page, pointId: string, type: string, minimum: number) {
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
    await rules.nth(mine).getByLabel('Tipo de sangre').selectOption({ label: type });
  }
  await rules.nth(mine).getByLabel('Mínimo').fill(`${minimum}`);
  await admin.getByRole('button', { name: 'Guardar umbrales' }).click();
  await dialog(admin, 'Guardar umbrales').getByRole('button', { name: 'Reemplazar umbrales' }).click();
  await expect(admin.getByText('Umbrales guardados.').first()).toBeVisible();
}

/** The list of the campaigns of a point. */
export async function campaignsOfPoint(page: Page, point: string) {
  await page.goto('/staff/campaigns');
  await page.getByLabel('Punto', { exact: true }).selectOption({ label: point });
}

export const figure = (page: Page, label: string) =>
  page.getByRole('region', { name: 'Resultados' }).getByRole('row').filter({ has: page.getByRole('rowheader', { name: label, exact: true }) }).getByRole('cell');

export async function expectCounted(page: Page, total: number) {
  await expect(async () => {
    await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
    await expect(value(page, 'Personas a invitar')).toHaveText(total === 1 ? 'Hasta 1 persona' : `Hasta ${total} personas`, { timeout: 1_000 });
  }).toPass({ timeout: 120_000, intervals: [3_000, 5_000] });
}

export async function expectResults(page: Page, totals: Record<string, number>) {
  await expect(async () => {
    await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
    for (const [label, total] of Object.entries(totals)) await expect(figure(page, label)).toHaveText(`${total}`, { timeout: 1_000 });
  }).toPass({ timeout: 180_000, intervals: [3_000, 5_000] });
}

/** Recruitment writes a campaign for a type and a point, and leaves it open on screen. Returns its path. */
export async function createCampaign(page: Page, type: string, point: string, template: string): Promise<string> {
  await page.goto('/staff/campaigns/new');
  await page.getByLabel('Tipo de sangre').selectOption({ label: type });
  await page.getByLabel('Punto de donación').selectOption({ label: point });
  await page.getByLabel('Plantilla del mensaje').selectOption({ label: template });
  await page.getByRole('button', { name: 'Crear campaña' }).click();
  await expect(h1(page, 'Detalle de la campaña')).toBeVisible();
  return new URL(page.url()).pathname;
}

export async function launch(page: Page) {
  await page.getByRole('button', { name: 'Lanzar campaña' }).click();
  await dialog(page).getByRole('button', { name: 'Lanzar campaña' }).click();
  await expect(page.getByText('Campaña lanzada. Las invitaciones salen en segundo plano.').first()).toBeVisible();
}

export async function closeCampaign(page: Page) {
  await page.getByRole('button', { name: 'Cerrar campaña' }).click();
  await dialog(page).getByRole('button', { name: 'Cerrar campaña' }).click();
  await expect(page.getByText('Campaña cerrada.').first()).toBeVisible();
}
