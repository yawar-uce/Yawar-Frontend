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

export function searchUnits(api: ApiClient, search: UnitSearch = {}, signal?: AbortSignal): Promise<ApiResponse<Page<UnitSummary>>> {
  throw new Error(`not implemented ${typeof api} ${typeof search} ${typeof signal}`);
}

export function getUnitChain(api: ApiClient, id: string, signal?: AbortSignal): Promise<ApiResponse<UnitChain>> {
  throw new Error(`not implemented ${typeof api} ${id} ${typeof signal}`);
}

export function listEvents(api: ApiClient, filters: EventFilters & { page?: number; size?: number } = {}, signal?: AbortSignal): Promise<ApiResponse<Page<LedgerEvent>>> {
  throw new Error(`not implemented ${typeof api} ${typeof filters} ${typeof signal}`);
}

export async function verifyLedger(api: ApiClient, signal?: AbortSignal): Promise<IntegrityReport> {
  throw new Error(`not implemented ${typeof api} ${typeof signal}`);
}

export function exportEvents(api: ApiClient, filters: EventFilters & { from: string; to: string }): Promise<ApiFile> {
  throw new Error(`not implemented ${typeof api} ${typeof filters}`);
}
