import { describe, expect, it, vi } from 'vitest';
import { createApiClient, type ApiClient } from './api';
import {
  changeUnitState,
  discardUnit,
  etagOf,
  etagOfVersion,
  getStock,
  getStockSummary,
  getThresholds,
  getUnit,
  getUnitHistory,
  ifMatchOf,
  listUnits,
  quarantineUnit,
  releaseUnit,
  replaceThresholds,
} from './inventory';
import { BANK_QUITO, FRIDGE_ID, INVENTORY_THRESHOLDS, UNIT_AVAILABLE, UNIT_UNTYPED } from './testing/inventoryFixtures';

interface Sent {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

const fakeApi = () => {
  const request = vi.fn<(path: string, options?: Sent) => Promise<{ status: number; data: undefined }>>(() => Promise.resolve({ status: 200, data: undefined }));
  return { api: { request } as unknown as ApiClient, request };
};

describe('getStock and getStockSummary', () => {
  it('ask for the whole stock without a query when no filter is given', async () => {
    const { api, request } = fakeApi();
    const signal = new AbortController().signal;

    await getStock(api, { signal });
    await getStockSummary(api);

    expect(request.mock.calls).toEqual([
      ['/api/v1/stock', { signal }],
      ['/api/v1/stock/summary', { signal: undefined }],
    ]);
  });

  it('send the bank, the blood type and the component as the server filters them', async () => {
    const { api, request } = fakeApi();

    await getStock(api, { bankId: BANK_QUITO, bloodType: 'O_NEG', component: 'RBC' });
    await getStockSummary(api, { bankId: BANK_QUITO });

    expect(request.mock.calls.map(([path]) => path)).toEqual([
      `/api/v1/stock?bankId=${BANK_QUITO}&bloodType=O_NEG&component=RBC`,
      `/api/v1/stock/summary?bankId=${BANK_QUITO}`,
    ]);
  });

  it.each([[{ bloodType: 'O-' as never }], [{ component: 'RED_CELLS' as never }], [{ bankId: '' }]])('refuse %j before anything leaves the device', (filters) => {
    const { api, request } = fakeApi();

    expect(() => getStock(api, filters)).toThrow(RangeError);
    expect(request).not.toHaveBeenCalled();
  });
});

describe('getUnitHistory', () => {
  it('asks for the first page of 50 changes of a unit, in the order of the server (oldest first)', async () => {
    const { api, request } = fakeApi();
    const signal = new AbortController().signal;

    await getUnitHistory(api, UNIT_AVAILABLE.id, { signal });

    expect(request.mock.calls).toEqual([[`/api/v1/units/${UNIT_AVAILABLE.id}/history?page=0&size=50`, { signal }]]);
  });

  it('sends the page and the size asked for', async () => {
    const { api, request } = fakeApi();

    await getUnitHistory(api, UNIT_AVAILABLE.id, { page: 2, size: 10 });

    expect(request.mock.calls[0][0]).toBe(`/api/v1/units/${UNIT_AVAILABLE.id}/history?page=2&size=10`);
  });

  it.each([[{ page: -1 }], [{ page: 1.5 }], [{ page: 10_001 }], [{ size: 0 }], [{ size: 51 }]])('refuses %j before anything leaves the device', (options) => {
    const { api, request } = fakeApi();

    expect(() => getUnitHistory(api, UNIT_AVAILABLE.id, options)).toThrow(RangeError);
    expect(request).not.toHaveBeenCalled();
  });

  it('refuses an empty unit id', () => {
    const { api, request } = fakeApi();

    expect(() => getUnitHistory(api, '')).toThrow(RangeError);
    expect(request).not.toHaveBeenCalled();
  });
});

describe('listUnits', () => {
  it('asks for the first page of 20 by default, from page 0', async () => {
    const { api, request } = fakeApi();

    await listUnits(api);

    expect(request).toHaveBeenCalledWith('/api/v1/units?page=0&size=20', { signal: undefined });
  });

  it('sends every filter, and «expiring within 0 days» is sent as 0, not dropped', async () => {
    const { api, request } = fakeApi();

    await listUnits(api, { bloodType: 'A_POS', component: 'PLASMA', status: 'RESERVED', bankId: BANK_QUITO, expiringWithinDays: 0, page: 2, size: 50 });

    expect(request.mock.calls[0][0]).toBe(`/api/v1/units?bloodType=A_POS&component=PLASMA&status=RESERVED&bankId=${BANK_QUITO}&expiringWithinDays=0&page=2&size=50`);
  });

  it.each([
    [{ page: -1 }],
    [{ page: 10_001 }],
    [{ page: 1.5 }],
    [{ size: 0 }],
    [{ size: 51 }],
    [{ expiringWithinDays: -1 }],
    [{ expiringWithinDays: 366 }],
    [{ expiringWithinDays: 2.5 }],
    [{ status: 'EXPIRED' as never }],
  ])('refuses %j before anything leaves the device', (options) => {
    const { api, request } = fakeApi();

    expect(() => listUnits(api, options)).toThrow(RangeError);
    expect(request).not.toHaveBeenCalled();
  });
});

describe('getUnit', () => {
  it('reads one unit by id and refuses an empty id', async () => {
    const { api, request } = fakeApi();

    await getUnit(api, UNIT_AVAILABLE.id);

    expect(request).toHaveBeenCalledWith(`/api/v1/units/${UNIT_AVAILABLE.id}`, { signal: undefined });
    expect(() => getUnit(api, '')).toThrow('A unit is required');
  });
});

describe('If-Match', () => {
  it('accepts only the strong single form "<digits>", exactly as received', () => {
    expect(ifMatchOf('"3"')).toBe('"3"');
    for (const bad of [undefined, '', '3', '*', 'W/"3"', '"3", "4"', '"abc"']) expect(() => ifMatchOf(bad)).toThrow(RangeError);
  });

  it('builds the ETag of a version, and prefers the header of the response to the version of the body', () => {
    expect(etagOfVersion(4)).toBe('"4"');
    expect(() => etagOfVersion(-1)).toThrow(RangeError);
    expect(etagOf({ etag: '"7"', data: { version: 6 } })).toBe('"7"');
    expect(etagOf({ etag: undefined, data: { version: 6 } })).toBe('"6"');
  });
});

describe('the writes of a unit', () => {
  it('quarantines with a PATCH that carries only the status and the ETag of the last read', async () => {
    const { api, request } = fakeApi();

    await quarantineUnit(api, UNIT_AVAILABLE.id, '"3"');

    expect(request).toHaveBeenCalledWith(`/api/v1/units/${UNIT_AVAILABLE.id}/state`, {
      method: 'PATCH',
      body: { status: 'QUARANTINE' },
      headers: { 'If-Match': '"3"' },
    });
  });

  it('discards with the reason and the trimmed note, and leaves an empty note out', async () => {
    const { api, request } = fakeApi();

    await discardUnit(api, UNIT_AVAILABLE.id, 'DAMAGED', '  Bolsa rota  ', '"3"');
    await discardUnit(api, UNIT_AVAILABLE.id, 'OTHER', '   ', '"4"');
    await discardUnit(api, UNIT_AVAILABLE.id, 'CONTAMINATED', undefined, '"5"');

    expect(request.mock.calls.map(([, options]) => options?.body)).toEqual([
      { status: 'DISCARDED', reason: 'DAMAGED', note: 'Bolsa rota' },
      { status: 'DISCARDED', reason: 'OTHER' },
      { status: 'DISCARDED', reason: 'CONTAMINATED' },
    ]);
    expect(request.mock.calls.map(([, options]) => options?.headers)).toEqual([{ 'If-Match': '"3"' }, { 'If-Match': '"4"' }, { 'If-Match': '"5"' }]);
  });

  it.each([
    ['a discard without a reason', { status: 'DISCARDED' as const }],
    ['a discard with the reason of the expiry job', { status: 'DISCARDED' as const, reason: 'EXPIRED' as never }],
    ['a note longer than 200 characters', { status: 'DISCARDED' as const, reason: 'OTHER' as const, note: 'x'.repeat(201) }],
    ['a status staff may not set', { status: 'AVAILABLE' as never }],
  ])('refuses %s before anything leaves the device', (_label, body) => {
    const { api, request } = fakeApi();

    expect(() => changeUnitState(api, UNIT_AVAILABLE.id, body, '"3"')).toThrow(RangeError);
    expect(request).not.toHaveBeenCalled();
  });

  it('never writes without the ETag of the last read: that would be a 428', () => {
    const { api, request } = fakeApi();

    expect(() => quarantineUnit(api, UNIT_AVAILABLE.id, '')).toThrow(RangeError);
    expect(() => releaseUnit(api, UNIT_UNTYPED.id, {}, undefined as never)).toThrow(RangeError);
    expect(() => replaceThresholds(api, { defaultMinimum: 1, rules: [] }, '*')).toThrow(RangeError);
    expect(request).not.toHaveBeenCalled();
  });

  it('releases with the confirmed blood type and the fridge', async () => {
    const { api, request } = fakeApi();

    await releaseUnit(api, UNIT_UNTYPED.id, { bloodType: 'O_NEG', fridgeId: FRIDGE_ID }, '"1"');

    expect(request).toHaveBeenCalledWith(`/api/v1/units/${UNIT_UNTYPED.id}/release`, {
      method: 'POST',
      body: { bloodType: 'O_NEG', fridgeId: FRIDGE_ID },
      headers: { 'If-Match': '"1"' },
    });
  });

  it('sends {} when there is nothing to set: the body is mandatory', async () => {
    const { api, request } = fakeApi();

    await releaseUnit(api, UNIT_AVAILABLE.id, { bloodType: null, fridgeId: '' }, '"3"');

    expect(request.mock.calls[0][1]?.body).toEqual({});
  });

  it('refuses a blood type that is not one of the contract', () => {
    const { api, request } = fakeApi();

    expect(() => releaseUnit(api, UNIT_UNTYPED.id, { bloodType: 'O-' as never }, '"1"')).toThrow(RangeError);
    expect(request).not.toHaveBeenCalled();
  });
});

describe('the thresholds', () => {
  it('reads them, and replaces the WHOLE configuration with a PUT and the ETag', async () => {
    const { api, request } = fakeApi();

    await getThresholds(api);
    await replaceThresholds(api, { defaultMinimum: 5, rules: INVENTORY_THRESHOLDS.rules }, '"2"');

    expect(request.mock.calls[0]).toEqual(['/api/v1/thresholds', { signal: undefined }]);
    expect(request.mock.calls[1]).toEqual([
      '/api/v1/thresholds',
      {
        method: 'PUT',
        // A rule for every bank goes without `bankId` (null and absent mean the same; absent keeps the body small).
        body: { defaultMinimum: 5, rules: [{ bloodType: 'O_NEG', minimum: 10 }, { bankId: BANK_QUITO, bloodType: 'O_NEG', minimum: 15 }] },
        headers: { 'If-Match': '"2"' },
      },
    ]);
  });
});

describe('through the real API client', () => {
  const respond = (body: unknown, etag: string) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json', ETag: etag } });

  it('gives the ETag of the read, sends it back in If-Match and returns the NEW ETag of the write', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(respond(UNIT_AVAILABLE, '"3"'))
      .mockResolvedValueOnce(respond({ ...UNIT_AVAILABLE, status: 'QUARANTINE', version: 4 }, '"4"'));
    const api = createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch: fetchMock });

    const read = await getUnit(api, UNIT_AVAILABLE.id);
    const written = await quarantineUnit(api, UNIT_AVAILABLE.id, etagOf(read));

    expect(read.etag).toBe('"3"');
    const [url, init] = fetchMock.mock.calls[1];
    expect(String(url)).toBe(`http://gateway/api/v1/units/${UNIT_AVAILABLE.id}/state`);
    expect(init?.method).toBe('PATCH');
    expect(new Headers(init?.headers).get('If-Match')).toBe('"3"');
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
    expect(init?.body).toBe(JSON.stringify({ status: 'QUARANTINE' }));
    expect(etagOf(written)).toBe('"4"');
    expect(written.data.status).toBe('QUARANTINE');
  });
});
