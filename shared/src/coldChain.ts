import type { ApiClient, ApiResponse } from './api';

/**
 * The cold chain (YAW-249, role logistics only): the dashboard reads of ms-cold-chain, typed exactly as
 * contracts/ms-cold-chain.openapi.yaml describes them (coldChain.contract.test.ts keeps both equal). Staff code: import it from
 * `@yawar/shared/coldChain`, not from the barrel, so it stays out of the entry chunk.
 *
 * The SERVER is the authority: it derives the status of every refrigerator, its last reading, its open excursion
 * (`exceededAllowedTime`) and whether its sensor is silent. Nothing here, and nothing in a screen, computes them again.
 * `lastReading`, `openExcursion`, `endedAt` and `exceededAt` are described as null: the types accept null and absent alike.
 */

/** What a refrigerator keeps (`component` of the contract). */
export const FRIDGE_COMPONENTS = ['RED_CELLS', 'WHOLE_BLOOD', 'PLATELETS', 'PLASMA'] as const;
export type FridgeComponent = (typeof FRIDGE_COMPONENTS)[number];

/**
 * `EXCURSION`: an excursion is open, or the last reading is fresh and out of range. `NO_DATA`: no excursion is open and there is
 * no reading or the last one is old. `IN_RANGE`: a fresh last reading inside the range. An open excursion wins over silence.
 */
export const FRIDGE_STATUSES = ['IN_RANGE', 'EXCURSION', 'NO_DATA'] as const;
export type FridgeStatus = (typeof FRIDGE_STATUSES)[number];

export const EXCURSION_STATUSES = ['OPEN', 'CLOSED'] as const;
export type ExcursionStatus = (typeof EXCURSION_STATUSES)[number];

/** `raw`: the readings as measured, up to 24 hours. `5min`: minimum, maximum and average per 5 minutes, up to 31 days. */
export const READING_RESOLUTIONS = ['raw', '5min'] as const;
export type ReadingResolution = (typeof READING_RESOLUTIONS)[number];

export interface LastReading {
  /** When the sensor measured (UTC). */
  measuredAt: string;
  /** Degrees Celsius. */
  temperature: number;
}

/** The excursion that is open: the fridge is out of its range. */
export interface OpenExcursion {
  id: string;
  /** First out-of-range reading of the run (sensor time, UTC). */
  startedAt: string;
  /** How long it has lasted when the response was built. */
  durationSeconds: number;
  /** True once it lasted the allowed time and the units were quarantined (RF-30). */
  exceededAllowedTime: boolean;
  /** When it exceeded the allowed time; null while it has not. */
  exceededAt?: string | null;
}

/** A refrigerator as the dashboard shows it. */
export interface FridgeDashboardItem {
  id: string;
  /** What people call it (a place or a fridge name, never a person). */
  label: string;
  component: FridgeComponent;
  /** The site; owned by another service. */
  locationId: string;
  /** When it was registered (UTC). */
  createdAt: string;
  /** Allowed range in degrees Celsius, both limits inclusive. */
  tempMin: number;
  tempMax: number;
  status: FridgeStatus;
  /** True when there is no reading or the last one is old; also true while `status` is EXCURSION (it stays open in silence). */
  silent: boolean;
  lastReading?: LastReading | null;
  openExcursion?: OpenExcursion | null;
}

/** One page of fridges, by label. `page` starts at 0. */
export interface FridgePage {
  items: FridgeDashboardItem[];
  page: number;
  size: number;
  /** All fridges that match the filter. */
  total: number;
}

export interface StatusCounts {
  excursion: number;
  inRange: number;
  noData: number;
}

/** The counts of the whole fleet at one instant, taken by one statement so that they add up. */
export interface FridgeOverview {
  /** When the counts were taken (UTC): the server's "now". */
  generatedAt: string;
  fridges: number;
  byStatus: StatusCounts;
  /** Fridges whose sensor is silent (also those with an open excursion). */
  silent: number;
  openExcursions: number;
  /** Open excursions that exceeded the allowed time (units quarantined). */
  openExceededAllowedTime: number;
  /** Excursions, open or closed, that started in the 24 hours before `generatedAt`. */
  startedLast24h: number;
}

export interface ExcursionItem {
  id: string;
  /** First out-of-range reading of the run (sensor time, UTC). */
  startedAt: string;
  /** First reading back in range after it; null while it is open. */
  endedAt?: string | null;
  /** From the start to the end, or to the time of the response while it is open. */
  durationSeconds: number;
  exceededAllowedTime: boolean;
  exceededAt?: string | null;
  status: ExcursionStatus;
}

/** The excursions that STARTED in [from, to), newest first. */
export interface ExcursionPage {
  fridgeId: string;
  from: string;
  to: string;
  items: ExcursionItem[];
  page: number;
  size: number;
  total: number;
}

export interface ReadingPoint {
  measuredAt: string;
  temperature: number;
}

/** Minimum, maximum and average of one 5-minute bucket. */
export interface BucketPoint {
  /** Start of the bucket (UTC). */
  bucket: string;
  min: number;
  max: number;
  avg: number;
}

/** One page of readings of [from, to), oldest first: `readings` when the resolution is `raw`, `buckets` when it is `5min`. */
export interface ReadingsPage {
  fridgeId: string;
  from: string;
  to: string;
  resolution: ReadingResolution;
  page: number;
  size: number;
  /** All items of the period. */
  total: number;
  readings?: ReadingPoint[];
  buckets?: BucketPoint[];
}

/** The largest page the API serves for every list (C-07). */
export const COLD_CHAIN_PAGE_SIZE_MAX = 50;
/** The default page of the fridge list and of the excursions. */
export const FRIDGE_PAGE_SIZE_DEFAULT = 20;
/** The longest period of raw readings, of 5-minute buckets and of the excursion history, in hours (the API answers 400 beyond). */
export const RAW_PERIOD_MAX_HOURS = 24;
export const BUCKET_PERIOD_MAX_HOURS = 31 * 24;
export const EXCURSION_PERIOD_MAX_HOURS = 366 * 24;

type Instant = Date | string;

function instantOf(value: Instant, name: string): Date {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new RangeError(`${name} must be an instant`);
  return date;
}

function pagingQuery(query: URLSearchParams, page: number, size: number, pageMax: number): void {
  if (!Number.isInteger(page) || page < 0 || page > pageMax) throw new RangeError(`The page must be an integer from 0 to ${pageMax}`);
  if (!Number.isInteger(size) || size < 1 || size > COLD_CHAIN_PAGE_SIZE_MAX) {
    throw new RangeError(`The size must be an integer from 1 to ${COLD_CHAIN_PAGE_SIZE_MAX}`);
  }
  query.set('page', String(page));
  query.set('size', String(size));
}

/** `from` and `to` as ISO instants when given (never defaulted from the clock of the device); `from` is before `to`; the period is bounded. */
function periodQuery(query: URLSearchParams, from: Instant | undefined, to: Instant | undefined, maxHours: number): void {
  const start = from === undefined ? undefined : instantOf(from, 'from');
  const end = to === undefined ? undefined : instantOf(to, 'to');
  if (start && end) {
    if (end <= start) throw new RangeError('from must be before to');
    if (end.getTime() - start.getTime() > maxHours * 3_600_000) {
      throw new RangeError(`The period is at most ${maxHours > 24 && maxHours % 24 === 0 ? `${maxHours / 24} days` : `${maxHours} hours`}`);
    }
  }
  if (start) query.set('from', start.toISOString());
  if (end) query.set('to', end.toISOString());
}

function idIn(id: string): string {
  if (id === '') throw new RangeError('A refrigerator is required');
  return encodeURIComponent(id);
}

export interface ListFridgesOptions {
  /** Only the fridges in this status: the SERVER filters. */
  status?: FridgeStatus;
  /** From 0. */
  page?: number;
  /** 1 to 50. */
  size?: number;
  signal?: AbortSignal;
}

/** The fridges by label with status, last reading and open excursion (role logistics). */
export function listFridges(api: ApiClient, { status, page = 0, size = FRIDGE_PAGE_SIZE_DEFAULT, signal }: ListFridgesOptions = {}): Promise<ApiResponse<FridgePage>> {
  const query = new URLSearchParams();
  if (status !== undefined) {
    if (!(FRIDGE_STATUSES as readonly string[]).includes(status)) throw new RangeError('The status is not one of the contract');
    query.set('status', status);
  }
  pagingQuery(query, page, size, 10_000);
  return api.request<FridgePage>(`/api/v1/fridges?${query.toString()}`, { signal });
}

/** The counts of the whole fleet by status, silent sensors and open excursions (role logistics). */
export function getFridgeOverview(api: ApiClient, signal?: AbortSignal): Promise<ApiResponse<FridgeOverview>> {
  return api.request<FridgeOverview>('/api/v1/fridges/summary', { signal });
}

/** One fridge with status, last reading and open excursion (role logistics); 404 `fridge-not-found`. */
export function getFridge(api: ApiClient, id: string, signal?: AbortSignal): Promise<ApiResponse<FridgeDashboardItem>> {
  return api.request<FridgeDashboardItem>(`/api/v1/fridges/${idIn(id)}`, { signal });
}

export interface ListExcursionsOptions {
  /** Start of the period, inclusive; the API defaults it to 30 days before `to`. */
  from?: Instant;
  /** End of the period, exclusive; leave it out and the API ends the period now (the clock of the server). */
  to?: Instant;
  status?: ExcursionStatus;
  page?: number;
  size?: number;
  signal?: AbortSignal;
}

/**
 * The excursions of a fridge that STARTED in [from, to), newest first (role logistics). One that started before `from` and is
 * still open is not in the period: the open excursion of the fridge covers it.
 */
export function listFridgeExcursions(api: ApiClient, id: string, { from, to, status, page = 0, size = FRIDGE_PAGE_SIZE_DEFAULT, signal }: ListExcursionsOptions = {}): Promise<ApiResponse<ExcursionPage>> {
  const path = idIn(id);
  const query = new URLSearchParams();
  periodQuery(query, from, to, EXCURSION_PERIOD_MAX_HOURS);
  if (status !== undefined) {
    if (!(EXCURSION_STATUSES as readonly string[]).includes(status)) throw new RangeError('The status is not one of the contract');
    query.set('status', status);
  }
  pagingQuery(query, page, size, 10_000);
  return api.request<ExcursionPage>(`/api/v1/fridges/${path}/excursions?${query.toString()}`, { signal });
}

export interface ListReadingsOptions {
  /** Start of the period, inclusive; the API defaults it to one hour before `to`. */
  from?: Instant;
  /** End of the period, exclusive; leave it out and the API ends the period now (the clock of the server). */
  to?: Instant;
  /** `raw` (default) or `5min`. */
  resolution?: ReadingResolution;
  /** From 0 (the API allows up to 100000). */
  page?: number;
  /** 1 to 50 (the default of the API for readings is 50). */
  size?: number;
  signal?: AbortSignal;
}

/**
 * The readings of a fridge of [from, to), oldest first, one page at a time (role logistics): `raw` for at most 24 hours,
 * `5min` for at most 31 days. The arguments are checked before anything leaves the device.
 */
export function listFridgeReadings(api: ApiClient, id: string, { from, to, resolution, page = 0, size = COLD_CHAIN_PAGE_SIZE_MAX, signal }: ListReadingsOptions = {}): Promise<ApiResponse<ReadingsPage>> {
  const path = idIn(id);
  const query = new URLSearchParams();
  if (resolution !== undefined && !(READING_RESOLUTIONS as readonly string[]).includes(resolution)) {
    throw new RangeError('The resolution is not one of the contract');
  }
  periodQuery(query, from, to, resolution === '5min' ? BUCKET_PERIOD_MAX_HOURS : RAW_PERIOD_MAX_HOURS);
  if (resolution !== undefined) query.set('resolution', resolution);
  pagingQuery(query, page, size, 100_000);
  return api.request<ReadingsPage>(`/api/v1/fridges/${path}/readings?${query.toString()}`, { signal });
}

/** One point of a chart: a raw reading (min = max = avg) or a 5-minute bucket. `at` is a UTC instant. */
export interface SeriesPoint {
  at: string;
  min: number;
  max: number;
  avg: number;
}

/** The points of a page, whichever member the resolution filled; a page without the member it should have is empty. */
export function pointsOf(page: ReadingsPage): SeriesPoint[] {
  if (page.resolution === '5min') return (page.buckets ?? []).map((bucket) => ({ at: bucket.bucket, min: bucket.min, max: bucket.max, avg: bucket.avg }));
  return (page.readings ?? []).map((reading) => ({ at: reading.measuredAt, min: reading.temperature, max: reading.temperature, avg: reading.temperature }));
}

export interface CollectedReadings {
  /** Oldest first, one per instant. */
  points: SeriesPoint[];
  /** Items the server says the period holds. */
  total: number;
  /** Pages that were read, and pages the period has. */
  pagesRead: number;
  pagesTotal: number;
  /** False when the bound cut the reading: `missingBefore` is then the oldest instant that was read (everything before it is missing). */
  complete: boolean;
  missingBefore?: string;
  /** The server's clock when the first page answered (`Date` header), when the gateway exposes it. */
  serverTime?: string;
}

export interface CollectReadingsOptions extends Omit<ListReadingsOptions, 'page' | 'size' | 'signal'> {
  /** The hard bound: no more pages than this are requested, whatever the total says. Default 12 (600 readings). */
  maxPages?: number;
  /** Requests in flight at once, 1 or 2. Default 2. */
  concurrency?: 1 | 2;
  signal?: AbortSignal;
  /** Called after every page with the pages read and the pages the period has (known after the first one). */
  onProgress?: (read: number, total: number) => void;
}

export const DEFAULT_MAX_READING_PAGES = 12;

/**
 * Reads the readings of a period page by page, because the API serves at most 50 per page. The first page says how many there
 * are; the rest are read NEWEST FIRST with at most two requests in flight and never more than `maxPages` pages in all, so a
 * period longer than the bound loses its oldest part and keeps the most recent one (the part the temperature now depends on).
 * Pages are stable because `from` is fixed and the server only appends at the end; a page that overlaps another is merged by
 * instant. Throws what the first failing request throws.
 */
export async function collectReadings(api: ApiClient, id: string, options: CollectReadingsOptions): Promise<CollectedReadings> {
  const { maxPages = DEFAULT_MAX_READING_PAGES, concurrency = 2, signal, onProgress, ...period } = options;
  if (!Number.isInteger(maxPages) || maxPages < 1) throw new RangeError('maxPages must be at least 1');
  const size = COLD_CHAIN_PAGE_SIZE_MAX;
  const byInstant = new Map<string, SeriesPoint>();
  let read = 0;
  let total = 0;
  let pagesTotal = 1;

  const fetchPage = async (page: number): Promise<ApiResponse<ReadingsPage>> => {
    const response = await listFridgeReadings(api, id, { ...period, page, size, signal });
    for (const point of pointsOf(response.data)) {
      // A point the chart could not place (an instant that is not one, a temperature that is not a number) is dropped here.
      if (!Number.isNaN(Date.parse(point.at)) && [point.min, point.max, point.avg].every(Number.isFinite)) byInstant.set(point.at, point);
    }
    read += 1;
    total = Math.max(total, response.data.total);
    pagesTotal = Math.max(1, Math.ceil(total / size));
    onProgress?.(read, pagesTotal);
    return response;
  };

  const first = await fetchPage(0);
  // Pages dispatched so far (the bound counts requests in flight too).
  let requested = 1;
  const wanted: number[] = [];
  for (let page = pagesTotal - 1; page >= 1 && wanted.length < maxPages - 1; page -= 1) wanted.push(page);
  const queue = [...wanted];
  const worker = async () => {
    for (let page = queue.shift(); page !== undefined; page = queue.shift()) {
      requested += 1;
      await fetchPage(page);
      // The server appended readings while we read: pages that did not exist before are the newest, so they go first.
      for (let extra = pagesTotal - 1; extra >= 1 && requested + queue.length < maxPages; extra -= 1) {
        if (!wanted.includes(extra)) {
          wanted.push(extra);
          queue.unshift(extra);
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, queue.length)) }, worker));

  const points = [...byInstant.values()].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const complete = read >= pagesTotal;
  return {
    points,
    total,
    pagesRead: read,
    pagesTotal,
    complete,
    missingBefore: complete ? undefined : points[0]?.at,
    serverTime: first.serverTime,
  };
}
