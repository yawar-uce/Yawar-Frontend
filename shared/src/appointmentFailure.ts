import { ApiError } from './api';
import { parseProblem } from './problem';

/**
 * What a failed call of the appointments API means, as a value a screen can switch on. The kind comes from the HTTP status
 * and from the stable error code (the last segment of the problem `type`), never from the text of the message.
 */
export type AppointmentFailure =
  /** 409: no place left in the slot, or the slot was withdrawn. */
  | { kind: 'slot-full' }
  /** 409: the donor already has an active appointment, or one that day. */
  | { kind: 'already-booked' }
  /** 409 with Retry-After: the donor profile has not reached ms-appointments yet. */
  | { kind: 'donor-not-ready'; retryAfterSeconds?: number }
  /** 422: the interval since the last donation is not over; `nextEligibleDate` (yyyy-mm-dd, a local date) when the API knows it. */
  | { kind: 'not-eligible'; nextEligibleDate?: string }
  | { kind: 'point-closed' }
  | { kind: 'slot-in-the-past' }
  | { kind: 'slot-not-found' }
  /** 422: the same Idempotency-Key was used for another slot. */
  | { kind: 'idempotency-key-reused' }
  | { kind: 'appointment-not-found' }
  /** 409: the appointment is no longer BOOKED (completed, no-show). */
  | { kind: 'appointment-not-bookable-state' }
  /** 412: If-Match is not the current version; read the appointment again. */
  | { kind: 'stale-appointment' }
  /** 428: If-Match was not sent. A client bug, not something the donor can fix. */
  | { kind: 'if-match-required' }
  /** 400: a header or the body was rejected. A client bug, not something the donor can fix. */
  | { kind: 'invalid-request' }
  /** 503 `busy-try-again`: nothing changed; repeat the same request after `Retry-After`. */
  | { kind: 'busy'; retryAfterSeconds?: number }
  /** 429. */
  | { kind: 'too-many-requests' }
  /** 401: the token is missing or expired. */
  | { kind: 'session-expired' }
  /** 403: the token has not the donor role. */
  | { kind: 'forbidden' }
  /** No answer: the gateway could not be reached, or the request timed out. The request may or may not have been applied. */
  | { kind: 'unreachable' }
  /** 500, 502, 504...: the service is not available; the request may or may not have been applied. */
  | { kind: 'unavailable'; status: number }
  | { kind: 'unknown'; status: number };

export type AppointmentFailureKind = AppointmentFailure['kind'];

/**
 * Reads any error thrown by the appointments calls. The API client turns every failure of the exchange (no answer, a timeout)
 * into an ApiError with status 0, so an error of another kind is a programming error (an Idempotency-Key refused before sending,
 * a bug): nothing left the device, so it must never be read as "unreachable", whose repeat advice is about a lost answer.
 */
export function appointmentFailure(error: unknown): AppointmentFailure {
  if (!(error instanceof ApiError)) return { kind: 'unknown', status: 0 };
  const { status, code, nextEligibleDate, retryAfterSeconds } = parseProblem(error);

  if (status === 0) return { kind: 'unreachable' };
  if (status === 401) return { kind: 'session-expired' };
  if (status === 403) return { kind: 'forbidden' };
  if (status === 429) return { kind: 'too-many-requests' };

  switch (code) {
    case 'slot-full':
    case 'already-booked':
    case 'point-closed':
    case 'slot-in-the-past':
    case 'slot-not-found':
    case 'idempotency-key-reused':
    case 'appointment-not-found':
    case 'appointment-not-bookable-state':
    case 'stale-appointment':
    case 'if-match-required':
      return { kind: code };
    case 'donor-not-ready':
      return { kind: 'donor-not-ready', retryAfterSeconds };
    case 'not-eligible':
      return nextEligibleDate === undefined ? { kind: 'not-eligible' } : { kind: 'not-eligible', nextEligibleDate };
    case 'busy-try-again':
      return { kind: 'busy', retryAfterSeconds };
    case 'invalid-request':
    case 'idempotency-key-required':
    case 'idempotency-key-invalid':
      return { kind: 'invalid-request' };
    default:
      break;
  }

  if (status === 503) return { kind: 'busy', retryAfterSeconds };
  if (status >= 500) return { kind: 'unavailable', status };
  return { kind: 'unknown', status };
}

/**
 * True when repeating the SAME request (same body, same Idempotency-Key) is the right answer: nothing changed, or the answer
 * was lost and the key makes the repeat safe. The caller still bounds how often it repeats.
 */
export function isRetryableWithSameKey(failure: AppointmentFailure): boolean {
  switch (failure.kind) {
    case 'donor-not-ready':
    case 'busy':
    case 'too-many-requests':
    case 'unreachable':
    case 'unavailable':
      return true;
    default:
      return false;
  }
}
