import { describe, expect, it, vi } from 'vitest';
import { ApiError, type ApiClient, type ApiResponse } from './api';
import type { ReadingsPage } from './coldChain';
import { collectReadings, DEFAULT_MAX_READING_PAGES, RATE_LIMIT_WAIT_MAX_SECONDS } from './coldChainReadings';
import { COLD_FROM_24H, COLD_FROM_6H, COLD_NOW, FRIDGE_RED, readingsPageOf, type ReadingsQuery } from './testing/coldChainFixtures';

const FROM = '2026-12-14T09:00:00Z';

/** A sensor that reports every 10 seconds: 6 hours are 2,160 readings, which is 44 pages of 50. */
const everyTenSeconds =
  (total: number) =>
  (id: string, { page = 0, size = 50 }: ReadingsQuery = {}): ReadingsPage => {
    const start = Date.parse(COLD_NOW) - total * 10_000;
    const count = Math.min(size, Math.max(0, total - page * size));
    const readings = Array.from({ length: count }, (_, index) => ({ measuredAt: new Date(start + (page * size + index) * 10_000).toISOString(), temperature: 4 }));
    return { fridgeId: id, from: new Date(start).toISOString(), to: COLD_NOW, resolution: 'raw', page, size, total, readings };
  };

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

const instants = (points: ReadonlyArray<{ at: string }>) => points.map((point) => Date.parse(point.at));

describe('collectReadings', () => {
  it('assembles the 340 raw readings of 6 hours from 7 pages, oldest first, one per instant', async () => {
    const { api, pages } = readingsApi();

    const result = await collectReadings(api, FRIDGE_RED.id, { from: COLD_FROM_6H, resolution: 'raw' });

    expect(result).toMatchObject({ total: 340, pagesRead: 7, pagesTotal: 7, complete: true });
    expect(result.missingBefore).toBeUndefined();
    expect(result.points).toHaveLength(340);
    expect(result.points[0].at).toBe(COLD_FROM_6H);
    expect(result.points.at(-1)?.at).toBe('2026-12-14T14:59:00.000Z');
    expect(instants(result.points)).toEqual([...instants(result.points)].sort((a, b) => a - b));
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

  describe('when the bound cuts the reading', () => {
    it('keeps the newest contiguous pages and drops page 0, so «missing before» is true', async () => {
      const { api, pages } = readingsApi();
      const progress: Array<[number, number]> = [];

      const result = await collectReadings(api, FRIDGE_RED.id, { from: COLD_FROM_6H, maxPages: 3, onProgress: (read, total) => progress.push([read, total]) });

      // Page 0 is read to learn the total; the two newest pages are what is kept.
      expect(pages).toHaveLength(3);
      expect(new Set(pages)).toEqual(new Set([0, 5, 6]));
      expect(result).toMatchObject({ complete: false, pagesRead: 2, pagesTotal: 7, total: 340 });
      expect(result.points).toHaveLength(90);
      // Nothing of page 0 is kept: the first kept reading is the first of page 5.
      expect(result.points[0].at).toBe(readingsPageOf(FRIDGE_RED.id, { from: COLD_FROM_6H, page: 5 }).readings![0].measuredAt);
      expect(result.points.some((point) => point.at === COLD_FROM_6H)).toBe(false);
      expect(result.points.at(-1)?.at).toBe('2026-12-14T14:59:00.000Z');
      expect(result.missingBefore).toBe(result.points[0].at);
      // No hole inside what is kept: every step is the minute of the sensor, so a gap can only be a silence.
      const times = instants(result.points);
      expect(new Set(times.slice(1).map((time, index) => time - times[index]))).toEqual(new Set([60_000]));
      expect(progress.at(-1)).toEqual([3, 3]);
      expect(DEFAULT_MAX_READING_PAGES).toBe(12);
    });

    it('never asks for more requests than the bound, whatever the total says', async () => {
      const { api, request, pages } = readingsApi({ serve: (id, query) => ({ ...readingsPageOf(id, query), total: 100_000 }) });

      const result = await collectReadings(api, FRIDGE_RED.id, { from: COLD_FROM_6H });

      expect(request).toHaveBeenCalledTimes(DEFAULT_MAX_READING_PAGES);
      expect(pages.filter((page) => page === 0)).toHaveLength(1);
      expect(result.complete).toBe(false);
      expect(result.pagesRead).toBe(DEFAULT_MAX_READING_PAGES - 1);
    });

    it('reads a sensor of 10 seconds (44 pages) as its newest 11 pages: 510 readings with no hole, and says what is missing', async () => {
      const { api, pages } = readingsApi({ serve: everyTenSeconds(2160) });

      const result = await collectReadings(api, FRIDGE_RED.id, { from: COLD_FROM_6H });

      expect(result).toMatchObject({ total: 2160, pagesTotal: 44, pagesRead: 11, complete: false });
      expect(pages).toHaveLength(12);
      expect(new Set(pages)).toEqual(new Set([0, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43]));
      // 10 full pages (33 to 42) and the 10 readings of the last one.
      expect(result.points).toHaveLength(510);
      expect(result.points.at(-1)?.at).toBe(new Date(Date.parse(COLD_NOW) - 10_000).toISOString());
      expect(result.missingBefore).toBe(result.points[0].at);
      // The 1,650 readings of the pages before were NOT read: none of them is invented, and no step is bigger than 10 s.
      const times = instants(result.points);
      expect(new Set(times.slice(1).map((time, index) => time - times[index]))).toEqual(new Set([10_000]));
      expect(Date.parse(result.points[0].at)).toBeGreaterThan(Date.parse(COLD_NOW) - 100 * 60_000);
      expect(result.points.some((point) => point.at === new Date(Date.parse(COLD_NOW) - 2160 * 10_000).toISOString())).toBe(false);
    });

    it('needs at least 2 requests: one for the total and one for the newest page', async () => {
      const { api } = readingsApi();

      await expect(collectReadings(api, FRIDGE_RED.id, { from: FROM, maxPages: 1 })).rejects.toThrow(RangeError);
      const result = await collectReadings(api, FRIDGE_RED.id, { from: COLD_FROM_6H, maxPages: 2 });

      expect(result).toMatchObject({ pagesRead: 1, complete: false });
      expect(result.points[0].at).toBe(readingsPageOf(FRIDGE_RED.id, { from: COLD_FROM_6H, page: 6 }).readings![0].measuredAt);
    });

    it('keeps what it has when the server appends pages after the bound is spent, and never breaks the bound', async () => {
      let calls = 0;
      const { api, pages } = readingsApi({
        serve: (id, query) => {
          calls += 1;
          // After the second answer the server has appended readings: the period has 8 pages instead of 7.
          const page = readingsPageOf(id, query);
          return calls <= 2 ? page : { ...page, total: 400 };
        },
      });

      const result = await collectReadings(api, FRIDGE_RED.id, { from: COLD_FROM_6H, maxPages: 3 });

      expect(pages).toHaveLength(3);
      expect(result.complete).toBe(false);
      expect(result.pagesTotal).toBe(8);
      const times = instants(result.points);
      expect(new Set(times.slice(1).map((time, index) => time - times[index]))).toEqual(new Set([60_000]));
    });
  });

  it('reads one page when the period fits, and none of the rest', async () => {
    const { api, pages } = readingsApi();

    const result = await collectReadings(api, FRIDGE_RED.id, { from: '2026-12-14T14:30:00Z' });

    expect(pages).toEqual([0]);
    expect(result).toMatchObject({ complete: true, pagesRead: 1, pagesTotal: 1, total: 30 });
  });

  it('reads the pages the server appended while it was reading, newest first, when the bound allows', async () => {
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

  it('throws what the failing request threw and refuses a bound under 2', async () => {
    const failing = { request: vi.fn().mockRejectedValue(new Error('down')) } as unknown as ApiClient;

    await expect(collectReadings(failing, FRIDGE_RED.id, { from: FROM })).rejects.toThrow('down');
    await expect(collectReadings(failing, FRIDGE_RED.id, { from: FROM, maxPages: 1 })).rejects.toThrow(RangeError);
  });

  describe('a page that meets the request limit', () => {
    const limited = (seconds?: number) => new ApiError(429, undefined, seconds);
    const pageOf = (path: string) => Number(new URL(path, 'http://gateway').searchParams.get('page'));
    const answer = (page: number) => ({ status: 200, data: readingsPageOf(FRIDGE_RED.id, { from: COLD_FROM_24H, resolution: '5min', page, size: 50 }) });

    it('waits the Retry-After and asks for that page again, without reading the others again', async () => {
      const pages: number[] = [];
      let refused = false;
      const request = vi.fn(async (path: string) => {
        const page = pageOf(path);
        pages.push(page);
        if (page === 3 && !refused) {
          refused = true;
          throw limited(0);
        }
        return answer(page);
      });

      const result = await collectReadings({ request } as unknown as ApiClient, FRIDGE_RED.id, { from: COLD_FROM_24H, resolution: '5min', concurrency: 1 });

      expect(result.complete).toBe(true);
      expect(pages.filter((page) => page === 3)).toHaveLength(2);
      // Every other page was asked for once: nothing started again from the first.
      expect(pages.filter((page) => page !== 3).sort()).toEqual([...new Set(pages)].filter((page) => page !== 3).sort());
    });

    it('gives up when the page is refused twice, when the wait asked is too long and when there is none', async () => {
      const always = (seconds?: number) => ({ request: vi.fn().mockRejectedValue(limited(seconds)) }) as unknown as ApiClient;

      const twice = always(0);
      await expect(collectReadings(twice, FRIDGE_RED.id, { from: FROM })).rejects.toMatchObject({ status: 429 });
      expect(twice.request).toHaveBeenCalledTimes(2);
      const long = always(RATE_LIMIT_WAIT_MAX_SECONDS + 1);
      await expect(collectReadings(long, FRIDGE_RED.id, { from: FROM })).rejects.toMatchObject({ status: 429 });
      expect(long.request).toHaveBeenCalledTimes(1);
      const silent = always();
      await expect(collectReadings(silent, FRIDGE_RED.id, { from: FROM })).rejects.toMatchObject({ status: 429 });
      expect(silent.request).toHaveBeenCalledTimes(1);
    });

    it('stops waiting when the caller leaves', async () => {
      const caller = new AbortController();
      const request = vi.fn().mockRejectedValue(limited(5));
      const reading = collectReadings({ request } as unknown as ApiClient, FRIDGE_RED.id, { from: FROM, signal: caller.signal });
      await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));

      caller.abort(new Error('left'));

      await expect(reading).rejects.toThrow('left');
      expect(request).toHaveBeenCalledTimes(1);
    });
  });

  it('aborts the other request and asks for no more pages when one page fails', async () => {
    const signals: AbortSignal[] = [];
    const pages: number[] = [];
    const request = vi.fn((path: string, options?: { signal?: AbortSignal }) => {
      const page = Number(new URL(path, 'http://gateway').searchParams.get('page'));
      pages.push(page);
      signals.push(options!.signal!);
      if (page === 0) return Promise.resolve({ status: 200, data: everyTenSeconds(2160)(FRIDGE_RED.id, { page: 0, size: 50 }) });
      if (page === 43) return Promise.reject(new Error('page 43 failed'));
      // The other page waits until the failure aborts it, like a request of the browser would.
      return new Promise((_, reject) => options!.signal!.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
    });

    await expect(collectReadings({ request } as unknown as ApiClient, FRIDGE_RED.id, { from: COLD_FROM_6H })).rejects.toThrow('page 43 failed');

    expect(pages).toEqual([0, 43, 42]);
    expect(signals[2].aborted).toBe(true);
  });

  it('aborts every request when the signal of the caller aborts, and sends one signal with every page', async () => {
    const { api, signals } = readingsApi({ delay: 5 });
    const caller = new AbortController();

    const done = collectReadings(api, FRIDGE_RED.id, { from: COLD_FROM_6H, signal: caller.signal });
    await expect(done).resolves.toMatchObject({ complete: true });

    expect(signals).toHaveLength(7);
    expect(new Set(signals).size).toBe(1);
    expect(signals[0]?.aborted).toBe(false);

    const second = readingsApi({ delay: 5 });
    const running = collectReadings(second.api, FRIDGE_RED.id, { from: COLD_FROM_6H, signal: caller.signal });
    caller.abort(new Error('left the screen'));
    await running.catch(() => undefined);
    expect(second.signals[0]?.aborted).toBe(true);
  });
});
