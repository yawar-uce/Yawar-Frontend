import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient, type ApiClient } from './api';
import { exportEvents, getUnitChain, listEvents, searchUnits, verifyLedger } from './traceability';
import { canSeeDonor, LEDGER_ROLES, TRACE_ROLES } from './traceabilityAccess';
import { CHAIN_DELIVERED, INTEGRITY_BROKEN, INTEGRITY_PARTIAL, INTEGRITY_VALID, tracePageOf } from './testing/traceabilityFixtures';

/** A real client over a `fetch` that answers the bodies in order and remembers the addresses. */
function clientOf(...bodies: unknown[]) {
  const urls: string[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    urls.push(String(input).replace('http://gateway/api/v1/traceability', ''));
    const body = bodies.length > 1 ? bodies.shift() : bodies[0];
    return body instanceof Response ? body : Response.json(body);
  });
  return { api: createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch }), urls };
}

describe('searchUnits', () => {
  it('asks for the first page of 20 without filters', async () => {
    const { api, urls } = clientOf(tracePageOf([]));

    expect((await searchUnits(api)).data.items).toEqual([]);
    expect(urls).toEqual(['/units?page=0&size=20']);
  });

  it('sends only the filters that are set', async () => {
    const { api, urls } = clientOf(tracePageOf([]));

    await searchUnits(api, { donationId: 'd-1', unitId: '', requestId: undefined, page: 2, size: 5 });
    await searchUnits(api, { donorId: 'x-1' });

    expect(urls).toEqual(['/units?donationId=d-1&page=2&size=5', '/units?donorId=x-1&page=0&size=20']);
  });

  it.each([{ page: -1 }, { page: 1.5 }, { page: 10_001 }, { size: 0 }, { size: 51 }])('refuses %o before anything leaves the device', (page) => {
    const { api, urls } = clientOf({});

    expect(() => searchUnits(api, page)).toThrow(RangeError);
    expect(urls).toEqual([]);
  });
});

describe('getUnitChain', () => {
  it('reads one unit, with its id encoded', async () => {
    const { api, urls } = clientOf(CHAIN_DELIVERED);

    expect((await getUnitChain(api, 'a/b')).data).toEqual(CHAIN_DELIVERED);
    expect(urls).toEqual(['/units/a%2Fb']);
  });

  it('refuses an empty id, which would be the list', () => {
    expect(() => getUnitChain(clientOf({}).api, '')).toThrow(RangeError);
  });
});

describe('listEvents', () => {
  it('sends the type, the aggregate and the dates', async () => {
    const { api, urls } = clientOf(tracePageOf([]));

    await listEvents(api, { eventType: 'inventory.unit.discarded', aggregateId: 'u-1', from: '2026-12-01', to: '2026-12-14', page: 1 });

    expect(urls).toEqual(['/events?eventType=inventory.unit.discarded&aggregateId=u-1&from=2026-12-01&to=2026-12-14&page=1&size=20']);
  });
});

describe('verifyLedger', () => {
  it('answers the only call of a short ledger', async () => {
    const { api, urls } = clientOf(INTEGRITY_VALID);

    expect(await verifyLedger(api)).toEqual(INTEGRITY_VALID);
    expect(urls).toEqual(['/integrity?fromPosition=1']);
  });

  it('goes on from nextPosition until the end and adds up the rows', async () => {
    const { api, urls } = clientOf(INTEGRITY_PARTIAL, { ...INTEGRITY_VALID, checkedRows: 41 });

    expect(await verifyLedger(api)).toEqual({ ...INTEGRITY_VALID, checkedRows: 141 });
    expect(urls).toEqual(['/integrity?fromPosition=1', '/integrity?fromPosition=101']);
  });

  it('stops at the first broken position', async () => {
    const { api, urls } = clientOf(INTEGRITY_PARTIAL, { ...INTEGRITY_BROKEN, checkedRows: 31 });

    expect(await verifyLedger(api)).toMatchObject({ valid: false, firstBrokenPosition: 132, checkedRows: 131 });
    expect(urls).toHaveLength(2);
  });

  it('stops there even when the service says that rows are left', async () => {
    const { api, urls } = clientOf({ ...INTEGRITY_BROKEN, finished: false, nextPosition: 201 });

    expect(await verifyLedger(api)).toMatchObject({ valid: false, firstBrokenPosition: 132 });
    expect(urls).toHaveLength(1);
  });

  it.each([null, 1])('does not loop for ever when the service does not move on (nextPosition %s): the check stays unfinished', async (nextPosition) => {
    const { api, urls } = clientOf({ ...INTEGRITY_PARTIAL, nextPosition });

    expect(await verifyLedger(api)).toMatchObject({ valid: true, finished: false });
    expect(urls).toHaveLength(1);
  });

  it('fails when a call fails: half a check is never a result', async () => {
    const { api } = clientOf(INTEGRITY_PARTIAL, new Response(null, { status: 503 }));

    await expect(verifyLedger(api)).rejects.toThrow(ApiError);
  });
});

describe('a read that nobody waits for any more', () => {
  it.each([
    ['searchUnits', (api: ApiClient, signal: AbortSignal) => searchUnits(api, {}, signal)],
    ['getUnitChain', (api: ApiClient, signal: AbortSignal) => getUnitChain(api, 'u-1', signal)],
    ['listEvents', (api: ApiClient, signal: AbortSignal) => listEvents(api, {}, signal)],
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

describe('exportEvents', () => {
  it('downloads the CSV with the filters and the name of the server', async () => {
    const { api, urls } = clientOf(new Response('"position"', { headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="yawar-events.csv"' } }));

    const file = await exportEvents(api, { eventType: 'inventory.unit.discarded', from: '2026-12-01', to: '2026-12-14' });

    expect(urls).toEqual(['/events/export?eventType=inventory.unit.discarded&from=2026-12-01&to=2026-12-14']);
    expect(file.fileName).toBe('yawar-events.csv');
    expect(await file.blob.text()).toBe('"position"');
  });

  it('names the file itself when the server header cannot be read', async () => {
    const { api } = clientOf(new Response('', { headers: { 'Content-Type': 'text/csv' } }));

    expect((await exportEvents(api, { from: '2026-12-01', to: '2026-12-14' })).fileName).toBe('yawar-events-2026-12-01-2026-12-14.csv');
  });
});

describe('roles', () => {
  it('lets logistics, administrator and auditor follow a unit', () => {
    expect(TRACE_ROLES).toEqual(['logistics', 'administrator', 'auditor']);
  });

  it('keeps the ledger and the donor for administrator and auditor', () => {
    expect(LEDGER_ROLES).toEqual(['administrator', 'auditor']);
    expect(['donor', 'recruitment', 'logistics', 'hospital', 'administrator', 'auditor'].filter((role) => canSeeDonor([role]))).toEqual(['administrator', 'auditor']);
    // Several roles: the widest one counts.
    expect(canSeeDonor(['logistics', 'auditor'])).toBe(true);
    expect(canSeeDonor([])).toBe(false);
  });
});
