import { describe, expect, it, vi } from 'vitest';
import type { ApiClient, ApiResponse } from './api';
import {
  collectReadings,
  DEFAULT_MAX_READING_PAGES,
  getFridge,
  getFridgeOverview,
  listFridgeExcursions,
  listFridgeReadings,
  listFridges,
  pointsOf,
  type ReadingsPage,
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

/** An API that serves the readings of the fixtures and records the pages asked, the overlap of the requests and the signal. */
function readingsApi({ serve = readingsPageOf, delay = 0 }: { serve?: typeof readingsPageOf; delay?: number } = {}) {
  const pages: number[] = [];
  let inFlight = 0;
  let peak = 0;
  const signals: Array<AbortSignal | undefined> = [];
  const request = vi.fn(async (path: string, options?: { signal?: AbortSignal }): Promise<ApiResponse<ReadingsPage>> => {
    signals.push(options?.signal);
    const url = new URL(path, 'http://gateway');
    const page = Number(url.searchParams.get('page'));
    pages.push(page);
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    await new Promise((resolve) => setTimeout(resolve, delay));
    inFlight -= 1;
    const data = serve(FRIDGE_RED.id, {
      from: url.searchParams.get('from') ?? undefined,
      to: url.searchParams.get('to') ?? undefined,
      resolution: (url.searchParams.get('resolution') as 'raw' | '5min' | null) ?? undefined,
      page,
      size: Number(url.searchParams.get('size')),
    });
    return { status: 200, data, serverTime: page === 0 ? COLD_NOW : undefined };
  });
  return { api: { request } as unknown as ApiClient, request, pages, signals, peak: () => peak };
}

describe('collectReadings', () => {
  it('assembles the 340 raw readings of 6 hours from 7 pages, oldest first, one per instant', async () => {
    const { api, pages } = readingsApi();

    const result = await collectReadings(api, FRIDGE_RED.id, { from: COLD_FROM_6H, resolution: 'raw' });

    expect(result).toMatchObject({ total: 340, pagesRead: 7, pagesTotal: 7, complete: true });
    expect(result.points).toHaveLength(340);
    expect(result.points[0].at).toBe(COLD_FROM_6H);
    expect(result.points.at(-1)?.at).toBe('2026-12-14T14:59:00.000Z');
    expect(result.points.map((point) => Date.parse(point.at))).toEqual([...result.points.map((point) => Date.parse(point.at))].sort((a, b) => a - b));
    expect(new Set(pages)).toEqual(new Set([0, 1, 2, 3, 4, 5, 6]));
    expect(result.serverTime).toBe(COLD_NOW);
  });

  it('assembles the buckets of 24 hours from 6 pages', async () => {
    const { api } = readingsApi();

    const result = await collectReadings(api, FRIDGE_RED.id, { from: COLD_FROM_24H, resolution: '5min' });

    expect(result).toMatchObject({ pagesRead: 6, pagesTotal: 6, complete: true });
    expect(result.points).toHaveLength(readingsPageOf(FRIDGE_RED.id, { from: COLD_FROM_24H, resolution: '5min' }).total);
  });

  it('reads the first page alone, then the rest newest first, with at most two requests in flight', async () => {
    const { api, pages, peak } = readingsApi({ delay: 5 });

    await collectReadings(api, FRIDGE_RED.id, { from: COLD_FROM_6H });

    expect(pages[0]).toBe(0);
    expect(pages.slice(1, 3).sort()).toEqual([5, 6]);
    expect(peak()).toBe(2);
  });

  it('reads one page at a time when asked to', async () => {
    const { api, peak } = readingsApi({ delay: 5 });

    await collectReadings(api, FRIDGE_RED.id, { from: COLD_FROM_6H, concurrency: 1 });

    expect(peak()).toBe(1);
  });

  it('stops at the hard bound, keeps the most recent part and says what is missing', async () => {
    const { api, pages } = readingsApi();
    const progress: Array<[number, number]> = [];

    const result = await collectReadings(api, FRIDGE_RED.id, { from: COLD_FROM_6H, maxPages: 3, onProgress: (read, total) => progress.push([read, total]) });

    expect(pages).toHaveLength(3);
    expect(new Set(pages)).toEqual(new Set([0, 5, 6]));
    expect(result).toMatchObject({ complete: false, pagesRead: 3, pagesTotal: 7 });
    expect(result.points.at(-1)?.at).toBe('2026-12-14T14:59:00.000Z');
    expect(result.missingBefore).toBe(result.points[0].at);
    expect(result.points.length).toBeLessThan(340);
    expect(progress.at(-1)).toEqual([3, 7]);
    expect(DEFAULT_MAX_READING_PAGES).toBe(12);
  });

  it('never asks for more pages than the bound, whatever the total says', async () => {
    const { api, request } = readingsApi({ serve: (id, query) => ({ ...readingsPageOf(id, query), total: 100_000 }) });

    const result = await collectReadings(api, FRIDGE_RED.id, { from: COLD_FROM_6H });

    expect(request).toHaveBeenCalledTimes(DEFAULT_MAX_READING_PAGES);
    expect(result.complete).toBe(false);
  });

  it('reads one page when the period fits, and none of the rest', async () => {
    const { api, pages } = readingsApi();

    const result = await collectReadings(api, FRIDGE_RED.id, { from: '2026-12-14T14:30:00Z' });

    expect(pages).toEqual([0]);
    expect(result).toMatchObject({ complete: true, pagesRead: 1, pagesTotal: 1, total: 30 });
  });

  it('reads the pages the server appended while it was reading, newest first, inside the bound', async () => {
    let calls = 0;
    const { api, pages } = readingsApi({
      serve: (id, query) => {
        calls += 1;
        // After the first answer the server has appended readings: the period now has 8 pages instead of 7.
        const page = readingsPageOf(id, query);
        return calls === 1 ? page : { ...page, total: 400 };
      },
    });

    const result = await collectReadings(api, FRIDGE_RED.id, { from: COLD_FROM_6H });

    expect(pages).toContain(7);
    expect(result.pagesTotal).toBe(8);
  });

  it('drops a point whose instant or temperature is not usable, and merges an instant that two pages share', async () => {
    const { api } = readingsApi({
      serve: (id, query) => {
        const page = readingsPageOf(id, { ...query, size: 3 });
        return {
          ...page,
          total: 3,
          readings: [
            { measuredAt: '2026-12-14T14:00:00Z', temperature: 4 },
            { measuredAt: '2026-12-14T14:00:00Z', temperature: 4.5 },
            { measuredAt: 'ayer', temperature: 4 },
            { measuredAt: '2026-12-14T14:01:00Z', temperature: Number.NaN },
            { measuredAt: '2026-12-14T14:02:00Z', temperature: 5 },
          ],
        };
      },
    });

    const result = await collectReadings(api, FRIDGE_RED.id, { from: '2026-12-14T13:00:00Z' });

    expect(result.points.map((point) => [point.at, point.avg])).toEqual([
      ['2026-12-14T14:00:00Z', 4.5],
      ['2026-12-14T14:02:00Z', 5],
    ]);
  });

  it('throws what the failing request threw and refuses a bound under 1', async () => {
    const failing = { request: vi.fn().mockRejectedValue(new Error('down')) } as unknown as ApiClient;

    await expect(collectReadings(failing, FRIDGE_RED.id, { from: FROM })).rejects.toThrow('down');
    await expect(collectReadings(failing, FRIDGE_RED.id, { from: FROM, maxPages: 0 })).rejects.toThrow(RangeError);
  });

  it('sends the signal of the caller with every page', async () => {
    const { api, signals } = readingsApi();
    const signal = new AbortController().signal;

    await collectReadings(api, FRIDGE_RED.id, { from: COLD_FROM_6H, signal });

    expect(signals).toHaveLength(7);
    expect(signals.every((sent) => sent === signal)).toBe(true);
  });
});
