import { ApiError, type ApiClient, type ApiResponse } from './api';
import { COLD_CHAIN_PAGE_SIZE_MAX, listFridgeReadings, pointsOf, type ListReadingsOptions, type ReadingsPage, type SeriesPoint } from './coldChain';

/**
 * The readings of a window for a chart (YAW-249, role logistics), read page by page with a hard bound. It is a module of its own
 * so that the screens that only list the fridges do not carry it: the detail of a unit loads it together with the chart.
 * Staff code: import it from `@yawar/shared/coldChainReadings`.
 */

export interface CollectedReadings {
  /**
   * Oldest first, one per instant. When the bound cut the reading these are the NEWEST CONTIGUOUS pages: there is no hole
   * inside them, so a distance between two points is always a silence of the sensor and never a page that was not read.
   */
  points: SeriesPoint[];
  /** Items the server says the period holds. */
  total: number;
  /** Pages the points come from, and pages the period has. */
  pagesRead: number;
  pagesTotal: number;
  /** False when the bound cut the reading: `missingBefore` is then the first instant that was read (everything before it was NOT read). */
  complete: boolean;
  missingBefore?: string;
  /** The server's clock when the first page answered (`Date` header), when the gateway exposes it. */
  serverTime?: string;
}

export interface CollectReadingsOptions extends Omit<ListReadingsOptions, 'page' | 'size' | 'signal'> {
  /**
   * The hard bound: no more requests than this are made, whatever the total says. At least 2: one to learn the total and one
   * for the newest page. Default 12 (600 readings).
   */
  maxPages?: number;
  /** Requests in flight at once, 1 or 2. Default 2. */
  concurrency?: 1 | 2;
  signal?: AbortSignal;
  /** Called after every request with the requests made and the pages that will be read (known after the first one). */
  onProgress?: (read: number, total: number) => void;
}

export const DEFAULT_MAX_READING_PAGES = 12;

/** A page that met the request limit (429) is asked again once, after the Retry-After of the answer, when it is at most this. */
export const RATE_LIMIT_WAIT_MAX_SECONDS = 10;

/** Waits, or rejects with the reason of the signal as soon as it aborts. */
function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Reads the readings of a period page by page, because the API serves at most 50 per page. The first request (page 0, the oldest)
 * says how many there are. When they fit in `maxPages` requests everything is kept. When they do not, page 0 is not kept: the
 * NEWEST `maxPages - 1` pages are read, at most two at a time, newest first, so what is kept is one contiguous run that ends now
 * and `missingBefore` is true («faltan las anteriores a …»). The server only appends at the end, so a page that appears while
 * reading is the newest and takes the place of the oldest one planned. A page that meets the request limit (429 with a
 * Retry-After of at most RATE_LIMIT_WAIT_MAX_SECONDS) is asked again once after that wait, and the pages already read are
 * kept: nothing is read again from the first page. Any other first failing request aborts the other one and its
 * error is thrown; so does an abort of the caller's signal. A point the chart could not place (an instant that is not one, a
 * temperature that is not a number) is dropped, and an instant that two pages share is merged.
 */
export async function collectReadings(api: ApiClient, id: string, options: CollectReadingsOptions): Promise<CollectedReadings> {
  const { maxPages = DEFAULT_MAX_READING_PAGES, concurrency = 2, signal, onProgress, ...period } = options;
  if (!Number.isInteger(maxPages) || maxPages < 2) throw new RangeError('maxPages must be at least 2');
  const size = COLD_CHAIN_PAGE_SIZE_MAX;

  // One signal for every request: the caller's abort and the first failure both stop the rest.
  const stop = new AbortController();
  const forward = () => stop.abort(signal?.reason);
  if (signal?.aborted) forward();
  else signal?.addEventListener('abort', forward, { once: true });

  const byPage = new Map<number, SeriesPoint[]>();
  const started = new Set<number>();
  let requests = 0;
  let total = 0;
  let pagesTotal = 1;

  const fetchPage = async (page: number): Promise<ApiResponse<ReadingsPage>> => {
    started.add(page);
    const ask = () => listFridgeReadings(api, id, { ...period, page, size, signal: stop.signal });
    const response = await ask().catch(async (failure: unknown) => {
      const seconds = failure instanceof ApiError && failure.status === 429 ? failure.retryAfterSeconds : undefined;
      if (seconds === undefined || seconds > RATE_LIMIT_WAIT_MAX_SECONDS) throw failure;
      await pause(seconds * 1000, stop.signal);
      return ask();
    });
    byPage.set(
      page,
      pointsOf(response.data).filter((point) => !Number.isNaN(Date.parse(point.at)) && [point.min, point.max, point.avg].every(Number.isFinite)),
    );
    requests += 1;
    total = Math.max(total, response.data.total);
    pagesTotal = Math.max(1, Math.ceil(total / size));
    onProgress?.(requests, Math.min(pagesTotal, maxPages));
    return response;
  };

  /** The newest page not requested yet that the bound allows: the window is the newest `maxPages - 1` pages after page 0. */
  const nextPage = (): number | undefined => {
    if (started.size >= maxPages) return undefined;
    const oldest = Math.max(1, pagesTotal - (maxPages - 1));
    for (let page = pagesTotal - 1; page >= oldest; page -= 1) if (!started.has(page)) return page;
    return undefined;
  };

  try {
    const first = await fetchPage(0);
    const worker = async () => {
      for (let page = nextPage(); page !== undefined && !stop.signal.aborted; page = nextPage()) await fetchPage(page);
    };
    await Promise.all(Array.from({ length: concurrency }, worker));
    // The caller left while a request ignored its signal: nothing is returned for a reading nobody waits for.
    signal?.throwIfAborted();

    // The newest contiguous run: from the newest page that was read down to the first one that was not. Page 0 is part of it
    // only when everything between it and the newest page was read too. (The newest page of the period is the newest read one,
    // except when the server appended pages after the bound was spent: then the run ends a little before now.)
    const top = Math.max(...byPage.keys());
    let lowest = top + 1;
    while (lowest > 0 && byPage.has(lowest - 1)) lowest -= 1;
    const byInstant = new Map<string, SeriesPoint>();
    for (let page = lowest; page <= top; page += 1) for (const point of byPage.get(page) ?? []) byInstant.set(point.at, point);
    const points = [...byInstant.values()].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const complete = lowest === 0 && top === pagesTotal - 1;
    return {
      points,
      total,
      pagesRead: top + 1 - lowest,
      pagesTotal,
      complete,
      missingBefore: lowest === 0 ? undefined : points[0]?.at,
      serverTime: first.serverTime,
    };
  } catch (failure) {
    stop.abort(failure);
    throw failure;
  } finally {
    signal?.removeEventListener('abort', forward);
  }
}
