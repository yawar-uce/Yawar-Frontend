import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import { appointmentFailure, isRetryableWithSameKey, type AppointmentFailure } from './appointmentFailure';
import {
  PROBLEM_ALREADY_BOOKED,
  PROBLEM_APPOINTMENT_BUSY,
  PROBLEM_APPOINTMENT_IF_MATCH_REQUIRED,
  PROBLEM_APPOINTMENT_NOT_FOUND,
  PROBLEM_APPOINTMENT_POINT_CLOSED,
  PROBLEM_DONOR_NOT_READY,
  PROBLEM_INVALID_APPOINTMENT_REQUEST,
  PROBLEM_KEY_INVALID,
  PROBLEM_KEY_REQUIRED,
  PROBLEM_KEY_REUSED,
  PROBLEM_NOT_BOOKABLE_STATE,
  PROBLEM_NOT_ELIGIBLE,
  PROBLEM_NOT_ELIGIBLE_NO_DATE,
  PROBLEM_SLOT_FULL,
  PROBLEM_SLOT_IN_THE_PAST,
  PROBLEM_SLOT_NOT_FOUND,
  PROBLEM_STALE_APPOINTMENT,
} from './testing/bookingFixtures';

const fail = (problem: { status?: number }, retryAfter?: number) => new ApiError(problem.status ?? 0, problem, retryAfter);

describe('appointmentFailure: by the code of the problem', () => {
  it.each<[string, ApiError, AppointmentFailure]>([
    ['slot-full', fail(PROBLEM_SLOT_FULL), { kind: 'slot-full' }],
    ['already-booked', fail(PROBLEM_ALREADY_BOOKED), { kind: 'already-booked' }],
    ['point-closed', fail(PROBLEM_APPOINTMENT_POINT_CLOSED), { kind: 'point-closed' }],
    ['slot-in-the-past', fail(PROBLEM_SLOT_IN_THE_PAST), { kind: 'slot-in-the-past' }],
    ['slot-not-found', fail(PROBLEM_SLOT_NOT_FOUND), { kind: 'slot-not-found' }],
    ['idempotency-key-reused', fail(PROBLEM_KEY_REUSED), { kind: 'idempotency-key-reused' }],
    ['appointment-not-found', fail(PROBLEM_APPOINTMENT_NOT_FOUND), { kind: 'appointment-not-found' }],
    ['appointment-not-bookable-state', fail(PROBLEM_NOT_BOOKABLE_STATE), { kind: 'appointment-not-bookable-state' }],
    ['stale-appointment', fail(PROBLEM_STALE_APPOINTMENT), { kind: 'stale-appointment' }],
    ['if-match-required', fail(PROBLEM_APPOINTMENT_IF_MATCH_REQUIRED), { kind: 'if-match-required' }],
    ['invalid-request', fail(PROBLEM_INVALID_APPOINTMENT_REQUEST), { kind: 'invalid-request' }],
    ['idempotency-key-required', fail(PROBLEM_KEY_REQUIRED), { kind: 'invalid-request' }],
    ['idempotency-key-invalid', fail(PROBLEM_KEY_INVALID), { kind: 'invalid-request' }],
  ])('%s', (_code, error, expected) => {
    expect(appointmentFailure(error)).toEqual(expected);
  });

  it('carries the seconds of Retry-After on donor-not-ready and busy-try-again', () => {
    expect(appointmentFailure(fail(PROBLEM_DONOR_NOT_READY, 5))).toEqual({ kind: 'donor-not-ready', retryAfterSeconds: 5 });
    expect(appointmentFailure(fail(PROBLEM_APPOINTMENT_BUSY, 2))).toEqual({ kind: 'busy', retryAfterSeconds: 2 });
  });

  it('leaves the seconds out when the answer has no Retry-After', () => {
    expect(appointmentFailure(fail(PROBLEM_DONOR_NOT_READY))).toEqual({ kind: 'donor-not-ready', retryAfterSeconds: undefined });
  });

  it('carries nextEligibleDate of not-eligible, a local date that is not converted, and omits it when unknown', () => {
    expect(appointmentFailure(fail(PROBLEM_NOT_ELIGIBLE))).toEqual({ kind: 'not-eligible', nextEligibleDate: '2027-03-04' });
    expect(appointmentFailure(fail(PROBLEM_NOT_ELIGIBLE_NO_DATE))).toEqual({ kind: 'not-eligible' });
  });

  it('never reads the text: a title or detail that says something else changes nothing', () => {
    const misleading = { ...PROBLEM_SLOT_FULL, title: 'Ya tienes una cita', detail: 'not-eligible' };

    expect(appointmentFailure(fail(misleading))).toEqual({ kind: 'slot-full' });
  });

  it('reads the code of the type URI, whatever the host or the path before it', () => {
    const elsewhere = { ...PROBLEM_SLOT_FULL, type: 'https://other.example/errors/v2/slot-full' };

    expect(appointmentFailure(fail(elsewhere))).toEqual({ kind: 'slot-full' });
  });
});

describe('appointmentFailure: by the status when there is no usable code', () => {
  it.each<[string, ApiError, AppointmentFailure]>([
    ['no answer at all', new ApiError(0), { kind: 'unreachable' }],
    ['a bare 401', new ApiError(401), { kind: 'session-expired' }],
    ['a bare 403', new ApiError(403), { kind: 'forbidden' }],
    ['429', new ApiError(429), { kind: 'too-many-requests' }],
    ['a bare 503', new ApiError(503, undefined, 3), { kind: 'busy', retryAfterSeconds: 3 }],
    ['502', new ApiError(502), { kind: 'unavailable', status: 502 }],
    ['504', new ApiError(504), { kind: 'unavailable', status: 504 }],
    ['500', new ApiError(500), { kind: 'unavailable', status: 500 }],
    ['a code nobody knows', new ApiError(418, { type: 'https://yawar.ec/problems/teapot' }), { kind: 'unknown', status: 418 }],
    ['an unexpected 409 without a code', new ApiError(409), { kind: 'unknown', status: 409 }],
  ])('%s', (_label, error, expected) => {
    expect(appointmentFailure(error)).toEqual(expected);
  });

  it('gives "unknown" for anything that is not an ApiError: a programming error is not a lost answer', () => {
    expect(appointmentFailure(new TypeError('failed'))).toEqual({ kind: 'unknown', status: 0 });
    expect(appointmentFailure(new RangeError('The Idempotency-Key must be 8 to 64 characters'))).toEqual({ kind: 'unknown', status: 0 });
    expect(appointmentFailure(undefined)).toEqual({ kind: 'unknown', status: 0 });
  });

  it('keeps "unreachable" for the ApiError with status 0 that the client makes of a timeout or a lost connection', () => {
    expect(appointmentFailure(new ApiError(0))).toEqual({ kind: 'unreachable' });
  });

  it('puts 401 before the code: an expired session is never read as another problem', () => {
    expect(appointmentFailure(new ApiError(401, PROBLEM_SLOT_FULL))).toEqual({ kind: 'session-expired' });
  });
});

describe('isRetryableWithSameKey', () => {
  it.each<AppointmentFailure>([
    { kind: 'donor-not-ready' },
    { kind: 'busy' },
    { kind: 'too-many-requests' },
    { kind: 'unreachable' },
    { kind: 'unavailable', status: 502 },
  ])('repeats the same request after %j', (failure) => {
    expect(isRetryableWithSameKey(failure)).toBe(true);
  });

  it.each<AppointmentFailure>([
    { kind: 'slot-full' },
    { kind: 'already-booked' },
    { kind: 'not-eligible' },
    { kind: 'point-closed' },
    { kind: 'slot-in-the-past' },
    { kind: 'slot-not-found' },
    { kind: 'idempotency-key-reused' },
    { kind: 'stale-appointment' },
    { kind: 'session-expired' },
    { kind: 'forbidden' },
    { kind: 'invalid-request' },
    { kind: 'unknown', status: 418 },
  ])('does not repeat after %j: the answer is final', (failure) => {
    expect(isRetryableWithSameKey(failure)).toBe(false);
  });
});
