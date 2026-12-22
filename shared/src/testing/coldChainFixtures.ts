import type {
  BucketPoint,
  ExcursionItem,
  ExcursionPage,
  ExcursionStatus,
  FridgeDashboardItem,
  FridgeOverview,
  FridgePage,
  FridgeStatus,
  ReadingPoint,
  ReadingResolution,
  ReadingsPage,
} from '../coldChain';
import type { Problem } from '../points';

/**
 * Canonical payloads of the cold-chain reads, written from contracts/ms-cold-chain.openapi.yaml: the unit tests and the simulated
 * API serve these objects and coldChain.contract.test.ts validates them against the snapshot. Test data only: not part of the
 * app bundle (subpath "./testing/coldChain").
 *
 * Null means null: `openExcursion`, `endedAt` and `exceededAt` (and `lastReading` before the first reading) are required and
 * nullable in the snapshot, so the fixtures carry an explicit null, as the service sends it.
 *
 * The SERVER clock is fixed: COLD_NOW is Monday 14 December 2026, 10:00 in Ecuador (15:00Z) and it is the instant of every
 * answer (`generatedAt`, the end of an open excursion, the default `to`). The sensors report every minute and the temperature of
 * a minute is a pure function of how many minutes before COLD_NOW it was, so any window of readings is reproducible. The four
 * fridges tell four stories:
 *  - FRIDGE_RED (red cells, 2 to 6 °C): an OPEN excursion that began 58 minutes ago (peak 7,6 °C now) and a silence of 20
 *    minutes about five hours ago (a gap in the raw line);
 *  - FRIDGE_PLASMA (plasma, -30 to -18 °C): in range, with an excursion that CLOSED about three hours ago;
 *  - FRIDGE_PLATELETS (platelets, 20 to 24 °C): in range, but its last reading is 40 minutes old: NO_DATA, silent;
 *  - FRIDGE_WHOLE (whole blood, 2 to 6 °C): an OPEN excursion of 99 minutes whose sensor has been silent for 40 minutes. The
 *    status stays EXCURSION (an open excursion wins over silence) and `silent` is true; it exceeded the allowed time.
 */

export const COLD_NOW = '2026-12-14T15:00:00Z';
const NOW_MS = Date.parse(COLD_NOW);
const MINUTE = 60_000;
const at = (minutesBefore: number) => new Date(NOW_MS - minutesBefore * MINUTE).toISOString();

const SITE_A = 'a1000000-0000-4000-8000-000000000001';
const SITE_B = 'a1000000-0000-4000-8000-000000000002';

export const FRIDGE_RED: FridgeDashboardItem = {
  id: 'f1000000-0000-4000-8000-0000003f9a1c',
  label: 'Glóbulos rojos 1, banco de sangre',
  component: 'RED_CELLS',
  locationId: SITE_A,
  createdAt: '2026-11-02T13:00:00Z',
  tempMin: 2,
  tempMax: 6,
  status: 'EXCURSION',
  silent: false,
  lastReading: { measuredAt: at(1), temperature: 7.6 },
  openExcursion: {
    id: 'e1000000-0000-4000-8000-000000000001',
    startedAt: at(58),
    durationSeconds: 58 * 60,
    exceededAllowedTime: false,
    exceededAt: null,
  },
  demo: false,
};
export const FRIDGE_PLASMA: FridgeDashboardItem = {
  id: 'f1000000-0000-4000-8000-000000b7e2d4',
  label: 'Plasma 2, banco de sangre',
  component: 'PLASMA',
  locationId: SITE_A,
  createdAt: '2026-11-02T13:05:00Z',
  tempMin: -30,
  tempMax: -18,
  status: 'IN_RANGE',
  silent: false,
  lastReading: { measuredAt: at(1), temperature: -21 },
  openExcursion: null,
  demo: false,
};
export const FRIDGE_PLATELETS: FridgeDashboardItem = {
  id: 'f1000000-0000-4000-8000-0000009c01aa',
  label: 'Plaquetas, sala 3',
  component: 'PLATELETS',
  locationId: SITE_B,
  createdAt: '2026-11-09T09:30:00Z',
  tempMin: 20,
  tempMax: 24,
  status: 'NO_DATA',
  silent: true,
  lastReading: { measuredAt: at(40), temperature: 22.6 },
  openExcursion: null,
  demo: false,
};
export const FRIDGE_WHOLE: FridgeDashboardItem = {
  id: 'f1000000-0000-4000-8000-00000051ac2e',
  label: 'Sangre total, sala 1',
  component: 'WHOLE_BLOOD',
  locationId: SITE_B,
  createdAt: '2026-11-09T09:45:00Z',
  tempMin: 2,
  tempMax: 6,
  // An open excursion wins over silence: the status stays EXCURSION while the sensor is silent.
  status: 'EXCURSION',
  silent: true,
  lastReading: { measuredAt: at(40), temperature: 7.4 },
  openExcursion: {
    id: 'e1000000-0000-4000-8000-000000000002',
    startedAt: at(99),
    durationSeconds: 99 * 60,
    exceededAllowedTime: true,
    exceededAt: at(69),
  },
  demo: false,
};

/**
 * A fridge of a demonstration (YAW-316) with an OPEN excursion of 12 minutes: plasma at -10 °C. Not part of COLD_FRIDGES: a test
 * that wants it adds it.
 */
export const FRIDGE_DEMO: FridgeDashboardItem = {
  id: 'f1000000-0000-4000-8000-00000000de30',
  label: 'Nevera del simulador',
  component: 'PLASMA',
  locationId: SITE_A,
  createdAt: '2026-12-12T13:00:00Z',
  tempMin: -30,
  tempMax: -18,
  status: 'EXCURSION',
  silent: false,
  lastReading: { measuredAt: at(1), temperature: -10 },
  openExcursion: { id: 'e1000000-0000-4000-8000-0000000000de', startedAt: at(12), durationSeconds: 12 * 60, exceededAllowedTime: false, exceededAt: null },
  demo: true,
};

/** By label, as the API lists them. */
export const COLD_FRIDGES: readonly FridgeDashboardItem[] = [FRIDGE_RED, FRIDGE_PLASMA, FRIDGE_PLATELETS, FRIDGE_WHOLE].sort((a, b) =>
  a.label.localeCompare(b.label, 'es'),
);

export const COLD_OVERVIEW: FridgeOverview = {
  generatedAt: COLD_NOW,
  fridges: 4,
  byStatus: { excursion: 2, inRange: 1, noData: 1 },
  silent: 2,
  openExcursions: 2,
  openExceededAllowedTime: 1,
  startedLast24h: 3,
};

/** The summary of a fleet with nothing registered. */
export const COLD_OVERVIEW_EMPTY: FridgeOverview = {
  generatedAt: COLD_NOW,
  fridges: 0,
  byStatus: { excursion: 0, inRange: 0, noData: 0 },
  silent: 0,
  openExcursions: 0,
  openExceededAllowedTime: 0,
  startedLast24h: 0,
};

/** A page of `fridges` (already filtered and ordered) as the API cuts it: `total` counts the whole filtered list. */
export function fridgePageOf(fridges: readonly FridgeDashboardItem[], page = 0, size = 20, status?: FridgeStatus): FridgePage {
  const filtered = status === undefined ? fridges : fridges.filter((fridge) => fridge.status === status);
  return { items: filtered.slice(page * size, (page + 1) * size), page, size, total: filtered.length };
}

export const FRIDGE_PAGE: FridgePage = fridgePageOf(COLD_FRIDGES);
export const FRIDGE_PAGE_EMPTY: FridgePage = { items: [], page: 0, size: 20, total: 0 };

/** The excursion history of each fridge, newest first. RED and WHOLE have their open one; PLASMA one that closed. */
export const COLD_EXCURSIONS: Readonly<Record<string, readonly ExcursionItem[]>> = {
  [FRIDGE_RED.id]: [
    {
      id: FRIDGE_RED.openExcursion!.id,
      startedAt: FRIDGE_RED.openExcursion!.startedAt,
      endedAt: null,
      durationSeconds: 58 * 60,
      exceededAllowedTime: false,
      exceededAt: null,
      status: 'OPEN',
      demo: false,
    },
  ],
  [FRIDGE_PLASMA.id]: [
    {
      id: 'e1000000-0000-4000-8000-000000000003',
      startedAt: at(199),
      endedAt: at(185),
      durationSeconds: 14 * 60,
      exceededAllowedTime: false,
      exceededAt: null,
      status: 'CLOSED',
      demo: false,
    },
  ],
  [FRIDGE_PLATELETS.id]: [],
  [FRIDGE_DEMO.id]: [
    {
      id: FRIDGE_DEMO.openExcursion!.id,
      startedAt: FRIDGE_DEMO.openExcursion!.startedAt,
      endedAt: null,
      durationSeconds: 12 * 60,
      exceededAllowedTime: false,
      exceededAt: null,
      status: 'OPEN',
      demo: true,
    },
  ],
  [FRIDGE_WHOLE.id]: [
    {
      id: FRIDGE_WHOLE.openExcursion!.id,
      startedAt: FRIDGE_WHOLE.openExcursion!.startedAt,
      endedAt: null,
      durationSeconds: 99 * 60,
      exceededAllowedTime: true,
      exceededAt: FRIDGE_WHOLE.openExcursion!.exceededAt!,
      status: 'OPEN',
      demo: false,
    },
  ],
};

export interface ExcursionQuery {
  from?: string;
  to?: string;
  status?: ExcursionStatus;
  page?: number;
  size?: number;
}

/** The excursions of a fridge that STARTED in [from, to) (default: the 30 days before now), newest first, cut into a page. */
export function excursionPageOf(fridgeId: string, { from, to, status, page = 0, size = 20 }: ExcursionQuery = {}): ExcursionPage {
  const end = to ?? COLD_NOW;
  const start = from ?? new Date(Date.parse(end) - 30 * 24 * 3_600_000).toISOString();
  const matching = (COLD_EXCURSIONS[fridgeId] ?? []).filter(
    (item) => Date.parse(item.startedAt) >= Date.parse(start) && Date.parse(item.startedAt) < Date.parse(end) && (status === undefined || item.status === status),
  );
  return { fridgeId, from: new Date(start).toISOString(), to: new Date(end).toISOString(), items: matching.slice(page * size, (page + 1) * size), page, size, total: matching.length };
}

const round = (value: number) => Math.round(value * 10) / 10;

/** The temperature `m` minutes before COLD_NOW, or undefined when the sensor sent nothing then (a silence). */
function temperatureAt(fridgeId: string, m: number): number | undefined {
  if (fridgeId === FRIDGE_RED.id) {
    if (m >= 290 && m < 310) return undefined;
    if (m >= 15 && m <= 95) return round(4.2 + 0.0513 * (95 - m));
    if (m < 15) return round(8.3 - (15 - m) * 0.0467);
    return round(4 + 0.6 * Math.sin(m / 37));
  }
  if (fridgeId === FRIDGE_PLASMA.id) {
    if (m >= 180 && m <= 205) return round(-21 + 4.8 * Math.sin((Math.PI * (205 - m)) / 25));
    return round(-21 + Math.sin(m / 53));
  }
  if (fridgeId === FRIDGE_DEMO.id) return m <= 12 ? -10 : -21;
  if (fridgeId === FRIDGE_PLATELETS.id) {
    if (m < 40) return undefined;
    return round(22 + 0.6 * Math.sin(m / 29));
  }
  if (fridgeId === FRIDGE_WHOLE.id) {
    if (m < 40) return undefined;
    if (m < 100) return round(6.2 + (100 - m) * 0.02);
    return round(4 + 0.5 * Math.sin(m / 31));
  }
  return undefined;
}

/** Every raw reading of a fridge with `from` <= measuredAt < `to`, one per minute, oldest first. */
export function rawReadingsOf(fridgeId: string, from: string | Date, to: string | Date): ReadingPoint[] {
  const readings: ReadingPoint[] = [];
  const end = Math.min(new Date(to).getTime(), NOW_MS);
  for (let ts = Math.ceil(new Date(from).getTime() / MINUTE) * MINUTE; ts < end; ts += MINUTE) {
    const temperature = temperatureAt(fridgeId, Math.round((NOW_MS - ts) / MINUTE));
    if (temperature !== undefined) readings.push({ measuredAt: new Date(ts).toISOString(), temperature });
  }
  return readings;
}

const BUCKET = 5 * MINUTE;

/** The 5-minute buckets of [from, to): the aggregate leaves the open bucket out, so the last complete one ends at or before COLD_NOW. */
export function bucketsOf(fridgeId: string, from: string | Date, to: string | Date): BucketPoint[] {
  const buckets: BucketPoint[] = [];
  const end = Math.min(new Date(to).getTime(), Math.floor(NOW_MS / BUCKET) * BUCKET);
  for (let start = Math.ceil(new Date(from).getTime() / BUCKET) * BUCKET; start < end; start += BUCKET) {
    const values = rawReadingsOf(fridgeId, new Date(start), new Date(start + BUCKET)).map((reading) => reading.temperature);
    if (values.length === 0) continue;
    buckets.push({
      bucket: new Date(start).toISOString(),
      min: Math.min(...values),
      max: Math.max(...values),
      avg: round(values.reduce((sum, value) => sum + value, 0) / values.length),
    });
  }
  return buckets;
}

export interface ReadingsQuery {
  from?: string;
  to?: string;
  resolution?: ReadingResolution;
  page?: number;
  size?: number;
}

/** One page of the readings, as the API cuts it: the default period is the hour before now, the default size 50. */
export function readingsPageOf(fridgeId: string, { from, to, resolution = 'raw', page = 0, size = 50 }: ReadingsQuery = {}): ReadingsPage {
  const end = to ?? COLD_NOW;
  const start = from ?? new Date(Date.parse(end) - 3_600_000).toISOString();
  const head = { fridgeId, from: new Date(start).toISOString(), to: new Date(end).toISOString(), resolution, page, size };
  if (resolution === '5min') {
    const all = bucketsOf(fridgeId, start, end);
    return { ...head, total: all.length, buckets: all.slice(page * size, (page + 1) * size) };
  }
  const all = rawReadingsOf(fridgeId, start, end);
  return { ...head, total: all.length, readings: all.slice(page * size, (page + 1) * size) };
}

/** The window the detail reads at its widest: the last 24 hours up to COLD_NOW. */
export const COLD_FROM_24H = at(24 * 60);
export const COLD_FROM_6H = at(6 * 60);

export const PROBLEM_COLD_INVALID_REQUEST: Problem = {
  type: 'https://yawar.ec/problems/invalid-request',
  title: 'Datos no válidos',
  status: 400,
  detail: 'Revisa los datos enviados.',
  instance: '/api/v1/fridges/f1000000-0000-4000-8000-0000003f9a1c/readings',
  fields: ['to'],
};
export const PROBLEM_FRIDGE_NOT_FOUND: Problem = {
  type: 'https://yawar.ec/problems/fridge-not-found',
  title: 'Refrigerador no encontrado',
  status: 404,
  detail: 'No existe un refrigerador con ese id.',
  instance: '/api/v1/fridges/f1000000-0000-4000-8000-0000003f9a1c',
};
