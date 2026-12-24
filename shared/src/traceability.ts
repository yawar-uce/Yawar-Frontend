import type { ApiClient, ApiFile, ApiResponse } from './api';

/**
 * The traceability (ms-traceability): the chain of a blood unit, from the donation to the hospital, and the ledger of events it
 * is built from, typed exactly as contracts/ms-traceability.openapi.yaml says (traceability.contract.test.ts keeps both equal).
 * Read-only: no operation has an ETag or an Idempotency-Key. Staff code: import it from `@yawar/shared/traceability`.
 *
 * `donorId` is ABSENT for logistics (not null): the service leaves it out and the filter answers 403.
 */
export const UNIT_STATES = ['QUARANTINE', 'AVAILABLE', 'RESERVED', 'IN_TRANSIT', 'DELIVERED', 'DISCARDED', 'UNKNOWN'] as const;
export type UnitState = (typeof UNIT_STATES)[number];

/** A link of the chain without its event (schema MissingLink). */
export const MISSING_LINKS = ['DONATION', 'REGISTRATION', 'RESERVATION', 'REQUEST', 'DISPATCH', 'EXCURSION'] as const;
export type MissingLink = (typeof MISSING_LINKS)[number];

export const RESERVATION_STATUSES = ['RESERVED', 'DISPATCHED', 'DELIVERED', 'RELEASED', 'UNKNOWN'] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

/** Why the first broken row of the ledger is broken (schema IntegrityReport). */
export const BROKEN_REASONS = ['HASH_MISMATCH', 'BROKEN_LINK', 'MISSING_POSITION'] as const;
export type BrokenReason = (typeof BROKEN_REASONS)[number];

export interface Page<Item> {
  items: Item[];
  /** From 0. */
  page: number;
  size: number;
  totalItems: number;
  totalPages: number;
}

/** One unit in a list (schema UnitSummary). */
export interface UnitSummary {
  unitId: string;
  donationId?: string | null;
  donorId?: string | null;
  component?: string | null;
  bloodType?: string | null;
  state: UnitState;
  stateReason?: string | null;
  hospitalCode?: string | null;
  requestId?: string | null;
  complete: boolean;
  missingLinks: MissingLink[];
  lastEventAt: string;
}

export interface Donation {
  donationId: string;
  donorId?: string | null;
  appointmentId?: string | null;
  pointId?: string | null;
  donatedAt?: string | null;
}

export interface Excursion {
  excursionId: string;
  fridgeId?: string | null;
  fridgeLabel?: string | null;
  startedAt?: string | null;
  endedAt?: string | null;
  exceededAllowedTime?: boolean | null;
  minTemperature?: number | null;
  maxTemperature?: number | null;
  /** True when this excursion blocked or discarded the unit. */
  affectedUnit: boolean;
  demo?: boolean | null;
}

export interface UnitReservation {
  reservationId: string;
  requestId?: string | null;
  hospitalCode?: string | null;
  status: ReservationStatus;
  reservedAt?: string | null;
  dispatchedAt?: string | null;
  deliveredAt?: string | null;
  releasedAt?: string | null;
  releaseReason?: string | null;
}

/** Where the unit went or is going: only once it was dispatched. */
export interface Destination {
  hospitalCode?: string | null;
  requestId?: string | null;
  reservationId: string;
  dispatchedAt?: string | null;
  deliveredAt?: string | null;
}

export interface TimelineEvent {
  /** Position in the ledger: the order of arrival, not of the facts. */
  position: number;
  eventId: string;
  eventType: string;
  producer: string;
  occurredAt: string;
}

/** Everything known about one unit (schema UnitChain). */
export interface UnitChain {
  unitId: string;
  component?: string | null;
  bloodType?: string | null;
  state: UnitState;
  stateReason?: string | null;
  bankId?: string | null;
  fridgeId?: string | null;
  collectedAt?: string | null;
  expiresAt?: string | null;
  complete: boolean;
  missingLinks: MissingLink[];
  donation?: Donation | null;
  excursions: Excursion[];
  reservations: UnitReservation[];
  destination?: Destination | null;
  timeline: TimelineEvent[];
}

/** One row of the ledger (schema LedgerEvent). */
export interface LedgerEvent extends TimelineEvent {
  aggregateId: string;
  aggregateVersion: number;
  recordedAt: string;
  correlationId: string;
  payload: Record<string, unknown>;
  previousHash: string;
  hash: string;
}

/** The result of one check of the hash chain (schema IntegrityReport). */
export interface IntegrityReport {
  valid: boolean;
  /** The end of the ledger was reached, or a broken row was found. */
  finished: boolean;
  checkedRows: number;
  lastPosition: number;
  nextPosition?: number | null;
  firstBrokenPosition?: number | null;
  reason?: BrokenReason | null;
  checkedAt: string;
}

export const TRACE_PAGE_SIZE = 20;
export const TRACE_PAGE_SIZE_MAX = 50;
export const TRACE_PAGE_MAX = 10_000;

export interface UnitSearch {
  unitId?: string;
  donationId?: string;
  requestId?: string;
  /** Auditor and administrator only: 403 `donor-filter-not-allowed` for logistics. */
  donorId?: string;
  page?: number;
  size?: number;
}

export interface EventFilters {
  eventType?: string;
  aggregateId?: string;
  /** Local dates of Ecuador (yyyy-mm-dd), both included. */
  from?: string;
  to?: string;
}

const BASE = '/api/v1/traceability';

/** The path with the parameters that are set: an empty one is not sent. */
function withParams(path: string, params: object): `/${string}` {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) if (value !== undefined && value !== '') query.set(name, String(value));
  return `${BASE}${path}?${query.toString()}`;
}

function pageOf(page = 0, size = TRACE_PAGE_SIZE) {
  if (!Number.isInteger(page) || page < 0 || page > TRACE_PAGE_MAX) throw new RangeError(`The page must be an integer from 0 to ${TRACE_PAGE_MAX}`);
  if (!Number.isInteger(size) || size < 1 || size > TRACE_PAGE_SIZE_MAX) throw new RangeError(`The size must be an integer from 1 to ${TRACE_PAGE_SIZE_MAX}`);
  return { page, size };
}

/** Units, the one with the latest event first. The filters combine with AND; an id nobody knows gives an empty page. */
export function searchUnits(api: ApiClient, { page, size, ...filters }: UnitSearch = {}, signal?: AbortSignal): Promise<ApiResponse<Page<UnitSummary>>> {
  return api.request(withParams('/units', { ...filters, ...pageOf(page, size) }), { signal });
}

/** The whole chain of one unit. 404 `unit-not-found` when no event names it. */
export function getUnitChain(api: ApiClient, id: string, signal?: AbortSignal): Promise<ApiResponse<UnitChain>> {
  if (id === '') throw new RangeError('A unit is required');
  return api.request(`${BASE}/units/${encodeURIComponent(id)}`, { signal });
}

/** A page of the ledger, the last event recorded first. */
export function listEvents(
  api: ApiClient,
  { page, size, ...filters }: EventFilters & { page?: number; size?: number } = {},
  signal?: AbortSignal,
): Promise<ApiResponse<Page<LedgerEvent>>> {
  return api.request(withParams('/events', { ...filters, ...pageOf(page, size) }), { signal });
}

/**
 * Checks the whole hash chain. One call of the service covers a limited number of rows, so it is repeated from `nextPosition`
 * until the end or the first broken row, and the rows are added up. A service that does not move on ends the check with
 * `finished: false`: it proves nothing about the rows that are left.
 */
export async function verifyLedger(api: ApiClient, signal?: AbortSignal): Promise<IntegrityReport> {
  let from = 1;
  let checkedRows = 0;
  for (;;) {
    const { data } = await api.request<IntegrityReport>(withParams('/integrity', { fromPosition: from }), { signal });
    checkedRows += data.checkedRows;
    const next = data.nextPosition ?? 0;
    if (data.finished || !data.valid || next <= from) return { ...data, checkedRows };
    from = next;
  }
}

/** The events of a range of dates (both included, 31 days at most) as a CSV file. */
export function exportEvents(api: ApiClient, filters: EventFilters & { from: string; to: string }): Promise<ApiFile> {
  return api.download(withParams('/events/export', filters), { fallbackFileName: `yawar-events-${filters.from}-${filters.to}.csv` });
}
