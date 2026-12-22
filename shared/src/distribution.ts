import type { ApiClient, ApiResponse } from './api';
import { isIdempotencyKey } from './idempotencyKey';
import { ifMatchOf, type BloodType, type UnitComponent } from './inventory';

/**
 * The blood requests of the hospitals (ms-distribution), typed exactly as contracts/ms-distribution.openapi.yaml describes them
 * (distribution.contract.test.ts keeps both equal). Staff code: import it from `@yawar/shared/distribution`.
 *
 * The SERVER orders the lists, decides the transitions and says when a reservation is about to run out. Stock is reserved,
 * dispatched and delivered in the background: a create, a dispatch and a delivery answer 202 with the request as it is now, and
 * `pendingStep` says what is being waited for (see distributionSettle.ts).
 */

/** In the order of the contract, from the least urgent. */
export const REQUEST_PRIORITIES = ['ROUTINE', 'URGENT', 'EMERGENCY'] as const;
export type RequestPriority = (typeof REQUEST_PRIORITIES)[number];

/** PENDING → RESERVED → DISPATCHED → DELIVERED; or REJECTED, CANCELLED or FAILED. */
export const REQUEST_STATUSES = ['PENDING', 'RESERVED', 'DISPATCHED', 'DELIVERED', 'REJECTED', 'CANCELLED', 'FAILED'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

/** Why a request is in its status. A newer server may send one this client does not know. */
export const STATUS_REASONS = [
  'INSUFFICIENT_STOCK',
  'SAGA_TIMEOUT',
  'CANCELLED_BY_HOSPITAL',
  'UNIT_BLOCKED',
  'UNIT_DISCARDED',
  'RESERVATION_EXPIRED',
  'RESERVATION_ABANDONED',
  'UNIT_NOT_ELIGIBLE',
  'RESERVATION_NOT_FOUND',
  'INVALID_RESERVATION_STATE',
  'RELEASED_BEFORE_RESERVED',
  'UNITS_ALREADY_LEFT',
] as const;
export type StatusReason = (typeof STATUS_REASONS)[number];

/** The step ms-inventory has not answered yet. */
export const PENDING_STEPS = ['RESERVE', 'DISPATCH', 'DELIVER'] as const;
export type PendingStep = (typeof PENDING_STEPS)[number];

export interface RequestUnit {
  unitId: string;
  /** Site that holds the unit. */
  bankId: string;
  expiresAt: string;
}

/** Schema Request. */
export interface BloodRequest {
  id: string;
  /** The claim `site` of the users of the hospital, e.g. `quito-hcam`. */
  hospitalCode: string;
  bloodType: BloodType;
  component: UnitComponent;
  quantity: number;
  priority: RequestPriority;
  status: RequestStatus;
  statusReason?: StatusReason | null;
  /** Null when nothing is being waited for, and also while a PENDING request waits its turn to be reserved. */
  pendingStep?: PendingStep | null;
  attempts: number;
  reservationId?: string | null;
  /** Only when RESERVED: until when the units are held (UTC). */
  reservedUntil?: string | null;
  /** The units are held for less than five more minutes: the server decides it. */
  reservationExpiringSoon: boolean;
  units: RequestUnit[];
  createdAt: string;
  updatedAt: string;
  /** The ETag of the request is `"<version>"`. */
  version: number;
}

/** Schema RequestPage: a hospital gets its own, the newest first; staff get a work queue, by priority and then age. */
export interface BloodRequestPage {
  items: BloodRequest[];
  page: number;
  size: number;
  totalItems: number;
  totalPages: number;
}

/** One change of status (schema RequestStatusChange); from PENDING to PENDING is a new attempt to reserve units. */
export interface RequestStatusChange {
  /** Null in the first entry: the request was created. */
  from?: RequestStatus | null;
  to: RequestStatus;
  reason?: StatusReason | null;
  /** The user id of the person, or `system`. */
  actor: string;
  at: string;
}

/** Schema RequestHistoryPage, the oldest change first. */
export interface RequestHistoryPage {
  requestId: string;
  items: RequestStatusChange[];
  page: number;
  size: number;
  totalItems: number;
  totalPages: number;
}

/** Schema CreateRequest. */
export interface CreateBloodRequest {
  /** Only logistics names it (a registered hospital); a hospital leaves it out. */
  hospitalCode?: string;
  bloodType: BloodType;
  component: UnitComponent;
  /** 1 to 50: all the units are reserved or none. */
  quantity: number;
  priority: RequestPriority;
}

export const MAX_QUANTITY = 50;
export const REQUEST_PAGE_SIZE = 20;

const BASE = '/api/v1/requests';

const isInt = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max;

function pathOf(id: string): `/${string}` {
  if (id === '') throw new RangeError('A request is required');
  return `${BASE}/${encodeURIComponent(id)}`;
}

function pageQuery(query: URLSearchParams, page: number, size: number): string {
  if (!isInt(page, 0, 10_000)) throw new RangeError('The page must be an integer from 0 to 10000');
  if (!isInt(size, 1, 50)) throw new RangeError('The size must be an integer from 1 to 50');
  query.set('page', String(page));
  query.set('size', String(size));
  return query.toString();
}

/**
 * Asks for blood units (hospital, or logistics for the hospital it names): 202 with the request as it is now. `key` is the
 * Idempotency-Key of this intent: the SAME key for every retry of it.
 */
export function createRequest(api: ApiClient, body: CreateBloodRequest, key: string): Promise<ApiResponse<BloodRequest>> {
  if (!isIdempotencyKey(key)) throw new RangeError('The Idempotency-Key is not valid');
  if (!isInt(body.quantity, 1, MAX_QUANTITY)) throw new RangeError(`The quantity must be an integer from 1 to ${MAX_QUANTITY}`);
  const { hospitalCode, ...rest } = body;
  return api.request<BloodRequest>(BASE, { method: 'POST', body: hospitalCode ? { ...rest, hospitalCode } : rest, headers: { 'Idempotency-Key': key } });
}

export interface ListRequestsOptions {
  statuses?: readonly RequestStatus[];
  priority?: RequestPriority;
  /** From 0. */
  page?: number;
  /** 1 to 50. */
  size?: number;
  signal?: AbortSignal;
}

/** The requests the caller may see, in the order of the server. */
export function listRequests(api: ApiClient, { statuses = [], priority, page = 0, size = REQUEST_PAGE_SIZE, signal }: ListRequestsOptions = {}): Promise<ApiResponse<BloodRequestPage>> {
  const query = new URLSearchParams();
  for (const status of statuses) query.append('status', status);
  if (priority) query.set('priority', priority);
  return api.request<BloodRequestPage>(`${BASE}?${pageQuery(query, page, size)}`, { signal });
}

/** One request; `etag` is the version to send in If-Match. 404 `request-not-found` also for one of another hospital. */
export function getRequest(api: ApiClient, id: string, signal?: AbortSignal): Promise<ApiResponse<BloodRequest>> {
  return api.request<BloodRequest>(pathOf(id), { signal });
}

/** The timeline of one request, the oldest change first. */
export function getRequestHistory(
  api: ApiClient,
  id: string,
  { page = 0, size = 50, signal }: { page?: number; size?: number; signal?: AbortSignal } = {},
): Promise<ApiResponse<RequestHistoryPage>> {
  return api.request<RequestHistoryPage>(`${pathOf(id)}/history?${pageQuery(new URLSearchParams(), page, size)}`, { signal });
}

const write = (action: string) => (api: ApiClient, id: string, etag: string) =>
  api.request<BloodRequest>(`${pathOf(id)}/${action}`, { method: 'POST', headers: { 'If-Match': ifMatchOf(etag) } });

/** Cancels a PENDING or RESERVED request (hospital): 200. */
export const cancelRequest = write('cancel');
/** Sends the units of a RESERVED request (logistics): 202, `pendingStep` DISPATCH until ms-inventory confirms. */
export const dispatchRequest = write('dispatch');
/** Confirms that the hospital received a DISPATCHED request (logistics): 202, `pendingStep` DELIVER. */
export const deliverRequest = write('deliver');
