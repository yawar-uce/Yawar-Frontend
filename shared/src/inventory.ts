import type { ApiClient, ApiResponse } from './api';

/**
 * The inventory (ms-inventory): blood units, their lifecycle, the aggregated stock and the stock thresholds, typed exactly as
 * contracts/ms-inventory.openapi.yaml describes them (inventory.contract.test.ts keeps both equal). Staff code: import it from
 * `@yawar/shared/inventory`, not from the barrel, so it stays out of the entry chunk.
 *
 * The SERVER is the authority: it counts the stock, says which stocks are critical, whether a unit is `expired` and which
 * transitions a unit may make. Nothing here, and nothing in a screen, computes them again.
 *
 * Optimistic concurrency: `GET /units/{id}` and `GET /thresholds` answer an ETag of the form `"<version>"`. Every write sends
 * it back in `If-Match` exactly as received and answers the new one; 412 means somebody wrote first (read again).
 */

/** ABO group and Rh factor (schema BloodType), in the order of the contract. */
export const BLOOD_TYPES = ['O_NEG', 'O_POS', 'A_NEG', 'A_POS', 'B_NEG', 'B_POS', 'AB_NEG', 'AB_POS'] as const;
export type BloodType = (typeof BLOOD_TYPES)[number];

/** Blood component (schema Component); it fixes the shelf life of a unit. */
export const UNIT_COMPONENTS = ['WHOLE_BLOOD', 'RBC', 'PLASMA', 'PLATELETS'] as const;
export type UnitComponent = (typeof UNIT_COMPONENTS)[number];

/** QUARANTINE → AVAILABLE → RESERVED → IN_TRANSIT → DELIVERED; most of them can end in DISCARDED (schema UnitStatus). */
export const UNIT_STATUSES = ['QUARANTINE', 'AVAILABLE', 'RESERVED', 'IN_TRANSIT', 'DELIVERED', 'DISCARDED'] as const;
export type UnitStatus = (typeof UNIT_STATUSES)[number];

/** Why a unit was discarded, as a unit carries it. EXPIRED is set only by the expiry job of the service. */
export const DISCARD_REASONS = ['EXPIRED', 'COLD_CHAIN_BREACH', 'DAMAGED', 'CONTAMINATED', 'FAILED_SCREENING', 'OTHER'] as const;
export type DiscardReason = (typeof DISCARD_REASONS)[number];

/** The reasons staff may give when they discard a unit (ChangeUnitStateRequest.reason): every one but EXPIRED. */
export const STAFF_DISCARD_REASONS = ['COLD_CHAIN_BREACH', 'DAMAGED', 'CONTAMINATED', 'FAILED_SCREENING', 'OTHER'] as const;
export type StaffDiscardReason = (typeof STAFF_DISCARD_REASONS)[number];

/** Why a unit went back to quarantine: an excursion of its fridge (see `excursionId`) or a staff member who blocked it. */
export const QUARANTINE_REASONS = ['COLD_CHAIN_EXCURSION', 'MANUAL'] as const;
export type QuarantineReason = (typeof QUARANTINE_REASONS)[number];

/** The reasons an entry of the history of a unit may carry (UnitStatusChange.reason), in the order of the contract. */
export const STATUS_CHANGE_REASONS = [...DISCARD_REASONS, ...QUARANTINE_REASONS] as const;
export type StatusChangeReason = (typeof STATUS_CHANGE_REASONS)[number];

/** The statuses staff may set with PATCH /units/{id}/state; any other answers 422 `state-not-settable`. */
export const SETTABLE_UNIT_STATUSES = ['QUARANTINE', 'DISCARDED'] as const;
export type SettableUnitStatus = (typeof SETTABLE_UNIT_STATUSES)[number];

/** A blood unit as staff see it (schema Unit). The donor is deliberately absent: `donationId` is the traceability link. */
export interface Unit {
  id: string;
  /** Donation the unit comes from (an id of ms-appointments). */
  donationId: string;
  /** Site that holds the unit (the donation point id). */
  bankId: string;
  /** Null until logistics confirm it when releasing the unit. */
  bloodType?: BloodType | null;
  component: UnitComponent;
  status: UnitStatus;
  /** UTC instants. */
  collectedAt: string;
  expiresAt: string;
  /** True when `expiresAt` has passed: the server decides it. */
  expired: boolean;
  /** Fridge that keeps the unit (an id of ms-cold-chain). */
  fridgeId?: string | null;
  /** Reservation that holds the unit while RESERVED, IN_TRANSIT or DELIVERED. */
  reservationId?: string | null;
  /** Only when DISCARDED. */
  discardReason?: DiscardReason | null;
  discardNote?: string | null;
  /** The ETag of the unit is `"<version>"`. */
  version: number;
}

/** One page of units, by expiry (the one that expires first first), then id (schema UnitPage). `page` starts at 0. */
export interface UnitPage {
  items: Unit[];
  page: number;
  size: number;
  /** Units that match the filters. */
  totalItems: number;
  totalPages: number;
}

/** One change of state of a unit (schema UnitStatusChange). The service writes it in the transaction of the change. */
export interface UnitStatusChange {
  /** The status the unit left; null or absent in its first entry (its creation, or its status when the history began). */
  from?: UnitStatus | null;
  to: UnitStatus;
  /** Only for a discard and for a return to quarantine. A newer server may send a reason this client does not know. */
  reason?: StatusChangeReason | null;
  /** The note of the staff member who discarded or quarantined the unit. */
  note?: string | null;
  /** The cold-chain excursion (an id of ms-cold-chain) that quarantined or discarded the unit. */
  excursionId?: string | null;
  /** The user id of the staff member, `system` when the service did it itself, or `migration` for an entry written when the history began. */
  actor: string;
  /** Instant of the change (UTC). For a discard, the date of the discard. */
  at: string;
}

/** One page of the history of a unit, oldest change first (schema UnitHistoryPage). `page` starts at 0. */
export interface UnitHistoryPage {
  unitId: string;
  items: UnitStatusChange[];
  page: number;
  size: number;
  /** Changes of state recorded for the unit. */
  totalItems: number;
  totalPages: number;
}

/** One line of the aggregated stock (schema StockItem): counts only, never a unit. */
export interface StockItem {
  bankId: string;
  bloodType: BloodType;
  component: UnitComponent;
  /** AVAILABLE units that have not expired. */
  available: number;
  /** Expiry of the available unit that expires first (UTC); null when `available` is 0. */
  earliestExpiry: string | null;
  /** True when `available` is below the minimum of its bank and blood type: the server decides it. A line with 0 is always critical. */
  critical: boolean;
}

/**
 * The aggregated stock (schema Stock), sorted by bank, blood type and component. A combination that ran out is listed with
 * `available` 0 while its minimum is above 0; one without a minimum, or never held, is absent from `items`.
 */
export interface Stock {
  /** Instant the counts were taken (UTC): the server's "now". */
  generatedAt: string;
  items: StockItem[];
}

export interface BloodTypeTotal {
  bloodType: BloodType;
  available: number;
}

/** A stock that is below its minimum right now (schema CriticalStock). */
export interface CriticalStock {
  bankId: string;
  bloodType: BloodType;
  component: UnitComponent;
}

/** The dashboard of the inventory (schema StockSummary). */
export interface StockSummary {
  generatedAt: string;
  /** Always the eight types, zero included. */
  byBloodType: BloodTypeTotal[];
  available: number;
  quarantined: number;
  reserved: number;
  inTransit: number;
  /** Available units that expire within `expiringWithinDays` days. */
  expiringSoon: number;
  /** Window of `expiringSoon`, in days (service configuration). */
  expiringWithinDays: number;
  critical: CriticalStock[];
}

/** Minimum of one blood type, for one bank or (bankId null or absent) for every bank without a rule of its own. */
export interface ThresholdRule {
  bankId?: string | null;
  bloodType: BloodType;
  /** Stock is critical when available units are fewer than this. 0 to 10000. */
  minimum: number;
}

/** The stored thresholds (schema Thresholds). The ETag is `"<version>"`. */
export interface Thresholds {
  defaultMinimum: number;
  rules: ThresholdRule[];
  version: number;
}

/** The whole configuration: the PUT replaces the stored one (schema ThresholdsRequest). */
export interface ThresholdsRequest {
  defaultMinimum: number;
  /** At most 500, and at most one per (bankId, bloodType). */
  rules: ThresholdRule[];
}

/** Body of PATCH /units/{id}/state (schema ChangeUnitStateRequest). */
export interface ChangeUnitStateRequest {
  status: SettableUnitStatus;
  /** Mandatory when `status` is DISCARDED. */
  reason?: StaffDiscardReason | null;
  /** At most 200 characters; no personal data. The service keeps it in the history of the unit (a discard or a quarantine). */
  note?: string | null;
}

/** Body of POST /units/{id}/release (schema ReleaseUnitRequest). Send `{}` when there is nothing to set. */
export interface ReleaseUnitRequest {
  /** Required the first time a unit is released; optional when it already has one. */
  bloodType?: BloodType | null;
  /** When omitted the fridge already recorded is kept. */
  fridgeId?: string | null;
}

/** The largest page the API serves (C-07) and the default page of the unit list. */
export const UNIT_PAGE_SIZE_MAX = 50;
export const UNIT_PAGE_SIZE_DEFAULT = 20;
export const UNIT_PAGE_MAX = 10_000;
/** The page of the history of a unit: 50 changes, the default of the API and its maximum. */
export const UNIT_HISTORY_PAGE_SIZE = 50;
/** `expiringWithinDays` goes from 0 to 365. */
export const EXPIRING_DAYS_MAX = 365;
/** The longest note of a discard. */
export const DISCARD_NOTE_MAX_LENGTH = 200;
/** Limits of the thresholds: every minimum from 0 to 10000 and at most 500 rules. */
export const THRESHOLD_MINIMUM_MAX = 10_000;
export const THRESHOLD_RULES_MAX = 500;

const includes = (list: readonly string[], value: string) => list.includes(value);

function idIn(id: string): string {
  if (id === '') throw new RangeError('A unit is required');
  return encodeURIComponent(id);
}

/**
 * The ETag as the server sent it, checked before anything leaves the device: only the strong single form `"<digits>"` matches
 * (the API answers 412 to `*`, weak validators and lists, and 428 without the header), so anything else is a client bug.
 */
export function ifMatchOf(etag: string | undefined): string {
  if (typeof etag !== 'string' || !/^"\d+"$/.test(etag)) throw new RangeError('The ETag of the last read is required to write');
  return etag;
}

/** The ETag of a version number: `"<version>"`. A fallback for a read whose ETag header the browser could not see (CORS). */
export function etagOfVersion(version: number): string {
  if (!Number.isInteger(version) || version < 0) throw new RangeError('The version must be a non-negative integer');
  return `"${version}"`;
}

/** The ETag to write with: the header of the response, or the one of the `version` member when the header is not readable. */
export function etagOf(response: Pick<ApiResponse<{ version: number }>, 'etag' | 'data'>): string {
  return response.etag ?? etagOfVersion(response.data.version);
}

function setEnum(query: URLSearchParams, name: string, value: string | undefined, allowed: readonly string[]): void {
  if (value === undefined) return;
  if (!includes(allowed, value)) throw new RangeError(`The ${name} is not one of the contract`);
  query.set(name, value);
}

function setBank(query: URLSearchParams, bankId: string | undefined): void {
  if (bankId === undefined) return;
  if (bankId === '') throw new RangeError('The bank must not be empty');
  query.set('bankId', bankId);
}

/** The path with its query, or alone when no filter was given (URLSearchParams.size is missing before Safari 17). */
function withQuery(path: `/${string}`, query: URLSearchParams): `/${string}` {
  const text = query.toString();
  return text === '' ? path : `${path}?${text}`;
}

export interface StockFilters {
  bankId?: string;
  bloodType?: BloodType;
  component?: UnitComponent;
  signal?: AbortSignal;
}

/** Available stock by bank, blood type and component (hospital, logistics, administrator, auditor). Never a unit. */
export function getStock(api: ApiClient, { bankId, bloodType, component, signal }: StockFilters = {}): Promise<ApiResponse<Stock>> {
  const query = new URLSearchParams();
  setBank(query, bankId);
  setEnum(query, 'bloodType', bloodType, BLOOD_TYPES);
  setEnum(query, 'component', component, UNIT_COMPONENTS);
  return api.request<Stock>(withQuery('/api/v1/stock', query), { signal });
}

/** The inventory summary of the dashboard, of every bank or of one (logistics, administrator, auditor). */
export function getStockSummary(api: ApiClient, { bankId, signal }: { bankId?: string; signal?: AbortSignal } = {}): Promise<ApiResponse<StockSummary>> {
  const query = new URLSearchParams();
  setBank(query, bankId);
  return api.request<StockSummary>(withQuery('/api/v1/stock/summary', query), { signal });
}

export interface ListUnitsOptions {
  bloodType?: BloodType;
  component?: UnitComponent;
  status?: UnitStatus;
  bankId?: string;
  /** Only units that expire within this many days, 0 to 365 (already expired ones included; DELIVERED and DISCARDED excluded). */
  expiringWithinDays?: number;
  /** From 0. */
  page?: number;
  /** 1 to 50. */
  size?: number;
  signal?: AbortSignal;
}

/** Units, filtered (the filters combine with AND) and paged, in the order of the server: by expiry, then id. */
export function listUnits(
  api: ApiClient,
  { bloodType, component, status, bankId, expiringWithinDays, page = 0, size = UNIT_PAGE_SIZE_DEFAULT, signal }: ListUnitsOptions = {},
): Promise<ApiResponse<UnitPage>> {
  const query = new URLSearchParams();
  setEnum(query, 'bloodType', bloodType, BLOOD_TYPES);
  setEnum(query, 'component', component, UNIT_COMPONENTS);
  setEnum(query, 'status', status, UNIT_STATUSES);
  setBank(query, bankId);
  if (expiringWithinDays !== undefined) {
    if (!Number.isInteger(expiringWithinDays) || expiringWithinDays < 0 || expiringWithinDays > EXPIRING_DAYS_MAX) {
      throw new RangeError(`expiringWithinDays must be an integer from 0 to ${EXPIRING_DAYS_MAX}`);
    }
    query.set('expiringWithinDays', String(expiringWithinDays));
  }
  if (!Number.isInteger(page) || page < 0 || page > UNIT_PAGE_MAX) throw new RangeError(`The page must be an integer from 0 to ${UNIT_PAGE_MAX}`);
  if (!Number.isInteger(size) || size < 1 || size > UNIT_PAGE_SIZE_MAX) throw new RangeError(`The size must be an integer from 1 to ${UNIT_PAGE_SIZE_MAX}`);
  query.set('page', String(page));
  query.set('size', String(size));
  return api.request<UnitPage>(`/api/v1/units?${query.toString()}`, { signal });
}

/** One unit; `etag` of the response is the version to send in If-Match. 404 `unit-not-found`. */
export function getUnit(api: ApiClient, id: string, signal?: AbortSignal): Promise<ApiResponse<Unit>> {
  return api.request<Unit>(`/api/v1/units/${idIn(id)}`, { signal });
}

/**
 * The changes of state of one unit, oldest first, a page at a time (logistics, administrator, auditor). Read-only: the
 * service writes the entries itself. 404 `unit-not-found`.
 */
export function getUnitHistory(
  api: ApiClient,
  id: string,
  { page = 0, size = UNIT_HISTORY_PAGE_SIZE, signal }: { page?: number; size?: number; signal?: AbortSignal } = {},
): Promise<ApiResponse<UnitHistoryPage>> {
  const path = idIn(id);
  if (!Number.isInteger(page) || page < 0 || page > UNIT_PAGE_MAX) throw new RangeError(`The page must be an integer from 0 to ${UNIT_PAGE_MAX}`);
  if (!Number.isInteger(size) || size < 1 || size > UNIT_HISTORY_PAGE_SIZE) throw new RangeError(`The size must be an integer from 1 to ${UNIT_HISTORY_PAGE_SIZE}`);
  return api.request<UnitHistoryPage>(`/api/v1/units/${path}/history?page=${page}&size=${size}`, { signal });
}

/**
 * Quarantines or discards a unit (logistics). `etag` is the one of the last read. A discard needs its reason: without one
 * nothing is sent (the API would answer 422 `discard-reason-required`). The answer carries the unit and its new ETag.
 */
export function changeUnitState(api: ApiClient, id: string, body: ChangeUnitStateRequest, etag: string): Promise<ApiResponse<Unit>> {
  const path = idIn(id);
  if (!includes(SETTABLE_UNIT_STATUSES, body.status)) throw new RangeError('Staff may only set QUARANTINE or DISCARDED');
  if (body.status === 'DISCARDED') {
    if (body.reason === undefined || body.reason === null || !includes(STAFF_DISCARD_REASONS, body.reason)) {
      throw new RangeError('A discard needs one of the reasons of the contract');
    }
    if (typeof body.note === 'string' && body.note.length > DISCARD_NOTE_MAX_LENGTH) {
      throw new RangeError(`The note is at most ${DISCARD_NOTE_MAX_LENGTH} characters`);
    }
  }
  return api.request<Unit>(`/api/v1/units/${path}/state`, { method: 'PATCH', body, headers: { 'If-Match': ifMatchOf(etag) } });
}

/** Blocks an AVAILABLE or RESERVED unit (logistics). */
export function quarantineUnit(api: ApiClient, id: string, etag: string): Promise<ApiResponse<Unit>> {
  return changeUnitState(api, id, { status: 'QUARANTINE' }, etag);
}

/** Discards a unit with its mandatory reason and an optional note; an empty note is not sent (logistics). */
export function discardUnit(api: ApiClient, id: string, reason: StaffDiscardReason, note: string | undefined, etag: string): Promise<ApiResponse<Unit>> {
  const text = note?.trim() ?? '';
  return changeUnitState(api, id, { status: 'DISCARDED', reason, ...(text === '' ? {} : { note: text }) }, etag);
}

/**
 * Releases a unit from quarantine (logistics): QUARANTINE → AVAILABLE. The body is mandatory, so `{}` is sent when there is
 * nothing to set. 422 `blood-type-required` when the unit has no blood type and none is given.
 */
export function releaseUnit(api: ApiClient, id: string, body: ReleaseUnitRequest, etag: string): Promise<ApiResponse<Unit>> {
  const path = idIn(id);
  const request: ReleaseUnitRequest = {};
  if (body.bloodType !== undefined && body.bloodType !== null) {
    if (!includes(BLOOD_TYPES, body.bloodType)) throw new RangeError('The blood type is not one of the contract');
    request.bloodType = body.bloodType;
  }
  if (body.fridgeId !== undefined && body.fridgeId !== null && body.fridgeId !== '') request.fridgeId = body.fridgeId;
  return api.request<Unit>(`/api/v1/units/${path}/release`, { method: 'POST', body: request, headers: { 'If-Match': ifMatchOf(etag) } });
}

/** The stock thresholds (logistics, administrator, auditor); `etag` is the version to send in If-Match. */
export function getThresholds(api: ApiClient, signal?: AbortSignal): Promise<ApiResponse<Thresholds>> {
  return api.request<Thresholds>('/api/v1/thresholds', { signal });
}

/** Replaces the WHOLE configuration of thresholds (administrator). 422 `invalid-thresholds` for two rules of the same bank and blood type. */
export function replaceThresholds(api: ApiClient, body: ThresholdsRequest, etag: string): Promise<ApiResponse<Thresholds>> {
  const request: ThresholdsRequest = {
    defaultMinimum: body.defaultMinimum,
    rules: body.rules.map(({ bankId, bloodType, minimum }) => ({ ...(bankId ? { bankId } : {}), bloodType, minimum })),
  };
  return api.request<Thresholds>('/api/v1/thresholds', { method: 'PUT', body: request, headers: { 'If-Match': ifMatchOf(etag) } });
}
