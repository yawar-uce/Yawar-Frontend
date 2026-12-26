import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { clickhouse } from './analyticsStack';
import {
  allHealthy,
  book,
  bringUp,
  bringUpAll,
  campaignsInbox,
  campaignsOfPoint,
  campaignsOutbox,
  closeCampaign,
  confirmBloodType,
  createCampaign,
  expectCounted,
  expectResults,
  figure,
  launch,
  mails,
  mailsWith,
  newPage,
  prepareDonor,
  recordDonation,
  setMinimum,
  storedCampaigns,
  takeDown,
  type Donor,
  type OutboxRow,
} from './campaignsStack';
import { logsSince, publish, queues, runningServices, sql, type DomainEvent } from './stack';
import { API, createPointOpenToday, dialog, h1, refreshUntil, shot, signIn, staff, tokenOf, value } from './support';

// «Campaigns and indicators with something broken», against the real local stack (E2E_REAL_STORIES=1, --project=brokenCampaigns):
// RabbitMQ, ms-campaigns, MongoDB, ClickHouse and ms-notifications are stopped one at a time, and one event is delivered three
// times. After each one everything comes back by itself. It stops containers, so it runs alone.
//
// Each run makes its own point and donors. The rule of the point is removed at the end and its open campaigns are ended. The
// event of the last step is made up (a critical stock of O- at the point of the run), and stays in the history and the ledger.

const run = `${Date.now()}`.slice(-6);
const POINT = `Punto roto ${run}`;
const URGENT = 'Tu donación puede ayudar esta semana';
const COMMUNITY = { name: 'Invitación general', subject: 'Te invitamos a donar sangre' };
const INVITATIONS = [URGENT, COMMUNITY.subject, 'Hay citas disponibles para donar'];
/** The services themselves, behind the gateway: what they answer tells whose answer the client of the gateway got. */
const CAMPAIGNS_SERVICE = 'http://localhost:8088';
const ANALYTICS_SERVICE = 'http://localhost:8089';
/** What no person should read when something is down. */
const INTERNALS = /Exception|\bat (ec|org|com|java)\.|MongoTimeout|org\.springframework|stack ?trace|ClickHouse|MongoDB/i;
const UUID = /^[0-9a-f-]{36}$/;

let pointId = '';
let services: string[] = [];
const report: string[] = [];

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 30_000 });

function note(line: string) {
  report.push(`${new Date().toISOString()} ${line}`);
  const folder = process.env.E2E_REAL_SHOTS;
  if (!folder) return;
  mkdirSync(folder, { recursive: true });
  writeFileSync(`${folder}/c00-notes.txt`, `${report.join('\n')}\n`);
}

const idOf = (path: string) => path.split('/').pop()!;

/** How many rows of the ledger hold an event, by its id. */
const inLedger = (eventId: string) => sql('traceability_db', `select count(*) from event_ledger where event_id = '${eventId}'`);
const inHistory = (eventId: string) => clickhouse<{ n: number }>(`SELECT toUInt32(count()) AS n FROM events FINAL WHERE event_id = '${eventId}'`)[0].n;
/** How often a consumer said it dropped a repeat of this event. */
const duplicates = (service: string, eventId: string, since: Date) => logsSince(service, since).split('\n').filter((line) => line.includes('Duplicate ') && line.includes(eventId)).length;

async function statusAndBody(page: Page, authorization: string, path: string, base = API) {
  const asked = Date.now();
  const answer = await page.request.get(`${base}${path}`, { headers: { authorization }, timeout: 30_000 });
  return { status: answer.status(), type: answer.headers()['content-type'] ?? '', body: await answer.text(), ms: Date.now() - asked };
}

const tokenFor = (page: Page) => tokenOf(page, () => page.reload());

/** A service that came back is healthy before the gateway knows where it is again (Eureka and its own cache: up to a minute). */
async function routedAgain(page: Page, path: string) {
  const authorization = await tokenFor(page);
  await expect
    .poll(async () => (await statusAndBody(page, authorization, path)).status, { message: `the gateway reaches ${path} again`, timeout: 150_000, intervals: [3_000] })
    .toBe(200);
}

// Whatever happened: every stopped container runs again, the rule of the run is removed and no campaign of its point stays open.
test.afterAll(async ({ browser }) => {
  test.setTimeout(10 * 60_000);
  await bringUpAll();
  if (services.length > 0) await allHealthy(services);
  if (!pointId) return;

  const admin = await newPage(browser);
  await signIn(admin, staff('yw.admin01'), '/staff/inventory/thresholds');
  let authorization = await tokenFor(admin);
  const thresholds = `${API}/api/v1/thresholds`;
  const read = await admin.request.get(thresholds, { headers: { authorization } });
  const stored = (await read.json()) as { defaultMinimum: number; rules: Array<{ bankId: string | null }> };
  const rules = stored.rules.filter((rule) => rule.bankId !== pointId);
  if (rules.length !== stored.rules.length) {
    const saved = await admin.request.put(thresholds, { headers: { authorization, 'if-match': read.headers().etag }, data: { defaultMinimum: stored.defaultMinimum, rules } });
    expect(saved.status(), 'removes the rule of the run').toBe(200);
  }
  expect(sql('inventory_db', `select count(*) from stock_threshold where bank_id = '${pointId}'`)).toBe('0');
  // Saving the thresholds evaluates every stock: a draft it may raise for the point is waited for, then ended with the rest.
  await admin.waitForTimeout(10_000);

  const recruiter = await newPage(browser);
  await signIn(recruiter, staff('yw.recruit02'), '/staff/campaigns');
  authorization = await tokenFor(recruiter);
  const campaigns = `${API}/api/v1/campaigns`;
  const listed = await recruiter.request.get(campaigns, { headers: { authorization }, params: { pointId, size: '50' } });
  expect(listed.status()).toBe(200);
  for (const { id, status } of ((await listed.json()) as { items: Array<{ id: string; status: string }> }).items) {
    if (status === 'CLOSED' || status === 'CANCELLED') continue;
    const one = await recruiter.request.get(`${campaigns}/${id}`, { headers: { authorization } });
    const ended = await recruiter.request.post(`${campaigns}/${id}/${status === 'ACTIVE' ? 'close' : 'cancel'}`, { headers: { authorization, 'if-match': one.headers().etag } });
    expect(ended.status(), `ends the campaign left ${status}`).toBe(200);
  }
  note('cleanup: rule of the point removed, no campaign of the point left open, every container healthy');
});

test('campaigns and indicators with something broken: everything comes back by itself', async ({ browser }) => {
  test.setTimeout(30 * 60_000);
  const donors: Record<string, Donor> = {};
  const reception = await newPage(browser);
  const recruiter = await newPage(browser);
  const logistics = await newPage(browser);
  const admin = await newPage(browser);
  let community = ''; // A+, counted before RabbitMQ stops and launched while it is down
  let written = ''; // O+, created while RabbitMQ is down
  let alertDraft = ''; // B+, born while ms-campaigns is down

  await test.step('0) a point, its donors, one unit of B+ in stock and an A+ campaign ready to launch', async () => {
    await signIn(reception, staff('yw.recruit01'), '/staff/points');
    await createPointOpenToday(reception, POINT);
    for (const [key, consent] of [['b1', true], ['b2', true], ['a', true], ['o', true], ['unit', false]] as const) {
      const donor = await prepareDonor(browser, `${run}${key}`, POINT, consent);
      donors[key] = donor;
      pointId = donor.pointId;
    }
    note(`point ${POINT} (${pointId})`);
    for (const [key, donor] of Object.entries(donors)) note(`donor ${key}: ${donor.username} (${donor.id})`);

    await signIn(recruiter, staff('yw.recruit02'), '/staff/campaigns');
    for (const [key, type] of [['b1', 'B+'], ['b2', 'B+'], ['a', 'A+'], ['o', 'O+'], ['unit', 'B+']] as const) await confirmBloodType(recruiter, donors[key], type);

    // The rule starts at 0, so the unit released now raises no alert by itself.
    await signIn(admin, staff('yw.admin01'), '/staff/inventory/thresholds');
    await setMinimum(admin, pointId, 'B+', 0);
    await donors.unit.page.goto('/donor/points');
    await recordDonation(reception, POINT, await book(donors.unit.page, POINT));
    await signIn(logistics, staff('yw.logistics01'), '/staff/inventory/units');
    await logistics.getByLabel('Banco').selectOption({ label: POINT });
    await logistics.getByRole('button', { name: 'Filtrar' }).click();
    const unit = logistics.getByRole('row').filter({ hasText: 'En cuarentena' }).getByRole('link', { name: /^Unidad / });
    await refreshUntil(logistics, () => expect(unit).toHaveCount(1, { timeout: 1_000 }));
    await unit.click();
    await logistics.getByRole('button', { name: 'Liberar unidad' }).click();
    await dialog(logistics).getByLabel('Tipo de sangre').selectOption({ label: 'B+' });
    await dialog(logistics).getByRole('button', { name: 'Liberar unidad' }).click();
    await expect(value(logistics, 'Estado')).toHaveText('Disponible');

    community = await createCampaign(recruiter, 'A+', POINT, COMMUNITY.name);
    await expectCounted(recruiter, 1);
    services = runningServices();
    await allHealthy(services);
    note(`services: ${services.join(', ')}`);
  });

  await test.step('1) RabbitMQ stopped: the screens answer and take writes; what waits goes out once when it is back', async () => {
    const since = new Date(Date.now() - 1_000);
    let waiting: OutboxRow[] = [];
    takeDown('rabbitmq');
    try {
      await campaignsOfPoint(recruiter, POINT);
      const link = recruiter.getByRole('main').getByRole('link', { name: `A+ · ${POINT}` });
      await expect(link).toHaveCount(1);
      await shot(recruiter, 'c01-list-with-rabbitmq-down');
      await link.click();
      await expect(value(recruiter, 'Personas a invitar')).toHaveText('Hasta 1 persona');

      written = await createCampaign(recruiter, 'O+', POINT, COMMUNITY.name);
      await expect(value(recruiter, 'Personas a invitar')).toHaveText('Contando donantes…');
      await shot(recruiter, 'c01-created-with-rabbitmq-down');

      await recruiter.goto(community);
      await launch(recruiter);
      await shot(recruiter, 'c01-launched-with-rabbitmq-down');

      // The count of the new campaign, the launch and its question of who to invite wait in the outbox.
      await recruiter.waitForTimeout(8_000);
      waiting = campaignsOutbox(since);
      expect(waiting.map(({ eventType }) => eventType).sort()).toEqual(['campaigns.campaign.launched', 'donors.resolve-audience', 'donors.resolve-audience']);
      expect(waiting.filter(({ pending }) => pending === true), 'none was published with the broker down').toHaveLength(3);
      expect(storedCampaigns(pointId, 'O_POS').map(({ audience }) => audience.status)).toEqual(['PENDING']);
    } finally {
      await bringUp('rabbitmq');
    }
    await allHealthy(services);

    await expect.poll(() => campaignsOutbox(since).filter(({ _id }) => waiting.some((row) => row._id === _id)).filter(({ pending, publishedAt }) => !pending && publishedAt).length, { message: 'the pending messages are published', timeout: 180_000, intervals: [3_000] }).toBe(3);

    await recruiter.goto(written);
    await expectCounted(recruiter, 1);
    await shot(recruiter, 'c01-counted-after-rabbitmq-back');
    for (const { _id, eventType } of waiting.filter((row) => row.eventType === 'donors.resolve-audience')) {
      expect(sql('donors_db', `select count(*) from inbox where event_id = '${_id}'`), `ms-donors took ${eventType} once`).toBe('1');
      expect.soft(duplicates('ms-donors', _id, since), `ms-donors got no repeat of ${_id}`).toBe(0);
    }

    await recruiter.goto(community);
    await expectResults(recruiter, { 'Personas a invitar': 1, 'Invitaciones enviadas': 1, 'Invitaciones no enviadas': 0, 'Invitaciones por enviar': 0 });
    await expect.poll(() => mailsWith(recruiter, donors.a.username, COMMUNITY.subject), { timeout: 60_000 }).toBe(1);
    const launched = waiting.find((row) => row.eventType === 'campaigns.campaign.launched')!;
    expect(launched.aggregateId).toBe(idOf(community));
    await expect.poll(() => inLedger(launched._id), { timeout: 60_000 }).toBe('1');
    await expect.poll(() => inHistory(launched._id), { timeout: 60_000 }).toBe(1);
    await recruiter.waitForTimeout(15_000);
    expect(
      sql('traceability_db', `select count(*) from event_ledger where event_type = 'campaigns.campaign.launched' and aggregate_id = '${idOf(community)}'`),
      'one launch of this campaign in the ledger',
    ).toBe('1');
    expect.soft(duplicates('ms-traceability', launched._id, since), 'the ledger got the event once').toBe(0);
    expect(await mailsWith(recruiter, donors.a.username, COMMUNITY.subject), 'one invitation').toBe(1);
    await shot(recruiter, 'c01-launch-delivered-after-rabbitmq-back');
    await closeCampaign(recruiter);
  });

  await test.step('2) ms-campaigns stopped during the stock alert: exactly one draft when it is back', async () => {
    expect(storedCampaigns(pointId, 'B_POS')).toEqual([]);
    const alerts = () =>
      sql('inventory_db', `select id from outbox where event_type = 'inventory.stock.critical' and aggregate_id = '${pointId}:B_POS:WHOLE_BLOOD' and published_at is not null`)
        .split('\n')
        .filter(Boolean);
    let alert: string;
    takeDown('ms-campaigns');
    try {
      await setMinimum(admin, pointId, 'B+', 3);
      await shot(admin, 'c02-threshold-raised-with-campaigns-down');
      await expect.poll(() => alerts().length, { timeout: 60_000 }).toBe(1);
      [alert] = alerts();
      await expect.poll(async () => (await queues(admin.request)).find(({ name }) => name === 'campaigns.alerts')?.messages ?? 0, { message: 'the alert waits for ms-campaigns', timeout: 60_000 }).toBeGreaterThan(0);
      expect(storedCampaigns(pointId, 'B_POS'), 'no draft yet').toEqual([]);
    } finally {
      await bringUp('ms-campaigns');
    }
    await allHealthy(services);
    await routedAgain(recruiter, '/api/v1/campaigns?size=1');

    await expect.poll(() => storedCampaigns(pointId, 'B_POS').length, { timeout: 120_000, intervals: [3_000] }).toBe(1);
    await recruiter.waitForTimeout(15_000);
    const drafts = storedCampaigns(pointId, 'B_POS');
    expect(drafts.map(({ origin }) => origin), 'exactly one draft').toEqual(['STOCK_ALERT']);
    expect(campaignsInbox(alert)).toBe(1);
    await campaignsOfPoint(recruiter, POINT);
    const link = recruiter.getByRole('main').getByRole('link', { name: `B+ · ${POINT}` });
    await refreshUntil(recruiter, () => expect(link).toHaveCount(1, { timeout: 1_000 }));
    await shot(recruiter, 'c02-one-draft-after-campaigns-back');
    await link.click();
    await expect(value(recruiter, 'Origen')).toHaveText(`Stock crítico en ${POINT}`);
    await expectCounted(recruiter, 2);
    alertDraft = new URL(recruiter.url()).pathname;
    note(`draft from the alert ${alertDraft}, event ${alert}`);
  });

  await test.step('3) MongoDB stopped: campaigns say they are unavailable, the rest works, and they come back', async () => {
    const dashboard = await newPage(browser);
    await signIn(dashboard, staff('yw.admin01'), '/staff/analytics');
    await campaignsOfPoint(recruiter, POINT);
    const authorization = await tokenFor(recruiter);
    takeDown('mongodb');
    try {
      await recruiter.goto('/staff/campaigns');
      await expect.soft(recruiter.getByText('No pudimos cargar las campañas')).toBeVisible({ timeout: 60_000 });
      await expect.soft(recruiter.getByRole('main')).toContainText('El servicio no está disponible.');
      expect.soft(await recruiter.locator('body').innerText(), 'no internals on screen').not.toMatch(INTERNALS);
      await shot(recruiter, 'c03-list-with-mongodb-down');
      await recruiter.goto(alertDraft);
      await expect.soft(recruiter.getByText('No pudimos cargar la campaña')).toBeVisible({ timeout: 60_000 });
      await shot(recruiter, 'c03-detail-with-mongodb-down');

      for (const path of ['/api/v1/campaigns', `/api/v1/campaigns/${idOf(alertDraft)}`]) {
        const answer = await statusAndBody(recruiter, authorization, path);
        note(`MongoDB down: GET ${path} -> ${answer.status} after ${answer.ms} ms ${answer.type} ${answer.body.slice(0, 300)}`);
        expect.soft(answer.status, `GET ${path}`).toBe(503);
        expect.soft(answer.type).toContain('application/problem+json');
        expect.soft(answer.body).not.toMatch(INTERNALS);
      }

      const direct = await statusAndBody(recruiter, authorization, '/api/v1/campaigns', CAMPAIGNS_SERVICE);
      note(`MongoDB down: ms-campaigns itself -> ${direct.status} after ${direct.ms} ms ${direct.body.slice(0, 300)}`);
      expect.soft(direct.status, 'ms-campaigns itself').toBe(503);
      expect.soft(direct.body).not.toMatch(INTERNALS);

      // The rest keeps working: points of a donor, inventory and the dashboard.
      await donors.b1.page.goto('/donor/points');
      await expect(donors.b1.page.getByRole('article').first()).toBeVisible();
      await logistics.goto('/staff/inventory/units');
      await logistics.getByLabel('Banco').selectOption({ label: POINT });
      await logistics.getByRole('button', { name: 'Filtrar' }).click();
      await expect(logistics.getByRole('row').getByRole('link', { name: /^Unidad / })).toHaveCount(1);
      await dashboard.reload();
      await expect(dashboard.getByText('Donaciones registradas')).toBeVisible();
      await shot(dashboard, 'c03-dashboard-with-mongodb-down');
    } finally {
      await bringUp('mongodb');
    }
    await allHealthy(services);

    await expect(async () => {
      await campaignsOfPoint(recruiter, POINT);
      await expect(recruiter.getByRole('main').getByRole('link', { name: `B+ · ${POINT}` })).toHaveCount(1, { timeout: 5_000 });
    }).toPass({ timeout: 120_000, intervals: [5_000] });
    await shot(recruiter, 'c03-list-after-mongodb-back');
  });

  await test.step('4) ClickHouse stopped: the dashboard says so and shows no zeros; no event is missing when it is back', async () => {
    const dashboard = await newPage(browser);
    await signIn(dashboard, staff('yw.admin01'), `/staff/analytics`);
    await dashboard.goto(`/staff/analytics?punto=${pointId}`);
    await expect(dashboard.getByText('Donaciones registradas')).toBeVisible();
    const authorization = await tokenFor(dashboard);
    const dead = async () => (await queues(dashboard.request)).find(({ name }) => name === 'analytics.events.dlq')?.messages ?? 0;
    const deadBefore = await dead();
    let since = '';
    takeDown('clickhouse');
    try {
      since = sql('postgres', 'select now()');
      // Longer than ANALYTICS_CACHE_TTL (5 s), so no answer of before is served.
      await dashboard.waitForTimeout(7_000);
      await dashboard.reload();
      await expect(dashboard.getByText('El tablero no está disponible')).toBeVisible({ timeout: 60_000 });
      await expect(dashboard.locator('.inv-tile'), 'no figure at all').toHaveCount(0);
      await expect(dashboard.getByText('Donaciones registradas')).toHaveCount(0);
      expect.soft(await dashboard.locator('body').innerText(), 'no internals on screen').not.toMatch(INTERNALS);
      await shot(dashboard, 'c04-dashboard-with-clickhouse-down');
      const answer = await statusAndBody(dashboard, authorization, `/api/v1/analytics/dashboard?pointId=${pointId}`);
      note(`ClickHouse down: GET dashboard -> ${answer.status} after ${answer.ms} ms ${answer.body.slice(0, 300)}`);
      expect.soft(answer.status).toBe(503);
      expect.soft(answer.body).not.toMatch(INTERNALS);

      const direct = await statusAndBody(dashboard, authorization, `/api/v1/analytics/dashboard?pointId=${pointId}`, ANALYTICS_SERVICE);
      note(`ClickHouse down: ms-analytics itself -> ${direct.status} after ${direct.ms} ms ${direct.body.slice(0, 300)}`);
      expect.soft(direct.status, 'ms-analytics itself').toBe(503);
      expect.soft(direct.body).not.toMatch(INTERNALS);

      // Things happen meanwhile: a donation at the point of the run.
      await donors.o.page.goto('/donor/points');
      await recordDonation(reception, POINT, await book(donors.o.page, POINT));
      await expect.poll(async () => (await queues(dashboard.request)).find(({ name }) => name === 'analytics.events')?.messages ?? 0, { message: 'the events wait for ClickHouse', timeout: 60_000 }).toBeGreaterThan(0);
    } finally {
      await bringUp('clickhouse');
    }
    await allHealthy(services);

    const published = () =>
      ['donors_db', 'appointments_db', 'inventory_db', 'distribution_db', 'notifications_db'].flatMap((database) =>
        sql(
          database,
          `select id || ' ' || event_type from outbox where exchange = 'yawar.events' and created_at >= '${since}' and published_at is not null and event_type ~ '^(donors|appointments|inventory|coldchain|distribution|notifications|campaigns)\\.'`,
        )
          .split('\n')
          .filter(Boolean)
          .map((line) => line.split(' ') as [string, string]),
      );
    const types = () => published().map(([, type]) => type);
    await expect.poll(types, { timeout: 60_000 }).toEqual(expect.arrayContaining(['appointments.appointment.booked', 'appointments.donation.recorded', 'inventory.unit.registered']));
    await expect
      .poll(
        () => {
          const events = published();
          const ids = events.map(([id]) => `'${id}'`).filter((id) => UUID.test(id.slice(1, -1)));
          const stored = new Set(clickhouse<{ id: string }>(`SELECT toString(event_id) AS id FROM events FINAL WHERE event_id IN (${ids.join(',')})`).map(({ id }) => id));
          return events.filter(([id]) => !stored.has(id)).map(([id, type]) => `${type} ${id}`);
        },
        { message: 'every event of the outage is in the history', timeout: 180_000, intervals: [3_000] },
      )
      .toEqual([]);
    note(`events published during the outage, all in ClickHouse: ${published().length} (${[...new Set(types())].join(', ')})`);
    expect(await dead(), 'nothing went to the dead letters').toBe(deadBefore);

    await expect(async () => {
      await dashboard.reload();
      await expect(dashboard.locator('.inv-tile').filter({ hasText: 'Donaciones registradas' }).locator('dd')).toHaveText('2', { timeout: 5_000 });
    }).toPass({ timeout: 120_000, intervals: [6_000] });
    await shot(dashboard, 'c04-dashboard-after-clickhouse-back');
  });

  await test.step('5) ms-notifications stopped at the launch: each invited person gets one invitation when it is back', async () => {
    await recruiter.goto(alertDraft);
    await expectCounted(recruiter, 2);
    for (const key of ['b1', 'b2']) expect(await mailsWith(recruiter, donors[key].username, URGENT)).toBe(0);
    takeDown('ms-notifications');
    try {
      await launch(recruiter);
      await expect.poll(async () => (await queues(recruiter.request)).find(({ name }) => name === 'notifications.commands')?.messages ?? 0, { message: 'the invitations wait for ms-notifications', timeout: 60_000 }).toBe(2);
      await expectResults(recruiter, { 'Personas a invitar': 2, 'Invitaciones enviadas': 0, 'Invitaciones por enviar': 2 });
      for (const key of ['b1', 'b2']) expect(await mailsWith(recruiter, donors[key].username, URGENT)).toBe(0);
      await shot(recruiter, 'c05-launched-with-notifications-down');
    } finally {
      await bringUp('ms-notifications');
    }
    await allHealthy(services);
    await routedAgain(recruiter, '/api/v1/notifications/unread-count');

    await expectResults(recruiter, { 'Personas a invitar': 2, 'Invitaciones enviadas': 2, 'Invitaciones no enviadas': 0, 'Invitaciones por enviar': 0 });
    for (const key of ['b1', 'b2']) await expect.poll(() => mailsWith(recruiter, donors[key].username, URGENT), { timeout: 60_000 }).toBe(1);
    await recruiter.waitForTimeout(20_000);
    for (const key of ['b1', 'b2']) expect(await mailsWith(recruiter, donors[key].username, URGENT), `donor ${key}: one invitation`).toBe(1);
    expect((await mails(recruiter, donors.unit.username)).filter((subject) => INVITATIONS.includes(subject))).toEqual([]);
    await expect(figure(recruiter, 'Invitaciones enviadas')).toHaveText('2');
    await shot(recruiter, 'c05-two-sent-after-notifications-back');
    await closeCampaign(recruiter);
  });

  await test.step('6) the same event three times: one effect', async () => {
    await expect(h1(recruiter, 'Detalle de la campaña')).toBeVisible();
    const since = new Date(Date.now() - 1_000);
    const authorization = await tokenFor(admin);
    const alertsOfPoint = async () => {
      const answer = await admin.request.get(`${API}/api/v1/analytics/dashboard?pointId=${pointId}`, { headers: { authorization } });
      expect(answer.status()).toBe(200);
      return ((await answer.json()) as { alerts: { stockCritical: number } }).alerts.stockCritical;
    };
    await admin.waitForTimeout(6_000);
    const before = await alertsOfPoint();
    expect(storedCampaigns(pointId, 'O_NEG')).toEqual([]);

    const event: DomainEvent = {
      eventId: randomUUID(),
      eventType: 'inventory.stock.critical',
      aggregateId: `${pointId}:O_NEG:WHOLE_BLOOD`,
      aggregateVersion: 1,
      occurredAt: new Date().toISOString(),
      correlationId: randomUUID(),
      producer: 'ms-inventory',
      payload: { bankId: pointId, minimum: 3, available: 0, bloodType: 'O_NEG', component: 'WHOLE_BLOOD' },
    };
    for (let copy = 0; copy < 3; copy += 1) await publish(admin.request, event);
    note(`published three times: ${event.eventId}`);

    await expect.poll(() => duplicates('ms-campaigns', event.eventId, since), { message: 'ms-campaigns drops the two repeats', timeout: 60_000 }).toBe(2);
    await expect.poll(async () => (await queues(admin.request)).filter(({ name }) => /^(campaigns\.alerts|analytics\.events|traceability\.events)(\.retry)?$/.test(name)).reduce((sum, queue) => sum + (queue.messages ?? 0), 0), { timeout: 60_000 }).toBe(0);
    await admin.waitForTimeout(10_000);
    expect(logsSince('ms-campaigns', since).split('\n').filter((line) => line.includes(`Alert ${event.eventId}`)).length, 'handled once').toBe(1);
    expect(campaignsInbox(event.eventId)).toBe(1);
    expect(storedCampaigns(pointId, 'O_NEG').map(({ origin }) => origin), 'one draft').toEqual(['STOCK_ALERT']);
    expect(inHistory(event.eventId), 'one row in the history').toBe(1);
    expect(inLedger(event.eventId), 'one row in the ledger').toBe('1');
    expect(await alertsOfPoint(), 'the dashboard counts it once').toBe(before + 1);

    await campaignsOfPoint(recruiter, POINT);
    await expect(recruiter.getByRole('main').getByRole('link', { name: `O- · ${POINT}` })).toHaveCount(1);
    await shot(recruiter, 'c06-one-draft-from-three-copies');
  });
});
