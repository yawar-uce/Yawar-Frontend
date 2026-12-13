import type { ApiClient, ProblemDetail } from './api';

/** Error body of ms-appointments (schema Problem, contracts/ms-appointments.openapi.yaml). */
export type Problem = ProblemDetail;

/**
 * The values the client knows of each enum of the API. The contract test compares these lists with the OpenAPI snapshot, so a
 * value the backend adds or removes fails the pull request instead of reaching the screen as an unknown string.
 */
export const POINT_TYPES = ['FIXED', 'TEMPORARY'] as const;
export const POINT_STATUSES = ['ACTIVE', 'CLOSED'] as const;
/** In week order, starting on Monday. */
export const DAYS_OF_WEEK = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'] as const;

export type PointType = (typeof POINT_TYPES)[number];
export type PointStatus = (typeof POINT_STATUSES)[number];
export type DayOfWeek = (typeof DAYS_OF_WEEK)[number];

/** A weekly opening window in local Ecuador time, cut in slots (schema PointSchedule). */
export interface PointSchedule {
  dayOfWeek: DayOfWeek;
  /** HH:mm:ss, always returned with seconds. */
  opens: string;
  /** HH:mm:ss. */
  closes: string;
  slotMinutes?: number;
  /** Donors per slot. */
  capacity?: number;
}

/** A slot with places left (schema FreeSlot). */
export interface FreeSlot {
  id: string;
  /** UTC instant; the point works in America/Guayaquil. */
  startsAt: string;
  capacity: number;
  /** Places left. */
  free: number;
}

/** A donation point with its schedule and the free slots of the next days (schema PointResponse). */
export interface PointResponse {
  id: string;
  name: string;
  address: string;
  lat: number;
  lon: number;
  type: PointType;
  status: PointStatus;
  /**
   * Local dates (yyyy-mm-dd), inclusive; only for a TEMPORARY point. The OpenAPI snapshot types them as plain `string`
   * and describes "null for a FIXED point", and the client accepts null, absent and a date alike (an open
   * question for the backend).
   */
  validFrom?: string | null;
  validTo?: string | null;
  schedules: PointSchedule[];
  /** By start; always empty for a closed point. */
  freeSlots: FreeSlot[];
}

/** One page of open points, ordered by name (schema PointPageResponse). */
export interface PointPageResponse {
  page: number;
  size: number;
  hasNext: boolean;
  items: PointResponse[];
}

export interface ListPointsParams {
  /** From 0. */
  page?: number;
  /** 1 to 50; the API's default is 20. */
  size?: number;
}

/** Open points with their free slots. Any signed-in user may read them. */
export function listDonationPoints(api: ApiClient, { page = 0, size = 20 }: ListPointsParams = {}, signal?: AbortSignal) {
  return api.request<PointPageResponse>(`/api/v1/donation-points?page=${page}&size=${size}`, { signal });
}

/** One point visible to the caller; `etag` is the version to send in If-Match when staff edit it. */
export function getDonationPoint(api: ApiClient, id: string, signal?: AbortSignal) {
  return api.request<PointResponse>(`/api/v1/donation-points/${encodeURIComponent(id)}`, { signal });
}

/**
 * A new donation point (schema CreatePointRequest). A FIXED point has no validity dates; a TEMPORARY one needs both. Times
 * are local Ecuador time and are not converted.
 */
export interface CreatePointRequest {
  /** At most 120 characters. */
  name: string;
  /** At most 250 characters. */
  address: string;
  /** -90 to 90. */
  lat: number;
  /** -180 to 180. */
  lon: number;
  type: PointType;
  /** Local date (yyyy-mm-dd), inclusive; only for a TEMPORARY point. */
  validFrom?: string;
  validTo?: string;
  /** At most 28 windows; the windows of a day must not overlap. */
  schedules: PointSchedule[];
}

/**
 * The editable data of a point, complete: the PUT replaces them (schema UpdatePointRequest). The type is not part of it, it
 * never changes. `status` CLOSED closes the point for good.
 */
export interface UpdatePointRequest {
  name: string;
  address: string;
  lat: number;
  lon: number;
  /** ACTIVE (the default) keeps the point open. */
  status?: PointStatus;
  /** Only for a TEMPORARY point; a FIXED point sends none (the schema does not allow null). */
  validFrom?: string;
  validTo?: string;
  schedules: PointSchedule[];
}

/** Creates a point (recruitment, administrator). 201 carries the new point and its ETag. */
export function createDonationPoint(api: ApiClient, body: CreatePointRequest) {
  return api.request<PointResponse>('/api/v1/donation-points', { method: 'POST', body });
}

/**
 * Saves a point (recruitment, administrator). `etag` is the one of the last read, sent as received in If-Match: 412 means
 * somebody saved first, 409 that nothing was saved and the request can be repeated.
 */
export function updateDonationPoint(api: ApiClient, id: string, body: UpdatePointRequest, etag: string) {
  return api.request<PointResponse>(`/api/v1/donation-points/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body,
    headers: { 'If-Match': etag },
  });
}

/**
 * The PUT body that keeps everything the point has today. Times are sent as the API returned them; the validity dates only
 * for a TEMPORARY point. Used to close a point (the PUT replaces the data, so it must repeat them) and as the start of an
 * edit.
 */
export function toUpdatePointRequest(point: PointResponse, status: PointStatus = point.status): UpdatePointRequest {
  const request: UpdatePointRequest = {
    name: point.name,
    address: point.address,
    lat: point.lat,
    lon: point.lon,
    status,
    schedules: point.schedules.map(({ dayOfWeek, opens, closes, slotMinutes, capacity }) => ({
      dayOfWeek,
      opens,
      closes,
      ...(slotMinutes === undefined ? {} : { slotMinutes }),
      ...(capacity === undefined ? {} : { capacity }),
    })),
  };
  if (point.type === 'TEMPORARY') {
    if (point.validFrom) request.validFrom = point.validFrom;
    if (point.validTo) request.validTo = point.validTo;
  }
  return request;
}

/**
 * Closes a point for good: the PUT with `status` CLOSED and the data it has now (`point` and `etag` come from the same read
 * of the point). Closing a closed point answers 200 and changes nothing. What happens to the appointments already booked at
 * the point is not settled by the contract (open question in contracts/README.md): the client makes no promise about it.
 */
export function closeDonationPoint(api: ApiClient, point: PointResponse, etag: string) {
  return updateDonationPoint(api, point.id, toUpdatePointRequest(point, 'CLOSED'), etag);
}
