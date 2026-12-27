import { execFileSync } from 'node:child_process';
import { expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { clickhouse } from './analyticsStack';
import { GRAFANA, logsSince, runningServices, sql } from './stack';
import { API, dialog, MAILPIT, signUpDonor, tokenOf, value, type Account } from './support';

// What campaignPrivacy.real.spec.ts does: it prepares donors on the screens (as shortageToDonation.real.spec.ts does) and then
// reads, as somebody with access to everything would, the ledger of ms-traceability, campaigns_db, analytics_db, the logs of the
// containers and the traces. Read only. Nothing it returns is printed: the spec keeps counts.

export interface Donor extends Account {
  page: Page;
  /** Id of ms-donors. */
  id: string;
  /** Subject of Keycloak. */
  sub: string;
  /** Names the token carries, if the account has any. */
  names: string[];
}

export const newPage = async (browser: Browser) => (await browser.newContext()).newPage();

export async function mails(page: Page, address: string): Promise<Array<{ subject: string; text: string; html: string }>> {
  const search = await page.request.get(`${MAILPIT}/api/v1/search`, { params: { query: `to:${address}`, limit: '100' } });
  const found = [];
  for (const { ID } of (await search.json()).messages as Array<{ ID: string }>) {
    const { Subject, Text, HTML } = (await (await page.request.get(`${MAILPIT}/api/v1/message/${ID}`)).json()) as { Subject: string; Text: string; HTML: string };
    found.push({ subject: Subject, text: Text ?? '', html: HTML ?? '' });
  }
  return found;
}

export const mailsWith = async (page: Page, address: string, subject: string) => (await mails(page, address)).filter((mail) => mail.subject === subject);

/** ms-notifications learns the verified address of a donor from a token, once it knows the donor. */
async function knownToNotifications(page: Page): Promise<{ sub: string; names: string[] }> {
  const authorization = await tokenOf(page, () => page.goto('/donor/notifications'));
  const claims = JSON.parse(Buffer.from(authorization.split('.')[1], 'base64url').toString()) as Record<string, unknown> & { sub: string };
  await expect
    .poll(
      async () => {
        await page.request.get(`${API}/api/v1/notifications/unread-count`, { headers: { authorization } });
        return sql('notifications_db', `select count(*) from recipient r join contact c using (donor_id) where r.user_id = '${claims.sub}' and c.email is not null`);
      },
      { message: 'ms-notifications keeps the verified address of the donor', timeout: 60_000, intervals: [2_000] },
    )
    .toBe('1');
  const names = ['name', 'given_name', 'family_name']
    .map((claim) => claims[claim])
    .filter((name): name is string => typeof name === 'string' && name.trim().length > 2);
  return { sub: claims.sub, names };
}

export async function setCommunications(page: Page, wanted: boolean) {
  await page.goto('/donor/consents');
  const box = page.getByRole('checkbox', { name: 'Quiero recibir mensajes de campañas' });
  await expect(box).toBeEnabled();
  await box.click();
  await expect(page.getByText(wanted ? 'Aceptaste recibir mensajes de campañas.' : 'Ya no recibirás mensajes de campañas.')).toBeVisible();
}

/** A new donor who prefers the point of the run, with the consent asked for, and known to ms-notifications. */
export async function prepareDonor(browser: Browser, run: string, point: string, consent: boolean): Promise<{ donor: Donor; pointId: string }> {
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
  if (consent) await setCommunications(page, true);
  const known = await knownToNotifications(page);
  const authorization = await tokenOf(page, () => page.goto('/donor/profile'));
  const me = await page.request.get(`${API}/api/v1/donors/me`, { headers: { authorization } });
  expect(me.status()).toBe(200);
  return { donor: { ...account, page, ...known, id: ((await me.json()) as { id: string }).id }, pointId };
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

/** Books the first free slot of a point on the screen that is open. */
export async function bookOnScreen(page: Page, point: string) {
  const article = page.getByRole('article', { name: point });
  await expect(page.getByRole('article').first()).toBeVisible();
  for (const more = page.getByRole('button', { name: 'Cargar más' }); !(await article.isVisible()) && (await more.isVisible().catch(() => false)); ) await more.click();
  await article.getByRole('button', { name: /^Reservar el/ }).first().click();
  await dialog(page, 'Confirma tu reserva').getByRole('button', { name: 'Confirmar reserva' }).click();
  await expect(dialog(page, 'Tu cita está reservada')).toBeVisible({ timeout: 45_000 });
}

export async function createCampaign(page: Page, type: string, point: string, template: string) {
  await page.goto('/staff/campaigns/new');
  await page.getByLabel('Tipo de sangre').selectOption({ label: type });
  await page.getByLabel('Punto de donación').selectOption({ label: point });
  await page.getByLabel('Plantilla del mensaje').selectOption({ label: template });
  await page.getByRole('button', { name: 'Crear campaña' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Detalle de la campaña' })).toBeVisible();
  return new URL(page.url()).pathname.split('/').pop()!;
}

export async function expectCounted(page: Page, total: number) {
  await expect(async () => {
    await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
    await expect(value(page, 'Personas a invitar')).toHaveText(`Hasta ${total} personas`, { timeout: 1_000 });
  }).toPass({ timeout: 60_000, intervals: [2_000, 3_000] });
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

export async function expectResults(page: Page, totals: Record<string, number>) {
  const figure = (label: string) =>
    page.getByRole('region', { name: 'Resultados' }).getByRole('row').filter({ has: page.getByRole('rowheader', { name: label, exact: true }) }).getByRole('cell');
  await expect(async () => {
    await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
    for (const [label, total] of Object.entries(totals)) await expect(figure(label)).toHaveText(`${total}`, { timeout: 1_000 });
  }).toPass({ timeout: 120_000, intervals: [3_000, 5_000] });
}

// --- What the attacker reads -----------------------------------------------------------------------------------------------

export interface LedgerRow {
  event_id: string;
  event_type: string;
  aggregate_id: string;
  correlation_id: string;
  occurred_at: string;
  payload: string;
}

/** The whole ledger of ms-traceability. */
export function ledger(): LedgerRow[] {
  return sql('traceability_db', 'select row_to_json(t) from (select event_id, event_type, aggregate_id, correlation_id, occurred_at, payload from event_ledger order by position) t')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as LedgerRow);
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
export const uuidsIn = (text: string) => (text.match(UUID) ?? []).map((id) => id.toLowerCase());

/** The keys a row of the ledger can be followed by: its ids, its conversation and every id inside its payload. */
export const keysOf = (row: LedgerRow) => [row.event_id, row.aggregate_id, row.correlation_id, ...uuidsIn(row.payload)];

/** The rows reached from some keys by following shared keys, without going through the ignored ones (the point). */
export function reachedFrom(rows: LedgerRow[], start: readonly string[], ignored: ReadonlySet<string>): LedgerRow[] {
  const reached = new Set(start);
  const found = new Set<LedgerRow>();
  for (let grew = true; grew; ) {
    grew = false;
    for (const row of rows) {
      if (found.has(row)) continue;
      const keys = keysOf(row).filter((key) => !ignored.has(key));
      if (keys.some((key) => reached.has(key))) {
        found.add(row);
        keys.forEach((key) => reached.add(key));
        grew = true;
      }
    }
  }
  return [...found];
}

export interface Stored {
  store: string;
  text: string;
  data: Record<string, unknown>;
}

/** Every document of every collection of campaigns_db, with the account of the service, inside the container. */
export function campaignsDb(): Stored[] {
  const [container] = execFileSync(
    'docker',
    ['ps', '-q', '--filter', `label=com.docker.compose.project=${process.env.E2E_REAL_COMPOSE_PROJECT}`, '--filter', 'label=com.docker.compose.service=mongodb'],
    { encoding: 'utf8' },
  ).split('\n');
  const script =
    'db.getCollectionNames().forEach(c => db.getCollection(c).find().forEach(d => print(JSON.stringify({ c: c, d: EJSON.serialize(d, { relaxed: true }) }))))';
  const out = execFileSync(
    'docker',
    ['exec', container, 'sh', '-c', 'mongosh --quiet -u "$CAMPAIGNS_DB_USER" -p "$CAMPAIGNS_DB_PASSWORD" --authenticationDatabase "$CAMPAIGNS_DB_NAME" "$CAMPAIGNS_DB_NAME" --eval "$1"', 'sh', script],
    { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
  );
  return out
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => {
      const { c, d } = JSON.parse(line) as { c: string; d: Record<string, unknown> };
      return { store: c, text: JSON.stringify(d), data: d };
    });
}

/** Every row of every table of analytics_db. */
export function analyticsDb(): Stored[] {
  const tables = clickhouse<{ name: string }>('SELECT name FROM system.tables WHERE database = currentDatabase()');
  return tables.flatMap(({ name }) => clickhouse<Record<string, unknown>>(`SELECT * FROM \`${name}\``).map((data) => ({ store: name, text: JSON.stringify(data), data })));
}

export interface LogLine {
  service: string;
  text: string;
}

/** The holders of the addresses by design: the identity provider and the mail server of the tests. */
export const LOG_EXCLUDED = ['keycloak', 'keycloak-config', 'mailpit'];

export function logs(since: Date): LogLine[] {
  return runningServices()
    .filter((service) => !LOG_EXCLUDED.includes(service))
    .flatMap((service) =>
      logsSince(service, since)
        .split('\n')
        .filter(Boolean)
        .map((text) => ({ service, text })),
    );
}

export const traceIdsIn = (text: string) => [...text.matchAll(/"traceId":"([0-9a-f]{32})"|00-([0-9a-f]{32})-[0-9a-f]{16}-0[01]/g)].map((match) => match[1] ?? match[2]);

/**
 * The traces Tempo holds since a moment, health checks apart, plus the ones known by their id, each one as the text of all its
 * spans and attributes.
 */
export async function traces(request: APIRequestContext, since: Date, known: readonly string[]): Promise<Map<string, string>> {
  const tempo = `${GRAFANA}/api/datasources/proxy/uid/tempo/api`;
  const ids = new Set<string>(known);
  const search = async (start: number, end: number): Promise<void> => {
    const limit = 1000;
    const answer = await request.get(`${tempo}/search`, { params: { q: '{}', start: `${start}`, end: `${end}`, limit: `${limit}` }, timeout: 60_000 });
    expect(answer.status(), 'Tempo answers the search').toBe(200);
    const found = ((await answer.json()) as { traces?: Array<{ traceID: string; rootTraceName?: string }> }).traces ?? [];
    for (const { traceID, rootTraceName } of found) {
      if (!/health|actuator/i.test(rootTraceName ?? '')) ids.add(traceID.padStart(32, '0'));
    }
    if (found.length >= limit && end - start > 1) {
      const middle = Math.floor((start + end) / 2);
      await search(start, middle);
      await search(middle, end);
    }
  };
  const from = Math.floor(since.getTime() / 1000);
  const to = Math.ceil(Date.now() / 1000);
  for (let start = from; start < to; start += 10) await search(start, Math.min(start + 10, to));
  const found = new Map<string, string>();
  const pending = [...ids];
  await Promise.all(
    Array.from({ length: 12 }, async () => {
      for (let id = pending.pop(); id; id = pending.pop()) {
        const answer = await request.get(`${tempo}/traces/${id}`, { timeout: 60_000 });
        if (answer.ok()) found.set(id, await answer.text());
      }
    }),
  );
  return found;
}
