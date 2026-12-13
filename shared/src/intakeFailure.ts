import { ApiError } from './api';
import { parseProblem } from './problem';

/**
 * What a failed call of the intake (the list of a point and day, the recording of a donation) means, as a value a screen can
 * switch on. The kind comes from the HTTP status and from the stable error code (the last segment of the problem `type`), never
 * from the text of the message.
 */
export type IntakeFailure =
  /** 400 of the list with the field `date`: more than one day from today by the database clock. */
  | { kind: 'invalid-date' }
  /** 400: a header, the id or another parameter was rejected. A client bug, not something staff can fix. */
  | { kind: 'invalid-request' }
  /** 404 of the list: no such point. */
  | { kind: 'point-not-found' }
  /** 404 of the recording: no such appointment. */
  | { kind: 'appointment-not-found' }
  /** 409: the appointment is CANCELLED or NO_SHOW. */
  | { kind: 'appointment-not-bookable-state' }
  /** 409: the donation is already recorded (by a colleague, another request, or the same key of another staff member). */
  | { kind: 'donation-already-recorded' }
  /** 409 with Retry-After: the donor profile has not reached ms-appointments yet. */
  | { kind: 'donor-not-ready'; retryAfterSeconds?: number }
  /** 422: the appointment is dated another local day. */
  | { kind: 'appointment-not-today' }
  /** 422: mandatory donor data is missing (HU-03 scenario 3). */
  | { kind: 'profile-incomplete' }
  /** 422: the donor may not donate yet; `nextEligibleDate` (yyyy-mm-dd, a local date) when the API knows it. */
  | { kind: 'not-eligible'; nextEligibleDate?: string }
  /** 422: the same Idempotency-Key was used for another appointment. */
  | { kind: 'idempotency-key-reused' }
  /** 503 `busy-try-again`: nothing changed; repeat the same request after `Retry-After`. */
  | { kind: 'busy'; retryAfterSeconds?: number }
  /** 429. */
  | { kind: 'too-many-requests' }
  /** 401: the token is missing or expired. */
  | { kind: 'session-expired' }
  /** 403: the token has not the recruitment role. */
  | { kind: 'forbidden' }
  /** No answer: the gateway could not be reached, or the request timed out. The request may or may not have been applied. */
  | { kind: 'unreachable' }
  /** 500, 502, 504...: the service is not available; the request may or may not have been applied. */
  | { kind: 'unavailable'; status: number }
  | { kind: 'unknown'; status: number };

export type IntakeFailureKind = IntakeFailure['kind'];

/**
 * Reads any error thrown by the intake calls. The API client turns every failure of the exchange (no answer, a timeout) into an
 * ApiError with status 0, so an error of another kind is a programming error (an Idempotency-Key refused before sending): nothing
 * left the device, so it is "unknown" and never "unreachable", whose repeat advice is about a lost answer.
 */
export function intakeFailure(error: unknown): IntakeFailure {
  if (!(error instanceof ApiError)) return { kind: 'unknown', status: 0 };
  const { status, code, fields, nextEligibleDate, retryAfterSeconds } = parseProblem(error);

  if (status === 0) return { kind: 'unreachable' };
  if (status === 401) return { kind: 'session-expired' };
  if (status === 403) return { kind: 'forbidden' };
  if (status === 429) return { kind: 'too-many-requests' };

  switch (code) {
    case 'point-not-found':
    case 'appointment-not-found':
    case 'appointment-not-bookable-state':
    case 'donation-already-recorded':
    case 'idempotency-key-reused':
    case 'profile-incomplete':
      return { kind: code };
    case 'appointment-not-today':
      return { kind: 'appointment-not-today' };
    case 'donor-not-ready':
      return { kind: 'donor-not-ready', retryAfterSeconds };
    case 'not-eligible':
      return nextEligibleDate === undefined ? { kind: 'not-eligible' } : { kind: 'not-eligible', nextEligibleDate };
    case 'busy-try-again':
      return { kind: 'busy', retryAfterSeconds };
    case 'invalid-request':
      return fields.includes('date') ? { kind: 'invalid-date' } : { kind: 'invalid-request' };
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
 * True when repeating the SAME request (same key for a recording) is the right answer: nothing changed, or the answer was lost and
 * the key makes the repeat safe. The caller still bounds how often it repeats.
 */
export function isIntakeRetryable(failure: IntakeFailure): boolean {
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
