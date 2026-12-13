import type { ApiClient } from './api';
import { isIdempotencyKey } from './idempotencyKey';

/**
 * The values the client knows of each enum of the appointments API. The contract test compares these lists with the OpenAPI
 * snapshot, so a value the backend adds or removes fails the pull request instead of reaching the screen as an unknown string.
 */
export const APPOINTMENT_STATUSES = ['BOOKED', 'CANCELLED', 'COMPLETED', 'NO_SHOW'] as const;
export const CANCEL_REASONS = ['DONOR', 'POINT_CLOSED', 'RESCHEDULED'] as const;

export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];
export type CancelReason = (typeof CANCEL_REASONS)[number];

/** A donor's appointment, with its point and the start of its slot (schema AppointmentResponse). */
export interface AppointmentResponse {
  id: string;
  pointId: string;
  pointName: string;
  pointAddress: string;
  /** Null only for a CANCELLED appointment whose slot no longer exists. */
  slotId?: string | null;
  /** UTC instant; the point works in America/Guayaquil. */
  startsAt: string;
  status: AppointmentStatus;
  /** Why it was cancelled; null (or absent) unless CANCELLED. */
  cancelReason?: CancelReason | null;
  /** The version to send in If-Match when moving it; a list needs no second call to get it. */
  etag?: string;
}

/** One page of the caller's appointments, newest first (schema AppointmentPageResponse). */
export interface AppointmentPageResponse {
  page: number;
  size: number;
  hasNext: boolean;
  items: AppointmentResponse[];
}

/** The slot to book, or to move the appointment to (schema AppointmentRequest). */
export interface AppointmentRequest {
  slotId: string;
}

export interface ListAppointmentsParams {
  /** From 0. */
  page?: number;
  /** 1 to 50; the API's default is 20. */
  size?: number;
}

/**
 * Books one place of a slot for the caller (role donor). `key` is the Idempotency-Key of this booking intent: the SAME key for
 * every retry of one intent (a repeat with the same key and slot answers 201 again with the stored appointment and takes no
 * second place), a NEW key for another intent. The API rejects a key it does not accept, so it is checked here before anything
 * leaves the device. 201 carries the appointment, its ETag and its Location.
 */
export function bookAppointment(api: ApiClient, slotId: string, key: string, signal?: AbortSignal) {
  if (!isIdempotencyKey(key)) throw new RangeError('The Idempotency-Key must be 8 to 64 characters of letters, digits and . _ : -');
  const body: AppointmentRequest = { slotId };
  return api.request<AppointmentResponse>('/api/v1/appointments', {
    method: 'POST',
    body,
    headers: { 'Idempotency-Key': key },
    signal,
  });
}

/** The caller's appointments, newest slot first; an empty page while the donor profile has not reached the service. */
export function listMyAppointments(api: ApiClient, { page = 0, size = 20 }: ListAppointmentsParams = {}, signal?: AbortSignal) {
  return api.request<AppointmentPageResponse>(`/api/v1/appointments/me?page=${page}&size=${size}`, { signal });
}

/** One of the caller's appointments; its ETag is the version to send in If-Match when moving it. */
export function getAppointment(api: ApiClient, id: string, signal?: AbortSignal) {
  return api.request<AppointmentResponse>(`/api/v1/appointments/${encodeURIComponent(id)}`, { signal });
}

/**
 * Moves an appointment to another slot: the old place is freed and the new one taken in one transaction, or nothing changes.
 * `etag` is the one of the last read of the appointment (`etag` of its list item), sent as received in If-Match: 412 means it
 * changed since, 428 that the header is missing.
 */
export function rescheduleAppointment(api: ApiClient, id: string, slotId: string, etag: string, signal?: AbortSignal) {
  const body: AppointmentRequest = { slotId };
  return api.request<AppointmentResponse>(`/api/v1/appointments/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body,
    headers: { 'If-Match': etag },
    signal,
  });
}

/** Cancels an appointment and frees its place. Idempotent: cancelling one that is already cancelled answers 204 again. */
export function cancelAppointment(api: ApiClient, id: string, signal?: AbortSignal) {
  return api.request<void>(`/api/v1/appointments/${encodeURIComponent(id)}`, { method: 'DELETE', signal });
}
