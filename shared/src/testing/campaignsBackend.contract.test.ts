import { describe, expect, it } from 'vitest';
import type { Campaign, CampaignResults } from '../campaigns';
import { createCampaignsBackend, createCampaignsService, type CampaignCall, type CampaignData } from './campaignsBackend';
import {
  CAMPAIGN_ACTIVE, CAMPAIGN_CANCELLED, CAMPAIGN_CLOSED_MANUAL, CAMPAIGN_CLOSED_NO_RECIPIENTS, CAMPAIGN_DRAFT, CAMPAIGN_READY, CAMPAIGN_READY_DEMO, CAMPAIGN_READY_EMPTY, CAMPAIGN_RESULTS,
  CAMPAIGN_RESULTS_MASKED, CAMPAIGNS, CAMPAIGNS_NOW, TEMPLATES,
} from './campaignsFixtures';
import { POINT_FIXED, POINT_SECOND_PAGE } from './appointmentsFixtures';
import { readContract } from './contractDocument';
import { validateAgainstSchema } from './openapiSchema';
import { problemTextErrors } from './problemTexts';

// The simulated ms-campaigns answers what the contract says: every body is checked against it, and every error against the
// words of the service.
const spec = readContract('ms-campaigns');
const ROLES = ['donor', 'recruitment', 'logistics', 'hospital', 'administrator', 'auditor'];
const KEY = 'key-00001';

function open(role = 'recruitment', data?: CampaignData) {
  const service = createCampaignsService(data);
  const call = (method: string, path: string, more: Partial<CampaignCall> = {}, as = role) => {
    const url = new URL(`http://gateway/api/v1/campaigns${path}`);
    const answer = service.handle({ method, path: url.pathname, query: url.searchParams, ...more }, [as]);
    if (answer.body !== undefined) {
      expect(answer.schema, `${method} ${path}`).toBeDefined();
      expect(validateAgainstSchema(spec, answer.schema!, answer.body), `${method} ${path}`).toEqual([]);
      if (answer.schema === 'Problem') expect(problemTextErrors('ms-campaigns', answer.body), `${method} ${path}`).toEqual([]);
    }
    return answer;
  };
  const one = (id: string) => (call('GET', `/${id}`).body ?? {}) as Campaign;
  const write = (action: string, { id, version }: Pick<Campaign, 'id' | 'version'>, ifMatch: string | null = `"${version}"`) => call('POST', `/${id}/${action}`, { ifMatch });
  return { service, call, one, write };
}
const codeOf = ({ body }: { body?: unknown }) => (body as { type: string } | undefined)?.type.split('/').pop();
const items = ({ body }: { body?: unknown }) => (body as { items?: Campaign[] } | undefined)?.items ?? [];
const DRAFT = { bloodType: 'B_POS', pointId: POINT_FIXED.id, templateId: 'URGENT_NEED' };

describe('the simulated ms-campaigns', () => {
  it('gives each operation to its roles: the auditor only reads', () => {
    const allowed = (method: string, path: string) => ROLES.filter((role) => open(role).call(method, path).status !== 403);
    const READ = ['recruitment', 'administrator', 'auditor'];
    for (const path of ['', '/templates', `/${CAMPAIGN_READY.id}`, `/${CAMPAIGN_ACTIVE.id}/results`]) expect(allowed('GET', path), path).toEqual(READ);
    for (const [method, path] of [['POST', ''], ['PUT', `/${CAMPAIGN_READY.id}`], ['POST', `/${CAMPAIGN_READY.id}/audience`], ['POST', `/${CAMPAIGN_READY.id}/launch`], ['POST', `/${CAMPAIGN_READY.id}/cancel`], ['POST', `/${CAMPAIGN_ACTIVE.id}/close`]]) {
      expect(allowed(method, path), `${method} ${path}`).toEqual(['recruitment', 'administrator']);
    }
    // A 403 has no body, and nothing was done.
    expect(open('auditor').call('POST', `/${CAMPAIGN_READY.id}/launch`, { ifMatch: '"2"' })).toEqual({ status: 403 });
    expect(open('donor').call('DELETE', `/${CAMPAIGN_READY.id}`)).toEqual({ status: 403 });
  });

  it('lists the campaigns, the newest first, by pages and filters', () => {
    const { call } = open();
    const ids = (query: string) => items(call('GET', query)).map(({ id }) => id);

    expect(ids('')).toEqual(CAMPAIGNS.map(({ id }) => id));
    expect(call('GET', '?page=1&size=4').body).toMatchObject({ page: 1, size: 4, totalItems: 9, totalPages: 3 });
    expect(ids('?page=2&size=4')).toEqual([CAMPAIGN_CLOSED_MANUAL.id]);
    expect(ids('?status=READY')).toEqual([CAMPAIGN_READY.id, CAMPAIGN_READY_EMPTY.id, CAMPAIGN_READY_DEMO.id]);
    expect(ids('?bloodType=O_NEG')).toEqual([CAMPAIGN_READY.id, CAMPAIGN_CANCELLED.id]);
    expect(ids(`?pointId=${POINT_SECOND_PAGE.id}&status=READY`)).toEqual([CAMPAIGN_READY_EMPTY.id]);
    expect(ids('?status=ACTIVE&bloodType=A_POS')).toEqual([]);
    for (const [query, field] of [['?size=51', 'size'], ['?size=0', 'size'], ['?page=-1', 'page'], ['?status=PAUSED', 'status'], ['?bloodType=X', 'bloodType'], ['?pointId=7', 'pointId']]) {
      expect(call('GET', query), query).toMatchObject({ status: 400, body: { type: 'https://yawar.ec/problems/invalid-request', fields: [field] } });
    }
  });

  it('reads one campaign with its ETag, the templates, and says when there is none', () => {
    const { call } = open('auditor');

    expect(call('GET', `/${CAMPAIGN_READY.id}`)).toEqual({ status: 200, body: CAMPAIGN_READY, headers: { ETag: '"2"' }, schema: 'Campaign' });
    expect(call('GET', '/templates')).toEqual({ status: 200, body: { items: TEMPLATES }, schema: 'TemplateList' });
    expect(codeOf(call('GET', '/c1000000-0000-4000-8000-000000000999'))).toBe('campaign-not-found');
    expect(call('GET', '/not-an-id')).toMatchObject({ status: 400, body: { fields: ['id'] } });
  });

  it('creates a draft once per key and asks how many donors there are', () => {
    const { call, one } = open();
    const create = (body: unknown, idempotencyKey: string | null = KEY) => call('POST', '', { body, idempotencyKey });

    expect(codeOf(create(DRAFT, null))).toBe('idempotency-key-required');
    expect(codeOf(create(DRAFT, 'x'))).toBe('idempotency-key-invalid');
    const first = create(DRAFT);
    const created = (first.body ?? {}) as Campaign;
    expect(first).toMatchObject({ status: 201, schema: 'Campaign', headers: { ETag: '"1"', Location: `/api/v1/campaigns/${created.id}` } });
    expect(created).toMatchObject({
      ...DRAFT, status: 'DRAFT', origin: 'MANUAL', demo: false, templateVersion: 1, durationDays: 14, forecastWeek: null, audience: { status: 'PENDING', total: null }, createdAt: CAMPAIGNS_NOW,
      launchedAt: null, closesAt: null, version: 1,
    });
    // The same key and body: the stored campaign, nothing new.
    expect(create(DRAFT).body).toEqual(created);
    expect(codeOf(create({ ...DRAFT, durationDays: 7 }))).toBe('idempotency-key-reused');
    expect(items(call('GET', ''))).toHaveLength(10);
    expect(items(call('GET', ''))[0]?.id).toBe(created.id);
    expect(one(created.id)).toEqual(created);
  });

  it('takes the days and «every point», and refuses what is not of the contract', () => {
    const { call } = open();
    const create = (body: unknown, idempotencyKey: string) => call('POST', '', { body, idempotencyKey });

    expect(create({ bloodType: 'B_POS', pointId: null, templateId: 'URGENT_NEED', durationDays: 60 }, 'key-00002').body).toMatchObject({ pointId: null, durationDays: 60 });
    for (const [n, body, field] of [
      [3, { ...DRAFT, bloodType: 'C_POS' }, 'bloodType'],
      [4, { ...DRAFT, templateId: 'FREE_TEXT' }, 'templateId'],
      [5, { ...DRAFT, pointId: 'x' }, 'pointId'],
      [6, { ...DRAFT, durationDays: 0 }, 'durationDays'],
      [7, { ...DRAFT, durationDays: 61 }, 'durationDays'],
      [8, { ...DRAFT, durationDays: 1.5 }, 'durationDays'],
      [9, { pointId: null, templateId: 'URGENT_NEED' }, 'bloodType'],
    ] as const) {
      expect(create(body, `key-0000${n}`), field).toMatchObject({ status: 400, body: { type: 'https://yawar.ec/problems/invalid-request', fields: [field] } });
    }
  });

  it('keeps one open campaign per blood type and point', () => {
    const { call, write } = open();
    const create = (body: unknown, idempotencyKey: string) => call('POST', '', { body, idempotencyKey });
    const same = { bloodType: CAMPAIGN_READY.bloodType, pointId: CAMPAIGN_READY.pointId, templateId: 'URGENT_NEED' };

    expect(create(same, 'key-00010')).toMatchObject({ status: 409, body: { type: 'https://yawar.ec/problems/campaign-already-open', campaignId: CAMPAIGN_READY.id } });
    // «Every point» is one more value, not a wildcard.
    expect(create({ ...same, pointId: null }, 'key-00011').status).toBe(201);
    // A cancelled one does not count.
    expect(write('cancel', CAMPAIGN_READY).status).toBe(200);
    expect(create(same, 'key-00012').status).toBe(201);
    // Changing a draft into what another one already is.
    expect(call('PUT', `/${CAMPAIGN_DRAFT.id}`, { body: { ...same, pointId: null }, ifMatch: '"1"' })).toMatchObject({ status: 409, body: { campaignId: expect.stringMatching(/^c1/) } });
  });

  it('counts the donors seconds later: the next read of the campaign has the number', () => {
    const { one, call } = open('recruitment', { audience: 73 });

    expect(one(CAMPAIGN_DRAFT.id)).toMatchObject({ status: 'DRAFT', audience: { status: 'PENDING', total: null }, version: 1 });
    expect(one(CAMPAIGN_DRAFT.id)).toMatchObject({ status: 'READY', audience: { status: 'COUNTED', total: 73, countedAt: CAMPAIGNS_NOW }, version: 2 });
    expect(call('GET', `/${CAMPAIGN_DRAFT.id}`).headers).toEqual({ ETag: '"2"' });
    // The list never makes the number arrive: only who follows the campaign sees it change.
    expect(items(open().call('GET', ''))[0]).toMatchObject({ audience: { status: 'PENDING' } });
  });

  it('counts again on demand, without If-Match, and changes nothing while a count is pending', () => {
    const { call, one, service } = open('administrator', { audience: 5 });
    const again = (id: string) => call('POST', `/${id}/audience`);

    expect(again(CAMPAIGN_READY.id)).toMatchObject({ status: 202, schema: 'Campaign', headers: { ETag: '"3"' }, body: { status: 'DRAFT', audience: { status: 'PENDING', total: null, countedAt: null }, version: 3 } });
    expect(again(CAMPAIGN_READY.id)).toMatchObject({ status: 202, body: { version: 3 } });
    expect(one(CAMPAIGN_READY.id)).toMatchObject({ audience: { status: 'PENDING' } });
    service.arrive();
    expect(one(CAMPAIGN_READY.id)).toMatchObject({ status: 'READY', audience: { total: 5 }, version: 4 });
    for (const { id, status } of [CAMPAIGN_ACTIVE, CAMPAIGN_CLOSED_MANUAL, CAMPAIGN_CANCELLED]) {
      expect(again(id), status).toMatchObject({ status: 409, body: { type: 'https://yawar.ec/problems/invalid-campaign-transition', from: status, to: 'DRAFT' } });
    }
    expect(codeOf(again('c1000000-0000-4000-8000-000000000999'))).toBe('campaign-not-found');
  });

  it('changes a campaign that was not launched, with If-Match, and counts again when the audience changes', () => {
    const { call } = open();
    const put = (id: string, body: unknown, ifMatch: string | null) => call('PUT', `/${id}`, { body, ifMatch });
    const body = { bloodType: CAMPAIGN_READY.bloodType, pointId: CAMPAIGN_READY.pointId, templateId: 'URGENT_NEED' };

    expect(codeOf(put(CAMPAIGN_READY.id, body, null))).toBe('if-match-required');
    expect(codeOf(put(CAMPAIGN_READY.id, body, '"1"'))).toBe('stale-campaign');
    expect(codeOf(put(CAMPAIGN_READY.id, body, 'W/"2"'))).toBe('stale-campaign');
    // Only the days: the number of donors stays. Absent, the days do not change.
    expect(put(CAMPAIGN_READY.id, { ...body, durationDays: 30 }, '"2"')).toMatchObject({ status: 200, headers: { ETag: '"3"' }, body: { status: 'READY', durationDays: 30, audience: { total: 128 }, version: 3 } });
    expect(put(CAMPAIGN_READY.id, body, '"3"').body).toMatchObject({ durationDays: 30, version: 4 });
    // Another blood type: the number is asked again.
    expect(put(CAMPAIGN_READY.id, { ...body, bloodType: 'B_POS' }, '"4"').body).toMatchObject({ status: 'DRAFT', bloodType: 'B_POS', audience: { status: 'PENDING', total: null }, version: 5 });
    expect(put(CAMPAIGN_READY.id, { ...body, durationDays: 99 }, '"5"')).toMatchObject({ status: 400, body: { fields: ['durationDays'] } });
    for (const { id, status, version } of [CAMPAIGN_ACTIVE, CAMPAIGN_CLOSED_MANUAL, CAMPAIGN_CANCELLED]) {
      expect(put(id, body, `"${version}"`), status).toMatchObject({ status: 409, body: { from: status, to: 'DRAFT' } });
    }
  });

  it('launches a ready campaign once: the second click is a 412', () => {
    const { write, one } = open();

    expect(codeOf(write('launch', CAMPAIGN_READY, null))).toBe('if-match-required');
    const launched = write('launch', CAMPAIGN_READY);
    expect(launched).toMatchObject({
      status: 202, schema: 'Campaign', headers: { ETag: '"3"' },
      body: { status: 'ACTIVE', launchedAt: CAMPAIGNS_NOW, closesAt: '2027-01-07T15:00:00Z', version: 3 },
    });
    expect(codeOf(write('launch', CAMPAIGN_READY))).toBe('stale-campaign');
    expect(write('launch', { id: CAMPAIGN_READY.id, version: 3 })).toMatchObject({ status: 409, body: { from: 'ACTIVE', to: 'ACTIVE' } });
    expect(one(CAMPAIGN_READY.id).status).toBe('ACTIVE');
  });

  it('refuses a launch nobody would receive, or before the number arrived', () => {
    const { write } = open('recruitment', { countAfterReads: Infinity });

    expect(codeOf(write('launch', CAMPAIGN_READY_EMPTY))).toBe('campaign-without-recipients');
    expect(write('launch', CAMPAIGN_DRAFT)).toMatchObject({ status: 409, body: { from: 'DRAFT', to: 'ACTIVE' } });
    expect(write('launch', CAMPAIGN_CLOSED_MANUAL)).toMatchObject({ status: 409, body: { from: 'CLOSED', to: 'ACTIVE' } });
  });

  it('closes by itself a campaign that found nobody at the launch', () => {
    const { write, one, service } = open();
    service.leaveNobody();

    expect(write('launch', CAMPAIGN_READY)).toMatchObject({ status: 202, body: { status: 'ACTIVE' } });
    expect(one(CAMPAIGN_READY.id)).toMatchObject({ status: 'CLOSED', closeReason: 'NO_RECIPIENTS', closedAt: CAMPAIGNS_NOW, version: 4 });
  });

  it('cancels from a draft, a ready or an active campaign, and closes an active one', () => {
    const { write } = open('administrator', { countAfterReads: Infinity });

    for (const campaign of [CAMPAIGN_DRAFT, CAMPAIGN_READY, CAMPAIGN_ACTIVE]) {
      expect(write('cancel', campaign), campaign.status).toMatchObject({ status: 200, headers: { ETag: `"${campaign.version + 1}"` }, body: { status: 'CANCELLED', cancelledAt: CAMPAIGNS_NOW, closeReason: null } });
    }
    expect(write('cancel', CAMPAIGN_CLOSED_MANUAL)).toMatchObject({ status: 409, body: { from: 'CLOSED', to: 'CANCELLED' } });
    expect(write('cancel', CAMPAIGN_CANCELLED)).toMatchObject({ status: 409, body: { from: 'CANCELLED', to: 'CANCELLED' } });

    const other = open();
    expect(codeOf(other.write('close', CAMPAIGN_ACTIVE, '"1"'))).toBe('stale-campaign');
    expect(other.write('close', CAMPAIGN_ACTIVE)).toMatchObject({ status: 200, body: { status: 'CLOSED', closeReason: 'MANUAL', closedAt: CAMPAIGNS_NOW, version: 4 } });
    expect(other.write('close', CAMPAIGN_READY)).toMatchObject({ status: 409, body: { from: 'READY', to: 'CLOSED' } });
    expect(codeOf(other.write('close', { id: 'c1000000-0000-4000-8000-000000000999', version: 1 }))).toBe('campaign-not-found');
  });

  it('gives the totals of a campaign: exact for recruitment, masked for who reads the ledger when they are small', () => {
    const results = (role: string, id: string) => open(role).call('GET', `/${id}/results`);

    expect(results('recruitment', CAMPAIGN_ACTIVE.id)).toEqual({ status: 200, body: CAMPAIGN_RESULTS, schema: 'CampaignResults' });
    expect(results('auditor', CAMPAIGN_CLOSED_MANUAL.id).body).toEqual(CAMPAIGN_RESULTS_MASKED);
    expect(results('administrator', CAMPAIGN_CLOSED_MANUAL.id).body).toEqual(CAMPAIGN_RESULTS_MASKED);
    expect((results('recruitment', CAMPAIGN_CLOSED_MANUAL.id).body as CampaignResults | undefined)?.donations).toEqual({ value: 2, masked: false });
    // Nobody was invited: zeros, which point at nobody and are never masked.
    expect(results('auditor', CAMPAIGN_CLOSED_NO_RECIPIENTS.id).body).toMatchObject({ recipients: { value: 0, masked: false }, invited: { value: 0, masked: false }, donations: { value: 0, masked: false } });
    // Not launched: every total is zero, as of the day it was created.
    expect(results('auditor', CAMPAIGN_READY.id).body).toMatchObject({ status: 'READY', recipients: { value: 0, masked: false }, invited: { value: 0, masked: false }, updatedAt: CAMPAIGN_READY.createdAt });
    expect(codeOf(results('auditor', 'c1000000-0000-4000-8000-000000000999'))).toBe('campaign-not-found');
  });

  it('gives no audience between 1 and 4 to who reads the ledger, in every answer with a campaign', () => {
    const small = CAMPAIGN_CLOSED_NO_RECIPIENTS;
    const masked = { status: 'COUNTED', total: null, masked: true, countedAt: small.audience.countedAt };
    for (const role of ['auditor', 'administrator']) {
      const { call, one } = open(role);
      expect(one(small.id).audience, role).toEqual(masked);
      expect(items(call('GET', '?size=50')).find(({ id }) => id === small.id)?.audience, role).toEqual(masked);
      // From 5 on, and nobody, as they are.
      expect(one(CAMPAIGN_READY.id).audience, role).toEqual({ ...CAMPAIGN_READY.audience, masked: false });
      expect(one(CAMPAIGN_READY_EMPTY.id).audience, role).toEqual({ ...CAMPAIGN_READY_EMPTY.audience, masked: false });
    }
    expect(open('recruitment').one(small.id).audience).toEqual({ ...small.audience, masked: false });

    // What a write answers to the administrator follows the same rule; the launch still goes ahead.
    const few = open('administrator', { audience: 2 });
    const created = few.call('POST', '', { idempotencyKey: KEY, body: DRAFT }).body as Campaign;
    few.service.arrive();
    expect(few.one(created.id)).toMatchObject({ status: 'READY', audience: { total: null, masked: true } });
    expect(few.write('launch', few.one(created.id))).toMatchObject({ status: 202, body: { status: 'ACTIVE', audience: { total: null, masked: true } } });
  });

  it('applies the strictest rule to who has several roles', () => {
    const service = createCampaignsService();
    const read = (path: string, roles: string[]) => {
      const url = new URL(`http://gateway/api/v1/campaigns${path}`);
      return service.handle({ method: 'GET', path: url.pathname, query: url.searchParams }, roles).body;
    };
    for (const roles of [['recruitment', 'administrator'], ['recruitment', 'auditor'], ['auditor', 'recruitment', 'administrator']]) {
      expect(read(`/${CAMPAIGN_CLOSED_MANUAL.id}/results`, roles), roles.join()).toEqual(CAMPAIGN_RESULTS_MASKED);
      expect((read(`/${CAMPAIGN_CLOSED_NO_RECIPIENTS.id}`, roles) as Campaign).audience, roles.join()).toMatchObject({ total: null, masked: true });
    }
  });

  it('starts the totals of a campaign that was just launched with everybody pending', () => {
    const { write, call } = open();
    write('launch', CAMPAIGN_READY);

    expect(call('GET', `/${CAMPAIGN_READY.id}/results`).body).toMatchObject({
      status: 'ACTIVE', recipients: { value: 128 }, pending: { value: 128 }, invited: { value: 0 }, notSent: { value: 0 }, appointments: { value: 0 }, donations: { value: 0 }, updatedAt: CAMPAIGNS_NOW,
    });
  });

  it('changes under the feet of who reads: another person wrote first', () => {
    const { service, write, one } = open();
    service.touch(CAMPAIGN_READY.id);

    expect(codeOf(write('launch', CAMPAIGN_READY))).toBe('stale-campaign');
    expect(one(CAMPAIGN_READY.id).version).toBe(3);
  });

  it('says that the database is down, with the seconds to wait, and comes back', () => {
    const { service, call, one } = open();
    service.down(5);

    expect(call('GET', '')).toMatchObject({ status: 503, headers: { 'Retry-After': '5' }, body: { type: 'https://yawar.ec/problems/campaigns-unavailable' } });
    expect(call('POST', `/${CAMPAIGN_READY.id}/launch`, { ifMatch: '"2"' }).status).toBe(503);
    // The roles are checked at the gateway, before the service.
    expect(call('GET', '', {}, 'donor')).toEqual({ status: 403 });
    service.down(0);
    expect(call('GET', '').status).toBe(200);
    expect(one(CAMPAIGN_READY.id).status).toBe('READY');
  });

  it('is a fetch for the real client, and passes the other services on', async () => {
    const backend = createCampaignsBackend({ roles: ['recruitment'], next: async () => new Response('other'), intercept: ({ path }) => (path.endsWith('/templates') ? new Response(null, { status: 503 }) : undefined) });

    const read = await backend.fetch(`http://gateway/api/v1/campaigns/${CAMPAIGN_READY.id}`);
    expect(read.headers.get('ETag')).toBe('"2"');
    expect(read.headers.get('Content-Type')).toBe('application/json');
    expect(await read.text()).toBe(JSON.stringify(CAMPAIGN_READY));
    const refused = await backend.fetch(`http://gateway/api/v1/campaigns/${CAMPAIGN_READY.id}/launch`, { method: 'POST', headers: { 'If-Match': '"1"' } });
    expect([refused.status, refused.headers.get('Content-Type')]).toEqual([412, 'application/problem+json']);
    expect((await backend.fetch('http://gateway/api/v1/campaigns/templates')).status).toBe(503);
    expect(await (await backend.fetch('http://gateway/api/v1/donation-points')).text()).toBe('other');
    const created = await backend.fetch('http://gateway/api/v1/campaigns', { method: 'POST', headers: { 'Idempotency-Key': KEY }, body: JSON.stringify(DRAFT) });
    expect(created.status).toBe(201);
    expect(backend.log()).toEqual([`GET /${CAMPAIGN_READY.id}`, `POST /${CAMPAIGN_READY.id}/launch`, 'GET /templates', 'POST ']);
    expect(backend.calls.at(-1)).toMatchObject({ body: DRAFT, idempotencyKey: KEY });
  });
});
