import type { Thresholds, ThresholdsRequest, Unit, UnitStatusChange } from '../inventory';
import { POINTS_PAGE_ONLY } from './appointmentsFixtures';
import { COLD_FRIDGES, fridgePageOf } from './coldChainFixtures';
import {
  historyOf,
  historyPageOf,
  INVENTORY_NOW,
  INVENTORY_THRESHOLDS,
  INVENTORY_UNITS,
  PROBLEM_RATE_LIMIT,
  PROBLEM_STALE_THRESHOLDS,
  PROBLEM_STALE_UNIT,
  PROBLEM_UNIT_NOT_FOUND,
  STAFF_ACTOR,
  statusChange,
  stockOf,
  summaryOf,
  unitPageOf,
  type UnitFilters,
} from './inventoryFixtures';

/**
 * A simulated ms-inventory behind the API Gateway, as a `fetch`: it keeps units, their histories and the thresholds in memory,
 * answers the nine operations with the fixtures, checks If-Match as the service does (412 for a version that is not current, a
 * new ETag after every write) and adds an entry to the history of a unit with every write of it. The screen tests give it to the real API client. Test code only (subpath "./testing/inventoryBackend").
 */
export const json = (body: unknown, headers: Record<string, string> = {}, status = 200) => Response.json(body, { status, headers });
export const problem = (body: { status?: number }, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status: body.status ?? 500, headers: { 'Content-Type': 'application/problem+json', ...headers } });
/**
 * An answer that is not of an operation, as the real stack gives it: a 401 or a 403 has no body, a 429 is the problem of the limit
 * per user, and a 503 or a 504 is the gateway's (`about:blank`, no code). A 503 says «Retry-After: 0» so the automatic retry of a
 * read waits no time.
 */
export const gateway = (status: number, headers: Record<string, string> = {}) => {
  if (status === 401 || status === 403) return new Response(null, { status, headers });
  if (status === 429) return problem(PROBLEM_RATE_LIMIT, headers);
  return problem({ type: 'about:blank', status } as { status: number }, status === 503 ? { 'Retry-After': '0', ...headers } : headers);
};

export interface Sent {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
  ifMatch: string | null;
}

export interface Serve {
  units?: readonly Unit[];
  thresholds?: Thresholds;
  /** The history of some units, by unit id; the others get the one of the fixtures (`historyOf`). */
  histories?: Readonly<Record<string, readonly UnitStatusChange[]>>;
  /** Answers a request instead of the simulated API when it returns a response. */
  intercept?: (sent: Sent) => Response | undefined | Promise<Response | undefined>;
}

const filtersOfQuery = (query: URLSearchParams): UnitFilters => ({
  bloodType: (query.get('bloodType') ?? undefined) as UnitFilters['bloodType'],
  component: (query.get('component') ?? undefined) as UnitFilters['component'],
  status: (query.get('status') ?? undefined) as UnitFilters['status'],
  bankId: query.get('bankId') ?? undefined,
  expiringWithinDays: query.has('expiringWithinDays') ? Number(query.get('expiringWithinDays')) : undefined,
});

export function createInventoryBackend(serve: Serve = {}) {
  const units = new Map((serve.units ?? INVENTORY_UNITS).map((unit) => [unit.id, { ...unit }]));
  let thresholds: Thresholds = { ...(serve.thresholds ?? INVENTORY_THRESHOLDS) };
  const histories = new Map<string, UnitStatusChange[]>();
  const historyFor = (unit: Unit) => {
    if (!histories.has(unit.id)) histories.set(unit.id, [...(serve.histories?.[unit.id] ?? historyOf(unit))]);
    return histories.get(unit.id)!;
  };
  const sent: Sent[] = [];

  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    const request: Sent = {
      method: init?.method ?? 'GET',
      path: url.pathname,
      query: url.searchParams,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      ifMatch: new Headers(init?.headers).get('If-Match'),
    };
    sent.push(request);
    const custom = await serve.intercept?.(request);
    if (custom) return custom;

    const all = [...units.values()];
    if (request.path === '/api/v1/donation-points') return json(POINTS_PAGE_ONLY);
    if (request.path === '/api/v1/fridges') return json(fridgePageOf(COLD_FRIDGES, 0, 50));
    if (request.path === '/api/v1/stock') return json(stockOf(all, filtersOfQuery(url.searchParams), undefined, thresholds));
    if (request.path === '/api/v1/stock/summary') return json(summaryOf(all, thresholds, url.searchParams.get('bankId') ?? undefined));
    if (request.path === '/api/v1/units') return json(unitPageOf(all, Number(url.searchParams.get('page')), Number(url.searchParams.get('size')), filtersOfQuery(url.searchParams)));
    if (request.path === '/api/v1/thresholds') {
      if (request.method === 'GET') return json(thresholds, { ETag: `"${thresholds.version}"` });
      if (request.ifMatch !== `"${thresholds.version}"`) return problem(PROBLEM_STALE_THRESHOLDS);
      const body = request.body as ThresholdsRequest;
      thresholds = { defaultMinimum: body.defaultMinimum, rules: body.rules.map((rule) => ({ bankId: null, ...rule })), version: thresholds.version + 1 };
      return json(thresholds, { ETag: `"${thresholds.version}"` });
    }
    const match = /^\/api\/v1\/units\/([^/]+)(\/state|\/release|\/history)?$/.exec(request.path);
    if (match) {
      const unit = units.get(match[1]);
      if (!unit) return problem(PROBLEM_UNIT_NOT_FOUND);
      if (match[2] === '/history') return json(historyPageOf(unit.id, historyFor(unit), Number(url.searchParams.get('page')), Number(url.searchParams.get('size'))));
      if (request.method === 'GET') return json(unit, { ETag: `"${unit.version}"` });
      if (request.ifMatch !== `"${unit.version}"`) return problem(PROBLEM_STALE_UNIT);
      const body = (request.body ?? {}) as Record<string, string | null | undefined>;
      const next: Unit =
        match[2] === '/release'
          ? { ...unit, status: 'AVAILABLE', bloodType: (body.bloodType as Unit['bloodType']) ?? unit.bloodType, fridgeId: body.fridgeId ?? unit.fridgeId, version: unit.version + 1 }
          : body.status === 'DISCARDED'
            ? { ...unit, status: 'DISCARDED', discardReason: body.reason as Unit['discardReason'], discardNote: body.note ?? null, version: unit.version + 1 }
            : { ...unit, status: 'QUARANTINE', version: unit.version + 1 };
      // The service writes the change in the same transaction: who, when, and the reason and the note of a discard or a quarantine.
      historyFor(unit).push(
        statusChange(next.status, INVENTORY_NOW, {
          from: unit.status,
          actor: STAFF_ACTOR,
          reason: next.status === 'DISCARDED' ? next.discardReason : next.status === 'QUARANTINE' ? 'MANUAL' : null,
          note: next.status === 'AVAILABLE' ? null : (body.note ?? null),
        }),
      );
      units.set(unit.id, next);
      return json(next, { ETag: `"${next.version}"` });
    }
    return new Response(null, { status: 404 });
  };

  /** The inventory requests, in order, as «METHOD /path?query». The catalogue of points and the fridges are left out. */
  const requests = () =>
    sent
      .filter((request) => !['/api/v1/donation-points', '/api/v1/fridges'].includes(request.path))
      .map((request) => `${request.method} ${request.path.replace('/api/v1', '')}${request.query.toString() === '' ? '' : `?${request.query.toString()}`}`);
  /** The writes, with their body and their If-Match. */
  const writes = () => sent.filter((request) => request.method !== 'GET');
  /** Replaces a unit behind the back of the screen, as another person's write would (its version moves on). */
  const change = (id: string, fields: Partial<Unit>) => {
    const unit = units.get(id);
    if (unit) units.set(id, { ...unit, ...fields, version: unit.version + 1 });
  };
  /** Replaces the thresholds behind the back of the screen, as another administrator's save would (the version moves on). */
  const replaceThresholds = (next: Pick<Thresholds, 'defaultMinimum' | 'rules'>) => {
    thresholds = { ...next, version: thresholds.version + 1 };
  };
  return { fetch, sent, requests, writes, change, replaceThresholds, unit: (id: string) => units.get(id), thresholds: () => thresholds, history: (id: string) => histories.get(id) };
}

export type InventoryBackend = ReturnType<typeof createInventoryBackend>;
