import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient, type ApiClient } from './api';
import {
  cancelCampaign, closeCampaign, countAudience, createCampaign, getCampaign, getCampaignResults, launchCampaign, listCampaigns, listTemplates, updateCampaign, type Campaign,
} from './campaigns';
import { canManageCampaigns, CAMPAIGN_READ_ROLES, CAMPAIGN_WRITE_ROLES } from './campaignsAccess';
import { ROLES } from './roles';

const ID = '3f6c1d2e-8a4b-4c5d-9e6f-0a1b2c3d4e5f';
const POINT = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const KEY = '0f8fad5b-d9cb-469f-a165-70867728950e';
const CAMPAIGN = { id: ID, status: 'READY', version: 2 } as Campaign;

interface Sent {
  call: string;
  body?: unknown;
  ifMatch: string | null;
  key: string | null;
}

/** A real client over a `fetch` that answers the bodies in order and remembers what was sent. */
function clientOf(...bodies: unknown[]) {
  const sent: Sent[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    sent.push({
      call: `${init?.method ?? 'GET'} ${String(input).replace('http://gateway/api/v1/campaigns', '')}`,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      ifMatch: headers.get('If-Match'),
      key: headers.get('Idempotency-Key'),
    });
    const body = bodies.length > 1 ? bodies.shift() : bodies[0];
    return body instanceof Response ? body : Response.json(body);
  });
  return { api: createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch }), sent, calls: () => sent.map(({ call }) => call) };
}
const page = { items: [], page: 0, size: 20, totalItems: 0, totalPages: 0 };

describe('listCampaigns', () => {
  it('asks for the first page of 20 without filters', async () => {
    const { api, calls } = clientOf(page);

    expect((await listCampaigns(api)).data).toEqual(page);
    expect(calls()).toEqual(['GET ?page=0&size=20']);
  });

  it('sends only the filters that are set', async () => {
    const { api, calls } = clientOf(page);

    await listCampaigns(api, { status: 'ACTIVE', bloodType: 'O_NEG', pointId: POINT, page: 2, size: 5 });
    await listCampaigns(api, { status: undefined, pointId: '' });

    expect(calls()).toEqual([`GET ?status=ACTIVE&bloodType=O_NEG&pointId=${POINT}&page=2&size=5`, 'GET ?page=0&size=20']);
  });

  it.each([{ page: -1 }, { page: 1.5 }, { page: 10_001 }, { size: 0 }, { size: 51 }])('refuses %o before anything leaves the device', (wrong) => {
    const { api, calls } = clientOf(page);

    expect(() => listCampaigns(api, wrong)).toThrow(RangeError);
    expect(calls()).toEqual([]);
  });
});

describe('the reads of one campaign', () => {
  it('reads a campaign with its ETag, the id encoded', async () => {
    const { api, calls } = clientOf(new Response(JSON.stringify(CAMPAIGN), { headers: { 'Content-Type': 'application/json', ETag: '"2"' } }));

    const read = await getCampaign(api, 'a/b');

    expect(read.data).toEqual(CAMPAIGN);
    expect(read.etag).toBe('"2"');
    expect(calls()).toEqual(['GET /a%2Fb']);
  });

  it('reads its results', async () => {
    const { api, calls } = clientOf({ campaignId: ID });

    expect((await getCampaignResults(api, ID)).data).toEqual({ campaignId: ID });
    expect(calls()).toEqual([`GET /${ID}/results`]);
  });

  it('reads the templates', async () => {
    const { api, calls } = clientOf({ items: [{ id: 'URGENT_NEED' }] });

    expect((await listTemplates(api)).data).toEqual({ items: [{ id: 'URGENT_NEED' }] });
    expect(calls()).toEqual(['GET /templates']);
  });

  it.each([
    ['getCampaign', (api: ApiClient) => getCampaign(api, '')],
    ['getCampaignResults', (api: ApiClient) => getCampaignResults(api, '')],
    ['countAudience', (api: ApiClient) => countAudience(api, '')],
  ])('%s refuses an empty id, which would be another operation', (_name, read) => {
    const { api, calls } = clientOf({});

    expect(() => read(api)).toThrow(RangeError);
    expect(calls()).toEqual([]);
  });
});

describe('createCampaign', () => {
  it('sends the blood type, the point, the template and the days with the key of the intent', async () => {
    const { api, sent } = clientOf(new Response(JSON.stringify(CAMPAIGN), { status: 201, headers: { 'Content-Type': 'application/json', ETag: '"1"' } }));

    const created = await createCampaign(api, { bloodType: 'O_NEG', pointId: POINT, templateId: 'URGENT_NEED', durationDays: 21 }, KEY);

    expect(created.status).toBe(201);
    expect(sent).toEqual([{ call: 'POST ', body: { bloodType: 'O_NEG', pointId: POINT, templateId: 'URGENT_NEED', durationDays: 21 }, ifMatch: null, key: KEY }]);
  });

  it('says «every point» with a null, and leaves the days to the service when they are not chosen', async () => {
    const { api, sent } = clientOf(CAMPAIGN);

    await createCampaign(api, { bloodType: 'A_POS', templateId: 'URGENT_NEED' }, KEY);

    expect(sent.map(({ body }) => body)).toEqual([{ bloodType: 'A_POS', pointId: null, templateId: 'URGENT_NEED' }]);
  });

  it('never sends a member that is not of the contract, whatever the caller holds', async () => {
    const { api, sent } = clientOf(CAMPAIGN);

    await createCampaign(api, { bloodType: 'A_POS', templateId: 'URGENT_NEED', message: 'texto libre', donorId: 'x' } as never, KEY);

    expect(sent.map(({ body }) => Object.keys(body as object))).toEqual([['bloodType', 'pointId', 'templateId']]);
  });

  it.each(['', 'short', 'with spaces in it'])('refuses the key «%s» before anything leaves the device', (key) => {
    const { api, calls } = clientOf(CAMPAIGN);

    expect(() => createCampaign(api, { bloodType: 'A_POS', templateId: 'URGENT_NEED' }, key)).toThrow(RangeError);
    expect(calls()).toEqual([]);
  });
});

describe('the writes of one campaign', () => {
  const read = { etag: '"2"', data: CAMPAIGN };

  it('changes a campaign with the ETag it read', async () => {
    const { api, sent } = clientOf(CAMPAIGN);

    await updateCampaign(api, { bloodType: 'B_NEG', pointId: null, templateId: 'URGENT_NEED', durationDays: 7 }, read);

    expect(sent).toEqual([{ call: `PUT /${ID}`, body: { bloodType: 'B_NEG', pointId: null, templateId: 'URGENT_NEED', durationDays: 7 }, ifMatch: '"2"', key: null }]);
  });

  it.each([
    ['launch', launchCampaign],
    ['cancel', cancelCampaign],
    ['close', closeCampaign],
  ])('%s sends no body and the ETag of the read in If-Match', async (action, write) => {
    const { api, sent } = clientOf(new Response(JSON.stringify(CAMPAIGN), { status: action === 'launch' ? 202 : 200, headers: { 'Content-Type': 'application/json', ETag: '"3"' } }));

    const answer = await write(api, read);

    expect(answer.etag).toBe('"3"');
    expect(sent).toEqual([{ call: `POST /${ID}/${action}`, body: undefined, ifMatch: '"2"', key: null }]);
  });

  it('builds the ETag from the version when the browser hides the header', async () => {
    const { api, sent } = clientOf(CAMPAIGN);

    await launchCampaign(api, { data: { ...CAMPAIGN, version: 7 } });

    expect(sent.map(({ ifMatch }) => ifMatch)).toEqual(['"7"']);
  });

  it('asks for the count again without If-Match: the contract has none there', async () => {
    const { api, sent } = clientOf(new Response(JSON.stringify(CAMPAIGN), { status: 202, headers: { 'Content-Type': 'application/json' } }));

    expect((await countAudience(api, ID)).status).toBe(202);
    expect(sent).toEqual([{ call: `POST /${ID}/audience`, body: undefined, ifMatch: null, key: null }]);
  });

  it('gives the problem of a refused launch to the caller', async () => {
    const stale = { type: 'https://yawar.ec/problems/stale-campaign', title: 'La campaña cambió', status: 412, detail: 'La campaña cambió mientras la veías. Vuelve a cargarla e intenta de nuevo.' };
    const { api } = clientOf(new Response(JSON.stringify(stale), { status: 412, headers: { 'Content-Type': 'application/problem+json' } }));

    await expect(launchCampaign(api, read)).rejects.toMatchObject({ status: 412, problem: stale });
    await expect(launchCampaign(api, read)).rejects.toBeInstanceOf(ApiError);
  });
});

describe('a read that nobody waits for any more', () => {
  it.each([
    ['listCampaigns', (api: ApiClient, signal: AbortSignal) => listCampaigns(api, {}, signal)],
    ['getCampaign', (api: ApiClient, signal: AbortSignal) => getCampaign(api, ID, signal)],
    ['getCampaignResults', (api: ApiClient, signal: AbortSignal) => getCampaignResults(api, ID, signal)],
    ['listTemplates', (api: ApiClient, signal: AbortSignal) => listTemplates(api, signal)],
  ])('%s is cancelled with its signal', async (_name, read) => {
    let sent: AbortSignal | null | undefined;
    const fetch = (_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>(() => void (sent = init?.signal));
    const abort = new AbortController();
    void read(createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch }), abort.signal);
    await vi.waitFor(() => expect(sent).toBeDefined());
    expect(sent!.aborted).toBe(false);

    abort.abort();

    expect(sent!.aborted).toBe(true);
  });
});

describe('roles', () => {
  it('lets recruitment, administrator and auditor read', () => {
    expect(CAMPAIGN_READ_ROLES).toEqual(['recruitment', 'administrator', 'auditor']);
  });

  it('lets only recruitment and administrator write: the auditor reads', () => {
    expect(CAMPAIGN_WRITE_ROLES).toEqual(['recruitment', 'administrator']);
    expect(ROLES.filter((role) => canManageCampaigns([role]))).toEqual(['recruitment', 'administrator']);
    // Several roles: the widest one counts.
    expect(canManageCampaigns(['auditor', 'recruitment'])).toBe(true);
    expect(canManageCampaigns([])).toBe(false);
  });
});
