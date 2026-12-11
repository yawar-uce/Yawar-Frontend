import type { ApiClient, ProblemDetail } from './api';

/** Error body of ms-appointments (schema Problem, contracts/ms-appointments.openapi.yaml). */
export type Problem = ProblemDetail;

export type PointType = 'FIXED' | 'TEMPORARY';
export type PointStatus = 'ACTIVE' | 'CLOSED';
export type DayOfWeek = 'MONDAY' | 'TUESDAY' | 'WEDNESDAY' | 'THURSDAY' | 'FRIDAY' | 'SATURDAY' | 'SUNDAY';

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
  /** Local dates (yyyy-mm-dd), inclusive; only for a TEMPORARY point. */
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
