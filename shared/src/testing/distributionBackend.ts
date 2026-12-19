import { REQUEST_PRIORITIES, REQUEST_STATUSES, type BloodRequest, type RequestStatusChange } from '../distribution';
import { HOSPITALS } from '../hospitals';
import { isIdempotencyKey } from '../idempotencyKey';
import { BLOOD_TYPES, UNIT_COMPONENTS } from '../inventory';
import {
  byNewest,
  byQueue,
  DISTRIBUTION_NOW,
  DISTRIBUTION_PROBLEMS as PROBLEMS,
  DISTRIBUTION_REQUESTS,
  HOSPITAL_QUITO,
  REQUEST_RESERVED,
  requestChange,
  requestHistoryOf,
  requestHistoryPageOf,
  requestPageOf,
} from './distributionFixtures';
import { createInventoryBackend } from './inventoryBackend';
import { STAFF_ACTOR } from './inventoryFixtures';

/**
 * A simulated ms-distribution written by hand from contracts/ms-distribution.openapi.yaml, in memory: the roles, the hospital of
 * the caller, the Idempotency-Key, If-Match, the transitions and the order of the lists. The unit tests of the screens use it as
 * a `fetch` (createDistributionBackend) and the end-to-end tests behind page.route (web/e2e-mock/distributionBackend.ts). Test
 * code only (subpath "./testing/distributionBackend").
 */
export interface DistributionCall {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
  ifMatch: string | null;
  idempotencyKey: string | null;
}

export interface Caller {
  roles: readonly string[];
  /** The claim `site` of a hospital user. */
  site?: string;
  sub?: string;
}

export interface Answer {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
  /** The schema of the contract the body must follow; none for an answer of the gateway. */
  schema?: string;
}

/**
 * How ms-inventory answers the steps asked for through the simulated API: `answers` (the first read of a new request finds the
 * step asked for and the second its result; the first read of a dispatch or a delivery, its result), `silent` (the step stays
 * pending), `queued` (a new request keeps waiting its turn) or `no-stock` (a new request is rejected).
 */
export type Saga = 'answers' | 'silent' | 'queued' | 'no-stock';

const READERS = ['hospital', 'logistics', 'administrator', 'auditor'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isInt = (value: string, min: number, max: number) => /^\d+$/.test(value) && Number(value) >= min && Number(value) <= max;
const has = (list: readonly unknown[], value: unknown) => list.includes(value);

export function createDistributionService({ requests = DISTRIBUTION_REQUESTS, saga = 'answers' }: { requests?: readonly BloodRequest[]; saga?: Saga } = {}) {
  const stored = new Map<string, BloodRequest>(requests.map((request) => [request.id, { ...request }]));
  const histories = new Map<string, RequestStatusChange[]>(requests.map((request) => [request.id, requestHistoryOf(request)]));
  const keys = new Map<string, { id: string; body: string }>();
  const moving = new Set<string>();

  /** A change of the request; `change` also writes its entry of the history. */
  const put = (id: string, fields: Partial<BloodRequest>, change?: Partial<RequestStatusChange>): BloodRequest => {
    const before = stored.get(id)!;
    const next = { ...before, ...fields, updatedAt: DISTRIBUTION_NOW, version: before.version + 1 };
    stored.set(id, next);
    if (change) histories.get(id)!.push(requestChange(next.status, DISTRIBUTION_NOW, { from: before.status, reason: next.statusReason ?? null, ...change }));
    return next;
  };

  /** One answer of ms-inventory, when a step asked for here is pending. */
  const advance = (id: string): void => {
    const request = stored.get(id);
    if (!request || !moving.has(id) || saga === 'queued') return;
    if (request.status === 'PENDING' && !request.pendingStep) {
      put(id, { pendingStep: 'RESERVE', attempts: request.attempts + 1 });
      return;
    }
    if (saga === 'silent') return;
    moving.delete(id);
    const { reservationId, reservedUntil, units } = REQUEST_RESERVED;
    if (request.status === 'PENDING' && saga === 'no-stock') put(id, { status: 'REJECTED', statusReason: 'INSUFFICIENT_STOCK', pendingStep: null }, {});
    else if (request.status === 'PENDING') put(id, { status: 'RESERVED', pendingStep: null, reservationId, reservedUntil, units }, {});
    else if (request.pendingStep === 'DISPATCH') put(id, { status: 'DISPATCHED', pendingStep: null, reservedUntil: null, reservationExpiringSoon: false }, {});
    else put(id, { status: 'DELIVERED', pendingStep: null }, {});
  };

  const refuse = (problem: object, path: string): Answer => ({ status: (problem as { status: number }).status, body: { ...problem, instance: path }, schema: 'Problem' });
  /** Without the role: no body, like the real service. */
  const forbidden: Answer = { status: 403, body: undefined };
  const one = (request: BloodRequest, status = 200): Answer => ({ status, body: request, schema: 'Request', headers: { ETag: `"${request.version}"` } });

  function create(call: DistributionCall, isHospital: boolean, site: string, sub: string): Answer {
    const { path, idempotencyKey } = call;
    const sent = (call.body ?? {}) as Partial<BloodRequest>;
    const fields = [
      ...(has(BLOOD_TYPES, sent.bloodType) ? [] : ['bloodType']),
      ...(has(UNIT_COMPONENTS, sent.component) ? [] : ['component']),
      ...(isHospital || sent.hospitalCode ? [] : ['hospitalCode']),
      ...(has(REQUEST_PRIORITIES, sent.priority) ? [] : ['priority']),
      ...(isInt(String(sent.quantity), 1, 50) ? [] : ['quantity']),
    ];
    if (fields.length > 0) return refuse({ ...PROBLEMS.invalidRequest, fields }, path);
    // The body is read before the key.
    if (!idempotencyKey) return refuse(PROBLEMS.keyRequired, path);
    if (!isIdempotencyKey(idempotencyKey)) return refuse(PROBLEMS.keyInvalid, path);
    if (isHospital && sent.hospitalCode && sent.hospitalCode !== site) return refuse(PROBLEMS.notAllowed, path);
    if (!isHospital && !HOSPITALS.some(({ code }) => code === sent.hospitalCode)) return refuse(PROBLEMS.unknownHospital, path);

    const hospitalCode = isHospital ? site : sent.hospitalCode!;
    const key = `${hospitalCode}|${idempotencyKey}`;
    const body = JSON.stringify(sent);
    const before = keys.get(key);
    if (before) return before.body === body ? one(stored.get(before.id)!, 202) : refuse(PROBLEMS.keyReused, path);
    const id = `b100000${keys.size + 1}-0000-4000-8000-000000000001`;
    const created: BloodRequest = {
      ...(sent as Pick<BloodRequest, 'bloodType' | 'component' | 'quantity' | 'priority'>),
      id,
      hospitalCode,
      status: 'PENDING',
      statusReason: null,
      pendingStep: null,
      attempts: 0,
      reservationId: null,
      reservedUntil: null,
      reservationExpiringSoon: false,
      units: [],
      createdAt: DISTRIBUTION_NOW,
      updatedAt: DISTRIBUTION_NOW,
      version: 0,
    };
    stored.set(id, created);
    histories.set(id, [requestChange('PENDING', DISTRIBUTION_NOW, { actor: sub })]);
    keys.set(key, { id, body });
    moving.add(id);
    return one(created, 202);
  }

  function write(call: DistributionCall, found: BloodRequest, action: string, sub: string): Answer {
    const { path, ifMatch } = call;
    if (ifMatch === null) return refuse(PROBLEMS.ifMatchRequired, path);
    if (ifMatch !== `"${found.version}"`) return refuse(PROBLEMS.stale, path);
    if (found.pendingStep && found.pendingStep !== 'RESERVE') return refuse({ ...PROBLEMS.inProgress, pendingStep: found.pendingStep }, path);
    const transition = (to: string) => refuse({ ...PROBLEMS.transition, from: found.status, to }, path);
    if (action === 'cancel') {
      if (found.status !== 'PENDING' && found.status !== 'RESERVED') return transition('CANCELLED');
      moving.delete(found.id);
      return one(
        put(found.id, { status: 'CANCELLED', statusReason: 'CANCELLED_BY_HOSPITAL', pendingStep: null, reservedUntil: null, reservationExpiringSoon: false, units: [] }, { actor: sub }),
      );
    }
    const dispatching = action === 'dispatch';
    if (found.status !== (dispatching ? 'RESERVED' : 'DISPATCHED')) return transition(dispatching ? 'DISPATCHED' : 'DELIVERED');
    moving.add(found.id);
    return one(put(found.id, { pendingStep: dispatching ? 'DISPATCH' : 'DELIVER' }), 202);
  }

  function handle(call: DistributionCall, { roles, site = HOSPITAL_QUITO, sub = STAFF_ACTOR }: Caller): Answer {
    const { method, path, query } = call;
    const [, segment, action] = /^\/api\/v1\/requests(?:\/([^/]+)(?:\/(history|cancel|dispatch|deliver))?)?$/.exec(path) ?? [];
    const isHospital = roles.includes('hospital');
    const needed = method === 'GET' ? READERS : segment === undefined ? ['hospital', 'logistics'] : action === 'cancel' ? ['hospital'] : ['logistics'];
    if (!roles.some((role) => needed.includes(role))) return forbidden;
    if (isHospital && site === '') return refuse(PROBLEMS.siteMissing, path);

    const page = query.get('page') ?? '0';
    const size = query.get('size') ?? (action === 'history' ? '50' : '20');
    const fields = [
      ...(isInt(page, 0, 10_000) ? [] : ['page']),
      ...(query.has('priority') && !has(REQUEST_PRIORITIES, query.get('priority')) ? ['priority'] : []),
      ...(isInt(size, 1, 50) ? [] : ['size']),
      ...(query.getAll('status').every((status) => has(REQUEST_STATUSES, status)) ? [] : ['status']),
      ...(segment !== undefined && !UUID.test(segment) ? ['id'] : []),
    ];
    if (fields.length > 0) return refuse({ ...PROBLEMS.invalidRequest, fields }, path);

    if (segment === undefined) {
      if (method !== 'GET') return create(call, isHospital, site, sub);
      const asked = query.getAll('status');
      const matching = [...stored.values()].filter(
        (request) =>
          (!isHospital || request.hospitalCode === site) && (asked.length === 0 || asked.includes(request.status)) && (!query.has('priority') || request.priority === query.get('priority')),
      );
      return { status: 200, body: requestPageOf(isHospital ? byNewest(matching) : byQueue(matching), Number(page), Number(size)), schema: 'RequestPage' };
    }
    const found = stored.get(segment);
    if (!found || (isHospital && found.hospitalCode !== site)) return refuse(PROBLEMS.notFound, path);
    if (method !== 'GET') return write(call, found, action, sub);
    if (action === 'history') return { status: 200, body: requestHistoryPageOf(segment, histories.get(segment)!, Number(page), Number(size)), schema: 'RequestHistoryPage' };
    advance(segment);
    return one(stored.get(segment)!);
  }

  return {
    handle,
    request: (id: string) => stored.get(id),
    all: () => [...stored.values()],
    /** Somebody else, or the service itself, changes the request behind the back of the screen: its version moves on. */
    change: (id: string, fields: Partial<BloodRequest>) => put(id, fields, fields.status ? {} : undefined),
  };
}

export interface ServeDistribution {
  caller: Caller;
  requests?: readonly BloodRequest[];
  saga?: Saga;
  /** Answers a call (also one of the stock) instead of the simulated services when it returns a response. */
  intercept?: (call: DistributionCall) => Response | undefined;
}

/** The simulated service as a `fetch` for the real API client; everything but the requests is served by the simulated inventory. */
export function createDistributionBackend({ caller, requests, saga, intercept }: ServeDistribution) {
  const service = createDistributionService({ requests, saga });
  const inventory = createInventoryBackend();
  const calls: DistributionCall[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    const sent = new Headers(init?.headers);
    const call: DistributionCall = {
      method: init?.method ?? 'GET',
      path: url.pathname,
      query: url.searchParams,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      ifMatch: sent.get('If-Match'),
      idempotencyKey: sent.get('Idempotency-Key'),
    };
    const isRequest = call.path.startsWith('/api/v1/requests');
    if (isRequest) calls.push(call);
    const custom = intercept?.(call);
    if (custom) return custom;
    if (!isRequest) return inventory.fetch(input, init);
    const { status, body, headers } = service.handle(call, caller);
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': status < 400 ? 'application/json' : 'application/problem+json', ...headers } });
  };
  /** The calls of the requests, in order, as «METHOD /path?query». */
  const log = () => calls.map(({ method, path, query }) => `${method} ${path.replace('/api/v1', '')}${query.toString() === '' ? '' : `?${query.toString()}`}`);
  return { ...service, fetch, calls, log, writes: () => calls.filter(({ method }) => method !== 'GET') };
}
