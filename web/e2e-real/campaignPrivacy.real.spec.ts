import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import {
  analyticsDb,
  bookOnScreen,
  campaignsDb,
  closeCampaign,
  confirmBloodType,
  createCampaign,
  expectCounted,
  expectResults,
  keysOf,
  launch,
  ledger,
  LOG_EXCLUDED,
  logs,
  mails,
  mailsWith,
  newPage,
  prepareDonor,
  reachedFrom,
  setCommunications,
  traceIdsIn,
  traces,
  uuidsIn,
  type Donor,
  type LedgerRow,
  type Stored,
} from './privacyStack';
import { linesWith, sql } from './stack';
import { API, createPointOpenToday, shot, signIn, staff, tokenOf, WEB } from './support';

// «Who received a campaign, and what their blood type is, cannot be found out», against the real local stack
// (E2E_REAL_STORIES=1, --project=campaignPrivacy). The attacker reads everything: the ledger of ms-traceability, the logs of the
// containers, the traces of Tempo, analytics_db and campaigns_db. Every check that fails is a way to join a donor with a campaign,
// and so with a blood type, or personal data where it must not be. Checks are soft: all of them run.
//
// Each run makes its own point and donors. a, b and c are AB+ with consent and are invited; «silent» is AB+ without consent and
// «other» is O-: controls. a books and stays, c books and deletes the account, b withdraws the consent; «fresh» joins later.
// Donors appear in the notes by their letter only, and only counts are written.

const run = `${Date.now()}`.slice(-6);
const POINT = `Punto privacidad ${run}`;
const TYPE = 'AB+';
const STORED_TYPE = 'AB_POS';
const BLOOD = /AB_POS|AB\+|bloodType|blood_type/i;
const URGENT = { name: 'Necesidad urgente', subject: 'Tu donación puede ayudar esta semana' };
const COMMUNITY = { name: 'Invitación general', subject: 'Te invitamos a donar sangre' };
const INVITED = ['a', 'b', 'c'];
const DATABASES = ['donors_db', 'appointments_db', 'notifications_db', 'traceability_db', 'inventory_db'];
/** A published command with a donor id stays 30 minutes and the job runs every 10. */
const LONGEST_COMMAND_MS = 41 * 60_000;
/** The start of every address of the run: what is looked for where no address may be. */
const ADDRESSES = `e2e.real.${run}`;

const donors: Record<string, Donor> = {};
const report: string[] = [];
/** When the donors of the run started and finished booking. */
let bookingFrom = 0;
let bookingUntil = 0;
let pointId = '';

test.use({ actionTimeout: 30_000 });

function note(line: string) {
  report.push(line);
  const folder = process.env.E2E_REAL_SHOTS;
  if (!folder) return;
  mkdirSync(folder, { recursive: true });
  writeFileSync(`${folder}/p00-privacy-notes.txt`, `${report.join('\n')}\n`);
}

/** A check that may fail because of the product: it is written down and the run goes on. */
function holds(what: string, found: number, allowed = 0) {
  note(`${found === allowed ? 'HOLDS' : 'DOES NOT HOLD'} | ${what}: found ${found}, expected ${allowed}`);
  expect.soft(found, what).toBe(allowed);
}

const lower = (text: string) => text.toLowerCase();
const mentions = (text: string, keys: Iterable<string>) => {
  const haystack = lower(text);
  for (const key of keys) if (haystack.includes(lower(key))) return true;
  return false;
};
const donorIds = () => Object.values(donors).map((donor) => donor.id);
const subjects = () => Object.values(donors).map((donor) => donor.sub);
const personal = () => [ADDRESSES, ...Object.values(donors).flatMap((donor) => donor.names)];
const rowsOf = (rows: LedgerRow[], donor: Donor) => rows.filter((row) => keysOf(row).includes(donor.id));
const of = (store: Stored[], name: string) => store.filter((document) => document.store === name);

/** The dates of a document of campaigns_db, with the name of their field. */
function dates(value: unknown, path = ''): Array<{ field: string; at: number }> {
  if (!value || typeof value !== 'object') return [];
  const date = (value as { $date?: string }).$date;
  if (date) return [{ field: path, at: Date.parse(date) }];
  return Object.entries(value).flatMap(([name, inner]) => dates(inner, path ? `${path}.${name}` : name));
}

/**
 * Joins a donor with a campaign by the clock: an event of the donor in the ledger and a date of a document that names a
 * campaign, no further apart than `tolerance` milliseconds. Returns the donors joined, by letter, and the fields that gave
 * them away. With a `control` (a donor who did the same and was never invited) a field that joins the control too is left
 * out: it cannot tell who was invited. `from` leaves out what the donors did before that moment.
 */
function joinedByTime(rows: LedgerRow[], documents: Stored[], campaigns: ReadonlySet<string>, tolerance = 1, control?: string, from = 0) {
  const byField = new Map<string, Set<string>>();
  const dated = documents
    .filter((document) => campaigns.has(String(document.data.campaignId ?? '')))
    .flatMap((document) => dates(document.data).map((date) => ({ ...date, store: document.store })));
  for (const [letter, donor] of Object.entries(donors)) {
    for (const row of rowsOf(rows, donor)) {
      const at = Date.parse(row.occurred_at);
      if (at < from) continue;
      for (const date of dated) {
        if (Math.abs(date.at - at) > tolerance) continue;
        const field = `${date.store}.${date.field} = ${row.event_type}`;
        byField.set(field, (byField.get(field) ?? new Set()).add(letter));
      }
    }
  }
  const telling = [...byField].filter(([, letters]) => !control || !letters.has(control));
  return { joined: [...new Set(telling.flatMap(([, letters]) => [...letters]))].sort(), fields: telling.map(([field]) => field).sort() };
}

/** The version of the campaign of the run, as campaigns_db has it. */
const versionOf = (documents: Stored[], id: string) => JSON.stringify(of(documents, 'campaigns').find((document) => document.data._id === id)?.data.version);

/** What campaigns_db holds of the donors of the run. */
function searchCampaigns(documents: Stored[], label: string) {
  const commands = (document: Stored) => document.store === 'outbox' && document.data.eventType === 'notifications.send-invitation';
  const holding = documents.filter((document) => mentions(document.text, donorIds()));
  holds(`${label}: campaigns_db documents with a donor id outside the invitation commands of the outbox`, holding.filter((document) => !commands(document)).length);
  holds(`${label}: campaigns_db documents with a Keycloak user id`, documents.filter((document) => mentions(document.text, subjects())).length);
  holds(`${label}: campaigns_db documents with an address or a name`, documents.filter((document) => mentions(document.text, personal())).length);
  holds(`${label}: campaigns_db documents with a donor id next to a blood type`, holding.filter((document) => BLOOD.test(document.text)).length);
  const old = documents.filter(commands).filter((document) => {
    const published = (document.data.publishedAt as { $date?: string } | undefined)?.$date;
    return published !== undefined && Date.now() - Date.parse(published) > LONGEST_COMMAND_MS;
  });
  holds(`${label}: invitation commands (with a donor id) published more than 41 minutes ago`, old.length);
  note(`${label}: campaigns_db has ${documents.length} documents in ${new Set(documents.map((document) => document.store)).size} collections; ${holding.length} hold a donor id of the run`);
  return holding.filter(commands);
}

function searchAnalytics(label: string) {
  const rows = analyticsDb();
  holds(`${label}: analytics_db rows with a donor id`, rows.filter((row) => mentions(row.text, donorIds())).length);
  holds(`${label}: analytics_db rows with a Keycloak user id`, rows.filter((row) => mentions(row.text, subjects())).length);
  holds(`${label}: analytics_db rows with an address or a name`, rows.filter((row) => mentions(row.text, personal())).length);
  note(`${label}: analytics_db has ${rows.length} rows in the tables ${[...new Set(rows.map((row) => row.store))].sort().join(', ')}`);
  return rows;
}

// Whatever happened, no campaign of the point of the run stays open.
test.afterAll(async ({ browser }) => {
  test.setTimeout(180_000);
  if (!pointId) return;
  const recruiter = await newPage(browser);
  await signIn(recruiter, staff('yw.recruit02'), '/staff/campaigns');
  const campaigns = `${API}/api/v1/campaigns`;
  const authorization = await tokenOf(recruiter, () => recruiter.reload());
  const listed = await recruiter.request.get(campaigns, { headers: { authorization }, params: { pointId, size: '50' } });
  expect(listed.status()).toBe(200);
  for (const { id, status } of ((await listed.json()) as { items: Array<{ id: string; status: string }> }).items) {
    if (status === 'CLOSED' || status === 'CANCELLED') continue;
    const read = await recruiter.request.get(`${campaigns}/${id}`, { headers: { authorization } });
    const ended = await recruiter.request.post(`${campaigns}/${id}/${status === 'ACTIVE' ? 'close' : 'cancel'}`, { headers: { authorization, 'if-match': read.headers().etag } });
    expect(ended.status(), `ends the campaign left ${status}`).toBe(200);
  }
  note('cleanup: no campaign of the point of the run left open');
});

test('nobody can tell which donor received a campaign, nor their blood type', async ({ browser }) => {
  test.setTimeout(25 * 60_000);
  const since = new Date();
  const recruiter = await newPage(browser);
  const reception = await newPage(browser);
  const campaignIds: string[] = [];
  let launchedAt = 0;

  await test.step('1) a point and donors of the run: three to be invited, one without consent, one of another type', async () => {
    await signIn(reception, staff('yw.recruit01'), '/staff/points');
    await createPointOpenToday(reception, POINT);
    for (const [letter, consent] of [['a', true], ['b', true], ['c', true], ['silent', false], ['other', true]] as const) {
      const prepared = await prepareDonor(browser, `${run}${letter}`, POINT, consent);
      donors[letter] = prepared.donor;
      pointId = prepared.pointId;
    }
    await signIn(recruiter, staff('yw.recruit02'), '/staff/campaigns');
    for (const [letter, donor] of Object.entries(donors)) await confirmBloodType(recruiter, donor, letter === 'other' ? 'O-' : TYPE);
    const open = of(campaignsDb(), 'campaigns').filter((document) => document.data.pointId === pointId && document.data.bloodType === STORED_TYPE);
    expect(open, `no campaign is open for ${TYPE} at the point`).toHaveLength(0);
    note(`run ${run}: point ${POINT}, blood type ${TYPE}; accounts with a name in their token: ${Object.values(donors).filter((donor) => donor.names.length > 0).length}`);
  });

  await test.step('2) the campaign is launched and only the three are invited, with nothing clinical in the mail', async () => {
    campaignIds.push(await createCampaign(recruiter, TYPE, POINT, URGENT.name));
    await expectCounted(recruiter, 3);
    launchedAt = Date.now();
    await launch(recruiter);
    await expectResults(recruiter, { 'Invitaciones enviadas': 3, 'Invitaciones por enviar': 0 });
    for (const letter of INVITED) {
      await expect.poll(async () => (await mailsWith(recruiter, donors[letter].username, URGENT.subject)).length, { message: `donor ${letter} is invited`, timeout: 60_000 }).toBe(1);
      const [mail] = await mailsWith(recruiter, donors[letter].username, URGENT.subject);
      const words = `${mail.subject}\n${mail.text}\n${mail.html.replace(/<[^>]+>/g, ' ')}`.replace(/https?:\/\/[^\s"<]+/g, ' ');
      expect(words, 'no blood type').not.toMatch(/(^|[^A-Za-z])(AB|A|B|O)[+−-](?![A-Za-z])|tipo de sangre|grupo sangu[ií]neo|positivo|negativo|\bRh\b/i);
      expect(words, 'nothing clinical').not.toMatch(/diagn[oó]stico|resultado|enfermedad|examen|hemoglobina|paciente|reactiv|escasez|stock|cr[ií]tic/i);
    }
    for (const letter of ['silent', 'other']) {
      expect((await mails(recruiter, donors[letter].username)).filter(({ subject }) => subject === URGENT.subject), `donor ${letter} is not invited`).toHaveLength(0);
    }
    note('mail: the three invitations name no blood type and nothing clinical; the two controls got none');

    // By time, before anybody does anything with the invitation: the launch leaves no event of its own for a donor.
    await recruiter.waitForTimeout(10_000);
    const around = ledger().filter((row) => Date.parse(row.occurred_at) >= launchedAt && mentions(row.payload, donorIds()));
    holds('time: ledger events of a donor of the run between the launch and 10 s after the three invitations were sent', around.length);
    await shot(recruiter, 'p01-three-invited');
  });

  await test.step('3) a and c book from the invitation; silent, who was never invited, books too', async () => {
    const versionBefore = versionOf(campaignsDb(), campaignIds[0]);
    bookingFrom = Date.now();
    for (const letter of ['a', 'c']) {
      const [mail] = await mailsWith(recruiter, donors[letter].username, URGENT.subject);
      const link = new URL(/https?:\/\/[^\s"<>)]+\/donor\/points/.exec(mail.text)![0]);
      expect(link.origin).toBe(WEB);
      expect(link.search, 'the link to book carries nothing that names the invitation').toBe('');
      await donors[letter].page.goto(link.href);
      await bookOnScreen(donors[letter].page, POINT);
    }
    await donors.silent.page.goto('/donor/points');
    await bookOnScreen(donors.silent.page, POINT);
    await expectResults(recruiter, { 'Citas reservadas': 2 });
    bookingUntil = Date.now();
    holds('version: changes of the version of the campaign while its two invited donors booked', versionOf(campaignsDb(), campaignIds[0]) === versionBefore ? 0 : 1);
    await closeCampaign(recruiter);
    await expect
      .poll(() => ledger().filter((row) => row.event_type === 'appointments.appointment.booked' && mentions(row.payload, donorIds())).length, { message: 'the ledger has the three bookings', timeout: 60_000 })
      .toBe(3);
  });

  await test.step('4) by correlationId: from the campaign, no event of a donor is reached in the ledger', async () => {
    const rows = ledger();
    const documents = campaignsDb();
    const mine = of(documents, 'campaigns').filter((document) => campaignIds.includes(String(document.data._id)));
    const starts = [...campaignIds, ...mine.flatMap((document) => uuidsIn(JSON.stringify(document.data.audience ?? {})))];
    const reached = reachedFrom(rows, starts, new Set([pointId]));
    expect(reached.length, 'the campaign is in the ledger').toBeGreaterThan(0);
    note(`correlationId: ${rows.length} rows of the ledger; ${reached.length} reached from the campaign through eventId, aggregateId, correlationId and ids in payloads`);
    holds('correlationId: rows of a donor of the run reached from the campaign', reached.filter((row) => mentions(row.payload, donorIds()) || donorIds().includes(row.aggregate_id)).length);

    const commands = of(documents, 'outbox').filter((document) => document.data.eventType === 'notifications.send-invitation' && mentions(document.text, donorIds()));
    expect(commands, 'the three invitation commands are still in the outbox').toHaveLength(3);
    const contexts = commands.map((document) => JSON.parse(String(document.data.traceContext)) as { correlationId: string; causationId: string | null });
    const conversations = contexts.map((context) => context.correlationId);
    holds('correlationId: conversations shared between two invitation commands', conversations.length - new Set(conversations).size);
    holds('correlationId: rows of the ledger in the conversation of an invitation command', rows.filter((row) => conversations.includes(row.correlation_id)).length);
    const campaignSide = of(documents, 'outbox').filter((document) => document.data.eventType !== 'notifications.send-invitation' && mentions(document.text, starts));
    holds('correlationId: invitation commands in the conversation of a message that names the campaign', campaignSide.filter((document) => mentions(String(document.data.traceContext), conversations)).length);

    holds('causationId: invitation commands (they name a donor) with a cause', contexts.filter((context) => context.causationId !== null).length);
    holds('causationId: columns of the ledger that keep a cause', Number(sql('traceability_db', "select count(*) from information_schema.columns where table_name = 'event_ledger' and column_name like '%causation%'")));
    holds('causationId: columns of analytics_db that keep a cause', analyticsDb().filter((row) => Object.keys(row.data).some((key) => /causation/i.test(key))).length);
  });

  await test.step('5) by time: nothing of one donor happens at the launch, and no date of the campaign repeats one of a donor', async () => {
    const rows = ledger();
    const documents = campaignsDb();
    const { joined, fields } = joinedByTime(rows, documents, new Set(campaignIds));
    note(`time (to the millisecond, campaigns_db against the ledger): donors joined to the campaign [${joined.join(', ')}]; through ${fields.join(' ; ') || 'nothing'}`);
    holds('time: donors joined to a campaign, and so to its blood type, by a date of campaigns_db equal to an event of theirs', joined.length);

    // Coarser clocks, over what the donors did after the launch: the run prepares them (consent, profile) seconds before it,
    // which no real audience does, and the launch is in the ledger anyway. `silent` booked in the same minutes and was
    // never invited: a date that joins them too tells nothing.
    for (const [clock, tolerance] of [['second', 1_000], ['minute', 60_000]] as const) {
      const coarse = joinedByTime(rows, documents, new Set(campaignIds), tolerance, 'silent', launchedAt);
      note(`time (to the ${clock}): donors joined to the campaign and not the one who was never invited [${coarse.joined.join(', ')}]; through ${coarse.fields.join(' ; ') || 'nothing'}`);
      holds(`time: donors joined to a campaign by a date of campaigns_db within one ${clock} of an event of theirs, and not the donor who was never invited`, coarse.joined.length);
    }

    // No clock at all: while the donors booked, nothing of campaigns_db was dated but the inbox, which gets a row for
    // every booking of the system, invited or not.
    const written = documents
      .filter((document) => document.store !== 'inbox')
      .flatMap((document) => dates(document.data).map((date) => ({ ...date, store: document.store })))
      .filter((date) => date.at >= bookingFrom && date.at <= bookingUntil);
    note(`time: dates of campaigns_db between the first booking and the last one, outside the inbox: ${[...new Set(written.map((date) => `${date.store}.${date.field}`))].join(' ; ') || 'none'}`);
    holds('time: dates written in campaigns_db, outside the inbox, while the donors of the run booked', written.length);
    const bookings = rows.filter((row) => row.event_type === 'appointments.appointment.booked');
    const inInbox = (letter: string) => rowsOf(bookings, donors[letter]).filter((row) => mentions(of(documents, 'inbox').map((document) => document.text).join('\n'), [row.event_id])).length;
    note(`inbox: rows for the booking of a ${inInbox('a')}, of c ${inInbox('c')}, of silent (never invited) ${inInbox('silent')}`);
    holds('inbox: difference between the inbox rows of the booking of an invited donor and of one who was never invited', Math.abs(inInbox('a') - inInbox('silent')) + Math.abs(inInbox('c') - inInbox('silent')));
  });

  await test.step('5b) by order of arrival: the appointments of the campaign are not kept in the order they came', async () => {
    const documents = campaignsDb();
    const kept = of(documents, 'appointments');
    const mine = kept.filter((document) => campaignIds.includes(String(document.data.campaignId ?? '')));
    expect(mine, 'the two appointments that count are followed').toHaveLength(2);
    holds('order: dates in the documents of the appointments of the campaign', mine.flatMap((document) => dates(document.data)).length);
    // An ObjectId starts with the second it was made in, and a counter gives the order.
    holds('order: appointment documents with an _id made by MongoDB', kept.filter((document) => typeof document.data._id !== 'string').length);
    const ids = kept.map((document) => String(document.data._id));
    holds('order: appointment documents out of the order of their random _id when read as they are stored', ids.filter((id, index) => id !== [...ids].sort()[index]).length);
    const members = [...new Set(mine.flatMap((document) => Object.keys(document.data)))].sort();
    note(`order: members of an appointment that counts: ${members.join(', ')}`);
    holds('order: members of an appointment document beyond the known ones', members.filter((member) => !['_id', 'bookedVersion', 'campaignId', 'donorKey', 'invitationId', 'state', 'version'].includes(member)).length);
  });

  await test.step('6) campaigns_db, analytics_db and the notifications, right after the campaign', async () => {
    const commands = searchCampaigns(campaignsDb(), 'after the launch');
    const invitations = of(campaignsDb(), 'invitations').filter((document) => campaignIds.includes(String(document.data.campaignId)));
    const joinable = commands.filter((command) => invitations.some((invitation) => invitation.data._id === command.data.aggregateId));
    note(`campaigns_db, BY DESIGN and until the purge (30 to 40 minutes): ${joinable.length} donors are joined to the campaign through outbox.aggregateId = invitations._id`);
    holds('campaigns_db: invitations that carry something else than the keyed hash of the donor', invitations.filter((invitation) => mentions(invitation.text, [...donorIds(), ...subjects()])).length);
    searchAnalytics('after the launch');

    const columns = "select row_to_json(t) from (select kind, title, body, link, source from notification where audiences @> array['donor:";
    const stored = sql('notifications_db', `${columns}${donors.a.id}']) t`).split('\n').filter(Boolean);
    const invitation = stored.filter((row) => row.includes(URGENT.subject));
    expect(invitation, 'the donor keeps the invitation in the inbox').toHaveLength(1);
    holds('notifications_db: stored invitations that name the campaign or a blood type', stored.filter((row) => mentions(row, campaignIds) || BLOOD.test(row)).length);
    const bySource = invitations.filter((entry) => invitation[0].includes(String(entry.data._id))).length;
    note(`notifications_db (not one of the stores of the attacker): the message of the donor names the invitation id in "source": ${bySource} join with campaigns_db.invitations for who reads both, while the message exists`);
  });

  await test.step('7) b withdraws the consent and c deletes the account, both on screen: campaigns forgets them', async () => {
    await setCommunications(donors.b.page, false);
    const page = await newPage(browser);
    await signIn(page, donors.c, '/donor/delete-account');
    await page.getByLabel(/escribe el correo de tu cuenta/i).fill(donors.c.username);
    await page.getByRole('checkbox', { name: 'Entiendo que es irreversible' }).check();
    await page.getByRole('button', { name: 'Eliminar mi cuenta definitivamente' }).click();
    await expect(page.getByRole('button', { name: 'Iniciar sesión' }).first()).toBeVisible({ timeout: 45_000 });

    const keyless = () =>
      of(campaignsDb(), 'invitations').filter((document) => campaignIds.includes(String(document.data.campaignId)) && !document.data.donorKey).length;
    await expect.poll(keyless, { message: 'the invitations of b and c belong to nobody', timeout: 60_000 }).toBe(2);
    const audiences = of(campaignsDb(), 'campaigns')
      .filter((document) => campaignIds.includes(String(document.data._id)))
      .flatMap((document) => uuidsIn(JSON.stringify(document.data.audience ?? {})));
    holds('forgotten: contacts of the launch left (only a is remembered)', of(campaignsDb(), 'contacts').filter((document) => mentions(document.text, audiences)).length, 1);
    const left = searchCampaigns(campaignsDb(), 'after withdrawal and deletion');
    note(`forgotten: ${left.filter((document) => mentions(document.text, [donors.b.id, donors.c.id])).length} published invitation commands of b and c stay in the outbox until the purge (documented)`);
    searchAnalytics('after withdrawal and deletion');

    const { joined } = joinedByTime(ledger(), campaignsDb(), new Set(campaignIds));
    holds('forgotten: donors who withdrew or deleted that can still be joined to the campaign by time', joined.filter((letter) => letter === 'b' || letter === 'c').length);
  });

  await test.step('8) a new campaign does not reach who withdrew or deleted', async () => {
    donors.fresh = (await prepareDonor(browser, `${run}fresh`, POINT, true)).donor;
    await confirmBloodType(recruiter, donors.fresh, TYPE);
    campaignIds.push(await createCampaign(recruiter, TYPE, POINT, COMMUNITY.name));
    await expectCounted(recruiter, 2); // a and fresh: b and c are not in the audience any more
    await launch(recruiter);
    await expectResults(recruiter, { 'Personas a invitar': 1, 'Invitaciones enviadas': 1, 'Invitaciones por enviar': 0 });
    await expect.poll(async () => (await mailsWith(recruiter, donors.fresh.username, COMMUNITY.subject)).length, { timeout: 60_000 }).toBe(1);
    for (const letter of INVITED) expect(await mailsWith(recruiter, donors[letter].username, COMMUNITY.subject), `donor ${letter} is not reached again`).toHaveLength(0);
    note('new campaign: audience of 2 (a and fresh), one invitation (fresh); b and c out of the audience and without mail');
    await closeCampaign(recruiter);
    await shot(recruiter, 'p08-later-campaign');
  });

  await test.step('9) logs, events and traces: no address, and nothing that joins a donor with a campaign', async () => {
    await recruiter.waitForTimeout(15_000);
    const lines = logs(since);
    const rows = ledger();
    const documents = campaignsDb();
    const audiences = of(documents, 'campaigns')
      .filter((document) => campaignIds.includes(String(document.data._id)))
      .flatMap((document) => uuidsIn(JSON.stringify(document.data.audience ?? {})));
    const invitations = of(documents, 'invitations')
      .filter((document) => campaignIds.includes(String(document.data.campaignId)))
      .map((document) => String(document.data._id));
    const events = rows.filter((row) => mentions(row.payload, campaignIds));
    const campaignKeys = [...new Set([...campaignIds, ...audiences, ...invitations, ...events.flatMap((row) => [row.event_id, row.correlation_id])])];
    const donorEvents = rows.filter((row) => mentions(row.payload, donorIds()));
    const donorKeys = [...new Set([...donorIds(), ...subjects(), ADDRESSES, ...donorEvents.flatMap((row) => [row.event_id, row.correlation_id])])];
    expect(events.length, 'the ledger has the events of the campaigns').toBeGreaterThanOrEqual(2);

    note(`logs: ${lines.length} lines of ${new Set(lines.map((line) => line.service)).size} containers since the run began (not read: ${LOG_EXCLUDED.join(', ')})`);
    holds('logs: lines with an address or a name of a donor of the run', lines.filter((line) => mentions(line.text, personal())).length);
    const campaignLines = lines.filter((line) => mentions(line.text, campaignKeys));
    expect(campaignLines.length, 'the campaigns are in the logs').toBeGreaterThan(0);
    holds('logs: lines that name both a campaign and a donor', campaignLines.filter((line) => mentions(line.text, donorKeys)).length);
    const campaignTraces = [...new Set(campaignLines.flatMap((line) => traceIdsIn(line.text)))];
    const sharing = lines.filter((line) => mentions(line.text, campaignTraces) && mentions(line.text, donorKeys));
    note(`logs: ${campaignLines.length} lines name a campaign, in ${campaignTraces.length} trace ids; services with a donor in one of those traces: ${[...new Set(sharing.map((line) => line.service))].join(', ') || 'none'}`);
    holds('logs: lines of a donor in the same trace as a line of a campaign', sharing.length);
    const followed = lines.filter((line) => line.service === 'ms-campaigns' && line.text.includes('was followed'));
    const followedOf = (letter: string) => followed.filter((line) => mentions(line.text, rowsOf(rows, donors[letter]).map((row) => row.event_id))).length;
    holds('logs: ms-campaigns writes "was followed" for the booking of an invited donor and for one never invited alike', followedOf('silent') > 0 && followedOf('a') > 0 ? 1 : 0, 1);

    // The other events: the outbox of every service that keeps one in PostgreSQL, the ledger, campaigns_db and analytics_db.
    for (const database of DATABASES) {
      holds(`events: rows of the outbox of ${database} with an address or a name`, Number(sql(database, `select count(*) from outbox where ${personal().map((text) => `payload::text ilike '%${text.replace(/'/g, "''")}%'`).join(' or ')}`)));
    }
    holds('events: rows of the ledger with an address or a name', rows.filter((row) => mentions(row.payload, personal())).length);
    holds('events: rows of the ledger with a Keycloak user id', rows.filter((row) => mentions(row.payload, subjects())).length);
    holds('events: rows of the ledger with a donor id next to a blood type', donorEvents.filter((row) => BLOOD.test(row.payload)).length);
    holds('stores: lines of notifications_db with an address of the run', linesWith('notifications_db', ADDRESSES));

    // The traces of Tempo: no address, and no trace of a campaign with a donor.
    const launchTraces = of(documents, 'outbox')
      .filter((document) => document.data.eventType === 'campaigns.campaign.launched' && mentions(document.text, campaignIds))
      .flatMap((document) => traceIdsIn(String(document.data.traceContext)));
    expect(launchTraces, 'the two launches left their trace id').toHaveLength(2);
    // The traces the logs and the outbox name are asked for by id too: a search of Tempo does not promise to give them all.
    const all = await traces(recruiter.request, since, [...launchTraces, ...campaignTraces]);
    const found = [...all].filter(([id]) => launchTraces.includes(id));
    expect(found.length, 'Tempo has the traces of the launches').toBe(2);
    const services = new Set(found.flatMap(([, text]) => [...text.matchAll(/"service\.name","value":\{"stringValue":"([^"]+)"/g)].map((match) => match[1])));
    note(`traces: ${all.size} traces since the run began (health checks apart); the two launch traces cross ${[...services].sort().join(', ')}`);
    holds('traces: traces with an address or a name of a donor of the run', [...all.values()].filter((text) => mentions(text, personal())).length);
    holds('traces: launch traces that hold a donor id, user id or event of a donor', found.filter(([, text]) => mentions(text, donorKeys)).length);
    const ofCampaigns = [...all].filter(([id, text]) => campaignTraces.includes(id) || launchTraces.includes(id) || mentions(text, campaignKeys));
    holds('traces: traces of a campaign that hold a donor id, user id or event of a donor', ofCampaigns.filter(([, text]) => mentions(text, donorKeys)).length);
    note(`traces: ${ofCampaigns.length} traces belong to a campaign; ${[...all.values()].filter((text) => mentions(text, donorIds())).length} traces name a donor id (none of them a campaign, unless said above)`);
  });

  note(`finished; ${report.filter((line) => line.startsWith('DOES NOT HOLD')).length} checks do not hold`);
});
