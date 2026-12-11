import type { AppointmentResponse } from '@yawar/shared';

// What Mis citas itself needs to decide and say. The texts of the failures of the dialogs are in changeFailures.ts, which only
// the lazy dialogs import.

/** The appointments the donor may still change: BOOKED and not started. Past or started ones offer neither action. */
export function canChange(item: Pick<AppointmentResponse, 'status' | 'startsAt'>, now: number): boolean {
  return item.status === 'BOOKED' && Date.parse(item.startsAt) > now;
}

/** Moving needs the version of the appointment (If-Match): a list item without it can only be cancelled. */
export function canReschedule(item: Pick<AppointmentResponse, 'status' | 'startsAt' | 'etag'>, now: number): boolean {
  return canChange(item, now) && typeof item.etag === 'string' && item.etag !== '';
}

/** The notice of the page when a dialog closed because the list on screen was out of date. */
export const REFRESHED_TEXT = 'Actualizamos tu lista de citas.';
