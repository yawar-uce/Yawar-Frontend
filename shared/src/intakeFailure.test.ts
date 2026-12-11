import { describe, expect, it } from 'vitest';
import { ApiError, type ProblemDetail } from './api';
import { intakeFailure, isIntakeRetryable, type IntakeFailure } from './intakeFailure';

const problem = (code: string, status: number, more: Partial<ProblemDetail> = {}): ProblemDetail => ({
  type: `https://yawar.ec/problems/${code}`,
  title: 'Título',
  status,
  detail: 'Detalle',
  ...more,
});

describe('intakeFailure', () => {
  it.each([
    ['point-not-found', 404],
    ['appointment-not-found', 404],
    ['appointment-not-bookable-state', 409],
    ['donation-already-recorded', 409],
    ['idempotency-key-reused', 422],
    ['profile-incomplete', 422],
    ['appointment-not-today', 422],
  ] as const)('maps the code %s (%i) to the kind of the same name', (code, status) => {
    expect(intakeFailure(new ApiError(status, problem(code, status)))).toEqual({ kind: code });
  });

  it('maps not-eligible with the next eligible date when the API gives it, and without it otherwise', () => {
    expect(intakeFailure(new ApiError(422, problem('not-eligible', 422, { nextEligibleDate: '2027-03-04' })))).toEqual({ kind: 'not-eligible', nextEligibleDate: '2027-03-04' });
    expect(intakeFailure(new ApiError(422, problem('not-eligible', 422)))).toEqual({ kind: 'not-eligible' });
  });

  it('maps donor-not-ready and busy with their Retry-After', () => {
    expect(intakeFailure(new ApiError(409, problem('donor-not-ready', 409), 5))).toEqual({ kind: 'donor-not-ready', retryAfterSeconds: 5 });
    expect(intakeFailure(new ApiError(503, problem('busy-try-again', 503), 2))).toEqual({ kind: 'busy', retryAfterSeconds: 2 });
    expect(intakeFailure(new ApiError(503, problem('busy-try-again', 503)))).toEqual({ kind: 'busy', retryAfterSeconds: undefined });
  });

  it('tells a date outside the window from any other invalid request, by the field the API names', () => {
    expect(intakeFailure(new ApiError(400, problem('invalid-request', 400, { fields: ['date'] })))).toEqual({ kind: 'invalid-date' });
    expect(intakeFailure(new ApiError(400, problem('invalid-request', 400, { fields: ['page', 'size'] })))).toEqual({ kind: 'invalid-request' });
    expect(intakeFailure(new ApiError(400, problem('invalid-request', 400)))).toEqual({ kind: 'invalid-request' });
  });

  it('reads a key problem as an invalid request (a client bug)', () => {
    expect(intakeFailure(new ApiError(400, problem('idempotency-key-required', 400)))).toEqual({ kind: 'invalid-request' });
    expect(intakeFailure(new ApiError(400, problem('idempotency-key-invalid', 400)))).toEqual({ kind: 'invalid-request' });
  });

  it('goes by the status first for the answers with no body', () => {
    expect(intakeFailure(new ApiError(401))).toEqual({ kind: 'session-expired' });
    expect(intakeFailure(new ApiError(403))).toEqual({ kind: 'forbidden' });
    expect(intakeFailure(new ApiError(429))).toEqual({ kind: 'too-many-requests' });
    expect(intakeFailure(new ApiError(0))).toEqual({ kind: 'unreachable' });
  });

  it('never reads the text of the message', () => {
    expect(intakeFailure(new ApiError(409, { ...problem('donation-already-recorded', 409), title: 'No elegible', detail: 'not-eligible' }))).toEqual({
      kind: 'donation-already-recorded',
    });
  });

  it('falls back to busy, unavailable and unknown by status', () => {
    expect(intakeFailure(new ApiError(503))).toEqual({ kind: 'busy', retryAfterSeconds: undefined });
    expect(intakeFailure(new ApiError(502))).toEqual({ kind: 'unavailable', status: 502 });
    expect(intakeFailure(new ApiError(418))).toEqual({ kind: 'unknown', status: 418 });
    expect(intakeFailure(new ApiError(409, problem('something-new', 409)))).toEqual({ kind: 'unknown', status: 409 });
  });

  it('reads an error that is not an ApiError as unknown, never as unreachable', () => {
    expect(intakeFailure(new RangeError('The Idempotency-Key must be 8 to 64 characters'))).toEqual({ kind: 'unknown', status: 0 });
    expect(intakeFailure(undefined)).toEqual({ kind: 'unknown', status: 0 });
  });
});

describe('isIntakeRetryable', () => {
  const retryable: IntakeFailure[] = [{ kind: 'donor-not-ready' }, { kind: 'busy' }, { kind: 'too-many-requests' }, { kind: 'unreachable' }, { kind: 'unavailable', status: 502 }];
  const final: IntakeFailure[] = [
    { kind: 'donation-already-recorded' },
    { kind: 'appointment-not-bookable-state' },
    { kind: 'appointment-not-today' },
    { kind: 'profile-incomplete' },
    { kind: 'not-eligible' },
    { kind: 'idempotency-key-reused' },
    { kind: 'appointment-not-found' },
    { kind: 'point-not-found' },
    { kind: 'invalid-date' },
    { kind: 'invalid-request' },
    { kind: 'session-expired' },
    { kind: 'forbidden' },
    { kind: 'unknown', status: 418 },
  ];

  it.each(retryable.map((failure) => ({ kind: failure.kind, failure })))('repeats the same request for $kind', ({ failure }) => {
    expect(isIntakeRetryable(failure)).toBe(true);
  });

  it.each(final.map((failure) => ({ kind: failure.kind, failure })))('does not repeat for $kind', ({ failure }) => {
    expect(isIntakeRetryable(failure)).toBe(false);
  });
});
