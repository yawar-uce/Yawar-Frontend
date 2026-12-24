import type { UnitChain } from '../traceability';
import { LEDGER_ROLES, TRACE_ROLES } from '../traceabilityAccess';
import { createInventoryBackend } from './inventoryBackend';
import {
  INTEGRITY_BROKEN,
  INTEGRITY_PARTIAL,
  INTEGRITY_VALID,
  LEDGER_EVENTS,
  summaryOfChain,
  TRACE_CHAINS,
  TRACEABILITY_PROBLEMS as PROBLEMS,
  tracePageOf,
  withoutDonor,
} from './traceabilityFixtures';

/**
 * A simulated ms-traceability written by hand from contracts/ms-traceability.openapi.yaml, in memory: the roles, the donor hidden
 * from logistics, the filters, the ledger, its check in two parts and its CSV. The unit tests of the screens use it as a `fetch`
 * and the end-to-end tests behind page.route (web/e2e-mock/traceabilityBackend.ts). Test code only
 * (subpath "./testing/traceabilityBackend").
 */
export interface TraceAnswer {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
  /** The schema of the contract the body must follow; none for the CSV and for an answer without a body. */
  schema?: string;
}

export interface TraceData {
  chains?: readonly UnitChain[];
  /** The ledger was altered: its check stops at INTEGRITY_BROKEN. */
  broken?: boolean;
}

const BASE = '/api/v1/traceability';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** The date in Ecuador (UTC-5, no summer time) of an instant. */
const localDate = (instant: string) => new Date(Date.parse(instant) - 5 * 3_600_000).toISOString().slice(0, 10);
const refused = (body: { status?: number }): TraceAnswer => ({ status: body.status!, body, schema: 'Problem' });
const invalid = (fields: string[]) => refused({ ...PROBLEMS.invalidRequest, fields } as { status?: number });

export function createTraceabilityService({ chains = TRACE_CHAINS, broken = false }: TraceData = {}) {
  const searchUnits = (query: URLSearchParams, page: number, size: number, seesDonor: boolean): TraceAnswer => {
    const names = ['unitId', 'donationId', 'requestId', 'donorId'];
    const wrong = names.filter((name) => query.has(name) && !UUID.test(query.get(name)!));
    if (wrong.length > 0) return invalid(wrong);
    if (query.has('donorId') && !seesDonor) return refused(PROBLEMS.donorFilter);
    const is = (name: string, ...values: Array<string | null | undefined>) => !query.has(name) || values.includes(query.get(name));
    const found = chains.filter(
      ({ unitId, donation, reservations }) =>
        is('unitId', unitId) &&
        is('donationId', donation?.donationId) &&
        is('donorId', donation?.donorId) &&
        is('requestId', ...reservations.map(({ requestId }) => requestId)),
    );
    const body = tracePageOf(found.map(summaryOfChain), page, size);
    return { status: 200, body: seesDonor ? body : withoutDonor(body), schema: 'UnitPage' };
  };

  const eventsOf = (query: URLSearchParams) =>
    LEDGER_EVENTS.filter(
      ({ eventType, aggregateId, occurredAt }) =>
        eventType === (query.get('eventType') ?? eventType) &&
        aggregateId === (query.get('aggregateId') ?? aggregateId) &&
        localDate(occurredAt) >= (query.get('from') ?? '') &&
        localDate(occurredAt) <= (query.get('to') ?? '9999'),
    );

  const exportEvents = (query: URLSearchParams): TraceAnswer => {
    const [from, to] = [query.get('from'), query.get('to')];
    if (!from || !to) return refused({ ...PROBLEMS.invalidRequest, fields: ['from', 'to'], code: 'date-range-required' } as { status?: number });
    if (Date.parse(to) - Date.parse(from) > 30 * 86_400_000) return refused(PROBLEMS.rangeTooLong);
    const columns = ['position', 'eventId', 'eventType', 'aggregateId', 'aggregateVersion', 'occurredAt', 'recordedAt', 'producer', 'correlationId', 'hash', 'previousHash', 'payload'] as const;
    const cell = (value: unknown) => `"${(typeof value === 'object' ? JSON.stringify(value) : String(value)).replaceAll('"', '""')}"`;
    const rows = eventsOf(query).map((event) => columns.map((column) => cell(event[column])).join(','));
    return {
      status: 200,
      body: [columns.map(cell).join(','), ...rows].join('\n'),
      headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="yawar-events-${from}-${to}.csv"` },
    };
  };

  const handle = (path: string, query: URLSearchParams, roles: readonly string[]): TraceAnswer => {
    const operation = path.slice(BASE.length);
    const isUnits = operation.startsWith('/units');
    const has = (allowed: readonly string[]) => roles.some((role) => allowed.includes(role));
    if (!has(isUnits ? TRACE_ROLES : LEDGER_ROLES)) return { status: 403 };
    const seesDonor = has(LEDGER_ROLES);

    const page = Number(query.get('page') ?? 0);
    const size = Number(query.get('size') ?? 20);
    if (!(Number.isInteger(size) && size >= 1 && size <= 50)) return invalid(['size']);
    const wrongDates = ['from', 'to'].filter((name) => query.has(name) && !DATE.test(query.get(name)!));
    if (wrongDates.length > 0) return invalid(wrongDates);

    if (operation === '/units') return searchUnits(query, page, size, seesDonor);
    if (isUnits) {
      const chain = chains.find(({ unitId }) => unitId === decodeURIComponent(operation.slice('/units/'.length)));
      return chain ? { status: 200, body: seesDonor ? chain : withoutDonor(chain), schema: 'UnitChain' } : refused({ ...PROBLEMS.unitNotFound, instance: path } as { status?: number });
    }
    if (operation === '/events') return { status: 200, body: tracePageOf(eventsOf(query), page, size), schema: 'EventPage' };
    if (operation === '/events/export') return exportEvents(query);
    const second = Number(query.get('fromPosition') ?? 1) >= INTEGRITY_PARTIAL.nextPosition!;
    return { status: 200, body: !second ? INTEGRITY_PARTIAL : broken ? { ...INTEGRITY_BROKEN, checkedRows: 31 } : { ...INTEGRITY_VALID, checkedRows: 41 }, schema: 'IntegrityReport' };
  };

  return { handle };
}

export interface ServeTraceability extends TraceData {
  roles: readonly string[];
  /** Answers a call instead of the simulated API when it returns a response. */
  intercept?: (path: string, query: URLSearchParams) => Response | undefined | Promise<Response | undefined>;
}

/** The simulated service as a `fetch`; the calls of other services go to the simulated inventory (the names of the banks). */
export function createTraceabilityBackend({ roles, intercept, ...data }: ServeTraceability) {
  const service = createTraceabilityService(data);
  const inventory = createInventoryBackend();
  const calls: string[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    if (!url.pathname.startsWith(BASE)) return inventory.fetch(input, init);
    calls.push(url.pathname.slice(BASE.length) + url.search);
    const custom = await intercept?.(url.pathname, url.searchParams);
    if (custom) return custom;
    const { status, body, headers } = service.handle(url.pathname, url.searchParams, roles);
    if (body === undefined) return new Response(null, { status });
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
      status,
      headers: { 'Content-Type': status < 400 ? 'application/json' : 'application/problem+json', ...headers },
    });
  };
  /** The calls of the traceability, in order, as «/path?query» under /api/v1/traceability. */
  return { fetch, log: (): readonly string[] => calls };
}
