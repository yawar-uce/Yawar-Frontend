import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from './api';
import {
  getFridge,
  getFridgeOverview,
  listFridgeExcursions,
  listFridgeReadings,
  listFridges,
  pointsOf,
} from './coldChain';
import { COLD_FROM_24H, COLD_FROM_6H, COLD_NOW, FRIDGE_RED, readingsPageOf } from './testing/coldChainFixtures';

const fakeApi = () => {
  const request = vi.fn<(path: string, options?: { signal?: AbortSignal }) => Promise<{ status: number; data: undefined }>>(() =>
    Promise.resolve({ status: 200, data: undefined }),
  );
  return { api: { request } as unknown as ApiClient, request };
};

const FROM = '2026-12-14T09:00:00Z';

describe('listFridges', () => {
  it('asks for the first page of 20 by default, without a status, and sends the signal', async () => {
    const { api, request } = fakeApi();
    const signal = new AbortController().signal;

    await listFridges(api, { signal });

    expect(request).toHaveBeenCalledWith('/api/v1/fridges?page=0&size=20', { signal });
  });

  it('filters by status on the server', async () => {
    const { api, request } = fakeApi();

    await listFridges(api, { status: 'EXCURSION', page: 3, size: 50 });

    expect(request).toHaveBeenCalledWith('/api/v1/fridges?status=EXCURSION&page=3&size=50', { signal: undefined });
  });

  it.each([
    [{ page: -1 }],
    [{ page: 10_001 }],
    [{ size: 0 }],
    [{ size: 51 }],
    [{ page: 1.5 }],
    [{ status: 'OK' as never }],
  ])('refuses %j before anything leaves the device', (options) => {
    const { api, request } = fakeApi();

    expect(() => listFridges(api, options)).toThrow(RangeError);
    expect(request).not.toHaveBeenCalled();
  });
});

describe('getFridgeOverview and getFridge', () => {
  it('read the summary and one fridge by id', async () => {
    const { api, request } = fakeApi();

    await getFridgeOverview(api);
    await getFridge(api, FRIDGE_RED.id);

    expect(request.mock.calls.map(([path]) => path)).toEqual(['/api/v1/fridges/summary', `/api/v1/fridges/${FRIDGE_RED.id}`]);
  });

  it('refuses an empty id', () => {
    const { api, request } = fakeApi();

    expect(() => getFridge(api, '')).toThrow('A refrigerator is required');
    expect(request).not.toHaveBeenCalled();
  });
});

describe('listFridgeExcursions', () => {
  it('puts the id in the path and sends only what the caller gave: no `to` from the clock of the device', async () => {
    const { api, request } = fakeApi();

    await listFridgeExcursions(api, FRIDGE_RED.id, { from: new Date(FROM), status: 'CLOSED' });

    expect(request).toHaveBeenCalledWith(
      `/api/v1/fridges/${FRIDGE_RED.id}/excursions?from=2026-12-14T09%3A00%3A00.000Z&status=CLOSED&page=0&size=20`,
      { signal: undefined },
    );
  });

  it('refuses a reversed period, one over 366 days, a date that is not one and a status that is not documented', () => {
    const { api, request } = fakeApi();

    expect(() => listFridgeExcursions(api, FRIDGE_RED.id, { from: COLD_NOW, to: FROM })).toThrow('before');
    expect(() => listFridgeExcursions(api, FRIDGE_RED.id, { from: '2025-12-12T00:00:00Z', to: COLD_NOW })).toThrow('366');
    expect(() => listFridgeExcursions(api, FRIDGE_RED.id, { from: 'ayer' })).toThrow('instant');
    expect(() => listFridgeExcursions(api, FRIDGE_RED.id, { status: 'ABIERTA' as never })).toThrow(RangeError);
    expect(request).not.toHaveBeenCalled();
  });
});

describe('listFridgeReadings', () => {
  it('asks for 50 raw readings by default and sends the resolution only when given', async () => {
    const { api, request } = fakeApi();

    await listFridgeReadings(api, FRIDGE_RED.id, { from: FROM });
    await listFridgeReadings(api, FRIDGE_RED.id, { from: FROM, resolution: '5min', page: 2 });

    expect(request.mock.calls.map(([path]) => path)).toEqual([
      `/api/v1/fridges/${FRIDGE_RED.id}/readings?from=2026-12-14T09%3A00%3A00.000Z&page=0&size=50`,
      `/api/v1/fridges/${FRIDGE_RED.id}/readings?from=2026-12-14T09%3A00%3A00.000Z&resolution=5min&page=2&size=50`,
    ]);
  });

  it('bounds the period by the resolution: 24 hours raw, 31 days in buckets, exactly the limit is accepted', async () => {
    const { api, request } = fakeApi();

    await listFridgeReadings(api, FRIDGE_RED.id, { from: '2026-12-13T15:00:00Z', to: COLD_NOW });
    await listFridgeReadings(api, FRIDGE_RED.id, { from: '2026-11-13T15:00:00Z', to: COLD_NOW, resolution: '5min' });

    expect(request).toHaveBeenCalledTimes(2);
    expect(() => listFridgeReadings(api, FRIDGE_RED.id, { from: '2026-12-13T14:59:59Z', to: COLD_NOW })).toThrow('24 hours');
    expect(() => listFridgeReadings(api, FRIDGE_RED.id, { from: '2026-11-13T14:59:59Z', to: COLD_NOW, resolution: '5min' })).toThrow('31 days');
    expect(() => listFridgeReadings(api, FRIDGE_RED.id, { from: COLD_NOW, to: COLD_NOW })).toThrow('before');
    expect(() => listFridgeReadings(api, FRIDGE_RED.id, { resolution: '1h' as never })).toThrow(RangeError);
    expect(() => listFridgeReadings(api, FRIDGE_RED.id, { size: 500 })).toThrow('1 to 50');
    expect(request).toHaveBeenCalledTimes(2);
  });
});

describe('pointsOf', () => {
  it('reads raw readings as points with min = max = avg and buckets as they are', () => {
    const raw = readingsPageOf(FRIDGE_RED.id, { from: COLD_FROM_6H, size: 2 });
    const buckets = readingsPageOf(FRIDGE_RED.id, { from: COLD_FROM_24H, resolution: '5min', size: 2 });

    expect(pointsOf(raw)[0]).toEqual({ at: raw.readings![0].measuredAt, min: raw.readings![0].temperature, max: raw.readings![0].temperature, avg: raw.readings![0].temperature });
    expect(pointsOf(buckets)[0]).toEqual({ at: buckets.buckets![0].bucket, min: buckets.buckets![0].min, max: buckets.buckets![0].max, avg: buckets.buckets![0].avg });
  });

  it('gives no points for a page without the member its resolution should have', () => {
    expect(pointsOf({ ...readingsPageOf(FRIDGE_RED.id), readings: undefined })).toEqual([]);
    expect(pointsOf({ ...readingsPageOf(FRIDGE_RED.id, { resolution: '5min' }), buckets: undefined })).toEqual([]);
  });
});
