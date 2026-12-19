import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { BrowserContext, Page, Route } from '@playwright/test';
import type { FridgeDashboardItem, FridgeOverview } from '@yawar/shared/coldChain';
import { bucketsOf, COLD_EXCURSIONS, COLD_FRIDGES, COLD_NOW, rawReadingsOf } from '@yawar/shared/testing/coldChain';
import { validateAgainstSchema, type OpenApiDocument } from '../../shared/src/testing/openapiSchema';
import { checkProblemText, reportViolation } from './contractGuard';
import { API_CALLS } from './mockBackend';

const { load } = createRequire(import.meta.url)('js-yaml') as { load: (text: string) => unknown };

// contracts/ms-cold-chain.openapi.yaml is the file the backend published (docs/openapi/ms-cold-chain.yaml). The rules below are
// written by hand from its descriptions and every body served is checked against its schemas (contractGuard.ts).
const CONTRACT = load(readFileSync(new URL('../../contracts/ms-cold-chain.openapi.yaml', import.meta.url), 'utf8')) as OpenApiDocument;

const ORIGIN = 'http://localhost:5173';
const HOUR_MS = 3_600_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUSES = ['IN_RANGE', 'EXCURSION', 'NO_DATA'];

export interface ColdChainCall {
  method: string;
  path: string;
  query: Record<string, string>;
}

export interface ColdChainBackend {
  /** Serves the same service to another page too (add it after mockBackend of that page). */
  attach(other: Page | BrowserContext): Promise<void>;
  calls: ColdChainCall[];
  /** The `readings` requests, optionally of one refrigerator. */
  readingRequests(fridgeId?: string): ColdChainCall[];
  /** The calls whose path is exactly this one (`/api/v1/fridges`, `/api/v1/fridges/summary`...). */
  callsTo(path: string): ColdChainCall[];
  /** From now on every answer says «X-Data-Age: <seconds>» (the gateway served cached data); undefined clears it. */
  age(seconds: number | undefined): void;
  /** The next `times` requests of the list (`/fridges`) answer this status and change nothing. */
  failList(status: 500 | 503, times?: number): void;
  /** Every readings request of this refrigerator answers this status until cleared with null. */
  failReadings(fridgeId: string, status: 500 | 503 | null): void;
  /** The fleet the service holds, by label (default: the four refrigerators of the fixtures). */
  setFleet(fridges: readonly FridgeDashboardItem[]): void;
  /** Responses that did not match the contract: a bug of the mock or of the contract, so a test expects none. */
  violations(): string[];
}

const problemBody = (status: number, code: string, title: string, detail: string, path: string, extra: Record<string, unknown> = {}) => ({
  type: `https://yawar.ec/problems/${code}`,
  title,
  status,
  detail,
  instance: path,
  ...extra,
});

/** The roles of the token, read the way a gateway does: the payload only, the signature is not the mock's business. */
function rolesOf(authorization: string | undefined): string[] {
  const payload = authorization?.slice('Bearer '.length).split('.')[1];
  if (!payload) return [];
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { realm_access?: { roles?: string[] } };
  return claims.realm_access?.roles ?? [];
}

/** An integer query parameter within [min, max], or the default when absent; undefined when it is not valid. */
function intParam(value: string | null, fallback: number, min: number, max: number): number | undefined {
  if (value === null) return fallback;
  const number = Number(value);
  return /^\d+$/.test(value) && number >= min && number <= max ? number : undefined;
}

/** The counts of a fleet as the service takes them at one instant (one statement, so they add up). */
function overviewOf(fleet: readonly FridgeDashboardItem[]): FridgeOverview {
  const now = Date.parse(COLD_NOW);
  const count = (status: string) => fleet.filter((fridge) => fridge.status === status).length;
  const started = fleet.flatMap((fridge) => COLD_EXCURSIONS[fridge.id] ?? []).filter((item) => now - Date.parse(item.startedAt) <= 24 * HOUR_MS);
  return {
    generatedAt: COLD_NOW,
    fridges: fleet.length,
    byStatus: { excursion: count('EXCURSION'), inRange: count('IN_RANGE'), noData: count('NO_DATA') },
    silent: fleet.filter((fridge) => fridge.silent).length,
    openExcursions: fleet.filter((fridge) => fridge.openExcursion).length,
    openExceededAllowedTime: fleet.filter((fridge) => fridge.openExcursion?.exceededAllowedTime).length,
    startedLast24h: started.length,
  };
}

/**
 * A simulated ms-cold-chain behind the gateway of a test: the refrigerators, their excursions and their readings of the
 * fixtures, served by the rules of the PUBLISHED contract, written by hand and not by calling the client of the app: only the
 * logistics role (403 with an empty body to the rest, 401 without a token), `status` one of three, `page` and `size` (1 to 50),
 * a UUID in the path (400) of a fridge that exists (404 `fridge-not-found`), `from` before `to`, raw readings for at most 24
 * hours and buckets of 5 minutes for at most 31 days, excursions for at most 366 days, a period that ends now when `to` is
 * missing, oldest-first readings and newest-first excursions. Every body it serves is checked against the contract
 * (`violations()`).
 *
 * Add it AFTER `mockBackend`: its routes take priority for /api/v1/fridges, everything else is handed on to the first one.
 */
export async function coldChainBackend(page: Page | BrowserContext, { origin = ORIGIN }: { origin?: string } = {}): Promise<ColdChainBackend> {
  const CORS = {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'authorization,content-type,if-match,accept,idempotency-key',
    'Access-Control-Allow-Methods': 'GET,PUT,POST,DELETE,OPTIONS',
    'Access-Control-Expose-Headers': 'ETag,Location,X-Data-Age,Retry-After',
  };
  const calls: ColdChainCall[] = [];
  const violations: string[] = [];
  let dataAge: number | undefined;
  let listFailure = { status: 0, left: 0 };
  const readingFailures = new Map<string, number>();
  let fleet: FridgeDashboardItem[] = COLD_FRIDGES.map((fridge) => ({ ...fridge }));

  const check = (schema: string, body: unknown, where: string) => {
    for (const problem of validateAgainstSchema(CONTRACT, schema, body)) {
      violations.push(`${where}: ${problem}`);
      reportViolation('ms-cold-chain', where, problem);
    }
  };

  const handler = async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    const match = /^\/api\/v1\/fridges(?:\/([^/]+)(?:\/(excursions|readings))?)?$/.exec(path);
    if (!match || method === 'OPTIONS') return route.fallback();
    const [, segment, sub] = match;

    const headers = request.headers();
    calls.push({ method, path, query: Object.fromEntries(url.searchParams) });

    const reply = (schema: string, status: number, payload: unknown) => {
      check(schema, payload, `${method} ${path}`);
      return route.fulfill({
        status,
        headers: { ...CORS, 'Content-Type': 'application/json', ...(dataAge === undefined ? {} : { 'X-Data-Age': String(dataAge) }) },
        body: JSON.stringify(payload),
      });
    };
    const refuse = (status: number, code: string, title: string, detail: string, extra: Record<string, unknown> = {}) => {
      const payload = problemBody(status, code, title, detail, path, extra);
      check('Problem', payload, `${method} ${path} ${status}`);
      checkProblemText('ms-cold-chain', `${method} ${path}`, payload);
      return route.fulfill({ status, headers: { ...CORS, 'Content-Type': 'application/problem+json', ...(status === 503 ? { 'Retry-After': '0' } : {}) }, body: JSON.stringify(payload) });
    };
    const invalid = (detail: string, fields: string[]) => refuse(400, 'invalid-request', 'Solicitud no válida', detail, { fields });

    if (!headers.authorization?.startsWith('Bearer ')) return route.fulfill({ status: 401, headers: CORS });
    // Every operation of the dashboard is for logistics staff only: the rest get 403 with an empty body.
    if (!rolesOf(headers.authorization).includes('logistics')) return route.fulfill({ status: 403, headers: CORS });
    // POST /fridges (registering a fridge) is not part of this screen and is not simulated.
    if (method !== 'GET') return route.fallback();

    if (segment === undefined) {
      if (listFailure.left > 0) {
        listFailure.left -= 1;
        return refuse(listFailure.status, listFailure.status === 503 ? 'busy-try-again' : 'internal-error', 'Servicio no disponible', 'Inténtalo de nuevo.');
      }
      const status = url.searchParams.get('status');
      const size = intParam(url.searchParams.get('size'), 20, 1, 50);
      const requested = intParam(url.searchParams.get('page'), 0, 0, 10_000);
      if (status !== null && !STATUSES.includes(status)) return invalid('El estado no es válido.', ['status']);
      if (size === undefined || requested === undefined) return invalid('La página o el tamaño están fuera de rango.', ['page', 'size']);
      const matching = status === null ? fleet : fleet.filter((fridge) => fridge.status === status);
      return reply('FridgePage', 200, { items: matching.slice(requested * size, (requested + 1) * size), page: requested, size, total: matching.length });
    }

    if (segment === 'summary') return reply('FridgeOverview', 200, overviewOf(fleet));

    if (!UUID.test(segment)) return invalid('El identificador no es un UUID.', ['id']);
    const fridge = fleet.find((entry) => entry.id === segment.toLowerCase());
    if (!fridge) return refuse(404, 'fridge-not-found', 'Refrigerador no encontrado', 'No existe un refrigerador con ese identificador.');
    if (sub === undefined) return reply('FridgeDashboardItem', 200, fridge);

    const now = Date.parse(COLD_NOW);
    const to = url.searchParams.has('to') ? Date.parse(url.searchParams.get('to')!) : now;
    const defaultSpan = sub === 'excursions' ? 30 * 24 * HOUR_MS : HOUR_MS;
    const from = url.searchParams.has('from') ? Date.parse(url.searchParams.get('from')!) : to - defaultSpan;
    const size = intParam(url.searchParams.get('size'), sub === 'excursions' ? 20 : 50, 1, 50);
    const requested = intParam(url.searchParams.get('page'), 0, 0, sub === 'excursions' ? 10_000 : 100_000);
    if (Number.isNaN(from) || Number.isNaN(to)) return invalid('Un instante no es válido.', ['from', 'to']);
    if (size === undefined || requested === undefined) return invalid('La página o el tamaño están fuera de rango.', ['page', 'size']);
    if (from >= to) return invalid('from debe ser anterior a to.', ['from', 'to']);

    if (sub === 'excursions') {
      const status = url.searchParams.get('status');
      if (status !== null && status !== 'OPEN' && status !== 'CLOSED') return invalid('El estado no es válido.', ['status']);
      if (to - from > 366 * 24 * HOUR_MS) return invalid('El periodo es de a lo sumo 366 días.', ['from', 'to']);
      // Those that STARTED in [from, to), newest first, optionally only OPEN or CLOSED.
      const matching = (COLD_EXCURSIONS[fridge.id] ?? [])
        .filter((item) => Date.parse(item.startedAt) >= from && Date.parse(item.startedAt) < to && (status === null || item.status === status))
        .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
      return reply('ExcursionPage', 200, {
        fridgeId: fridge.id,
        from: new Date(from).toISOString(),
        to: new Date(to).toISOString(),
        items: matching.slice(requested * size, (requested + 1) * size),
        page: requested,
        size,
        total: matching.length,
      });
    }

    const resolution = url.searchParams.get('resolution') ?? 'raw';
    if (resolution !== 'raw' && resolution !== '5min') return invalid('La resolución no es válida.', ['resolution']);
    if (to - from > (resolution === '5min' ? 31 * 24 : 24) * HOUR_MS) return invalid('El periodo es más largo de lo que permite la resolución.', ['from', 'to']);
    const failure = readingFailures.get(fridge.id);
    if (failure) return refuse(failure, failure === 503 ? 'busy-try-again' : 'internal-error', 'Servicio no disponible', 'Inténtalo de nuevo.');

    const head = { fridgeId: fridge.id, from: new Date(from).toISOString(), to: new Date(to).toISOString(), resolution, page: requested, size };
    if (resolution === '5min') {
      const all = bucketsOf(fridge.id, new Date(from), new Date(to));
      return reply('ReadingsPage', 200, { ...head, total: all.length, buckets: all.slice(requested * size, (requested + 1) * size) });
    }
    const all = rawReadingsOf(fridge.id, new Date(from), new Date(to));
    return reply('ReadingsPage', 200, { ...head, total: all.length, readings: all.slice(requested * size, (requested + 1) * size) });
  };

  await page.route(API_CALLS, handler);

  return {
    attach: (other) => other.route(API_CALLS, handler),
    calls,
    readingRequests: (fridgeId) => calls.filter((call) => call.path.endsWith('/readings') && (fridgeId === undefined || call.path.includes(fridgeId))),
    callsTo: (path) => calls.filter((call) => call.path === path),
    age: (seconds) => {
      dataAge = seconds;
    },
    failList: (status, times = 1) => {
      listFailure = { status, left: times };
    },
    failReadings: (fridgeId, status) => {
      if (status === null) readingFailures.delete(fridgeId);
      else readingFailures.set(fridgeId, status);
    },
    setFleet: (fridges) => {
      fleet = fridges.map((fridge) => ({ ...fridge }));
    },
    violations: () => violations,
  };
}
