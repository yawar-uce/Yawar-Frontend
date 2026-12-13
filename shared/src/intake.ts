import type { ApiClient } from './api';
import { isIdempotencyKey } from './idempotencyKey';

/**
 * The intake of a donation point (YAW-240, role recruitment only): the list of the appointments of a point and local day, and the
 * recording of the donation when the donor comes. Staff code: import it from `@yawar/shared/intake`, not from the barrel, so it
 * stays out of the entry chunk every visitor downloads (the same rule as `pointDraft`).
 *
 * The list carries NO names and no contact data: the donor is identified in person, so nothing here models or logs a person.
 */

/** The statuses an intake line can have. CANCELLED appointments are never listed. The contract test compares it with the OpenAPI snapshot. */
export const INTAKE_STATUSES = ['BOOKED', 'COMPLETED', 'NO_SHOW'] as const;
export type IntakeStatus = (typeof INTAKE_STATUSES)[number];

/** Largest page the API serves, and the default it applies. */
export const INTAKE_PAGE_SIZE_MAX = 50;
export const INTAKE_PAGE_SIZE_DEFAULT = 20;

/** An appointment on the intake list of a point and day (schema IntakeAppointmentResponse). */
export interface IntakeAppointmentResponse {
  appointmentId: string;
  donorId: string;
  /** UTC instant; the point works in America/Guayaquil. */
  startsAt: string;
  status: IntakeStatus;
  /** False also when the donor's profile has not reached the service yet. */
  profileComplete: boolean;
  /** Whether the donor may donate today: the same rules as recording the donation. */
  eligibleToday: boolean;
  /** The donation, once recorded (status COMPLETED); the service leaves the field out before. */
  donationId?: string;
}

/** One page of the intake list, by start time (schema IntakePageResponse). */
export interface IntakePageResponse {
  page: number;
  size: number;
  hasNext: boolean;
  items: IntakeAppointmentResponse[];
}

/** A donation recorded at intake (schema DonationResponse). */
export interface DonationResponse {
  donationId: string;
  appointmentId: string;
  donorId: string;
  pointId: string;
  /** UTC instant, the database clock. */
  donatedAt: string;
}

const LOCAL_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The appointments of a point on a local day (America/Guayaquil), by start time (role recruitment). `date` is yyyy-mm-dd and must
 * be today by the database clock or one day either side, otherwise the API answers 400 with the field `date`. `page` starts at 0;
 * `size` is 1 to 50. The arguments are checked before anything leaves the device: a wrong one is a programming error.
 */
export function listIntakeAppointments(
  api: ApiClient,
  pointId: string,
  date: string,
  page = 0,
  size = INTAKE_PAGE_SIZE_DEFAULT,
  signal?: AbortSignal,
) {
  if (pointId === '') throw new RangeError('A point is required');
  if (!LOCAL_DATE.test(date)) throw new RangeError('The date must be yyyy-mm-dd');
  if (!Number.isInteger(page) || page < 0) throw new RangeError('The page must be an integer from 0');
  if (!Number.isInteger(size) || size < 1 || size > INTAKE_PAGE_SIZE_MAX) throw new RangeError(`The size must be 1 to ${INTAKE_PAGE_SIZE_MAX}`);
  const query = new URLSearchParams({ pointId, date, page: String(page), size: String(size) });
  return api.request<IntakePageResponse>(`/api/v1/appointments?${query.toString()}`, { signal });
}

/**
 * Records the donation of a BOOKED appointment of today (role recruitment): the appointment becomes COMPLETED. `key` is the
 * Idempotency-Key of this recording intent: the SAME key for every retry (a repeat by the same staff member answers 201 again with
 * the stored donation and publishes nothing more), a NEW key for another intent. 201 carries the donation and the ETag of the
 * appointment after the change. The key is checked here before anything leaves the device.
 */
export function recordDonation(api: ApiClient, appointmentId: string, key: string, signal?: AbortSignal) {
  if (!isIdempotencyKey(key)) throw new RangeError('The Idempotency-Key must be 8 to 64 characters of letters, digits and . _ : -');
  return api.request<DonationResponse>(`/api/v1/appointments/${encodeURIComponent(appointmentId)}/donation`, {
    method: 'POST',
    headers: { 'Idempotency-Key': key },
    signal,
  });
}
