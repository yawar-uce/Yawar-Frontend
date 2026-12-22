import { describe, expect, it } from 'vitest';
import { ApiError, type ProblemDetail } from './api';
import { distributionFailure, distributionFailureText, mustReload } from './distributionFailure';
import { DISTRIBUTION_PROBLEMS as P } from './testing/distributionFixtures';

const errorOf = (problem: { status: number }) => new ApiError(problem.status, problem as unknown as ProblemDetail);
const read = (problem: { status: number }) => distributionFailure(errorOf(problem));
const write = (problem: { status: number }) => distributionFailure(errorOf(problem), { write: true });
const gateway = (status: number) => ({ type: 'about:blank', status });

describe('distributionFailure', () => {
  it.each([
    ['invalidRequest', 'invalid-request'],
    ['unknownHospital', 'invalid-request'],
    ['keyRequired', 'client-bug'],
    ['keyInvalid', 'client-bug'],
    ['siteMissing', 'rejected'],
    ['siteInvalid', 'rejected'],
    ['notAllowed', 'rejected'],
    ['notFound', 'not-found'],
    ['transition', 'rejected'],
    ['inProgress', 'step-in-progress'],
    ['concurrent', 'concurrent-change'],
    ['stale', 'stale'],
    ['keyReused', 'already-sent'],
    ['ifMatchRequired', 'client-bug'],
  ] as const)('reads %s as %s', (name, kind) => {
    expect(write(P[name])).toMatchObject({ kind, status: P[name].status, title: P[name].title });
  });

  it('decides the answers of the gateway by their status, as in the inventory', () => {
    expect([401, 403, 429, 503, 504].map((status) => write(gateway(status)).kind)).toEqual(['session-expired', 'forbidden', 'rate-limited', 'unavailable', 'unknown-outcome']);
    expect([503, 504].map((status) => read(gateway(status)).kind)).toEqual(['unavailable', 'unavailable']);
  });

  it('keeps a code of a newer service as unknown', () => {
    expect(write({ ...P.transition, type: 'https://yawar.ec/problems/brand-new' } as { status: number }).kind).toBe('unknown');
  });
});

describe('distributionFailureText', () => {
  it('shows the title and the detail of the service as they come, also the ones of a 403 with a code', () => {
    for (const name of ['siteMissing', 'notAllowed', 'notFound', 'transition', 'unknownHospital'] as const) {
      expect(distributionFailureText(write(P[name]))).toEqual({ title: P[name].title, detail: P[name].detail });
    }
  });

  it('says in its own words what a 412, a step in progress and a repeated key mean', () => {
    expect(distributionFailureText(write(P.stale))).toEqual({ title: 'La solicitud cambió, se recargaron los datos.', detail: 'Revisa los datos actuales y vuelve a intentarlo.' });
    expect(distributionFailureText(write(P.inProgress))).toEqual({ title: 'Hay una acción en curso, espera un momento.' });
    expect(distributionFailureText(write(P.keyReused)).title).toBe('Esta solicitud ya fue enviada.');
  });

  it('uses the fixed texts of the inventory for the gateway', () => {
    expect(distributionFailureText(write(gateway(403))).title).toBe('Sin permiso');
    expect(distributionFailureText(write(gateway(504))).title).toBe('No sabemos si el cambio se guardó.');
  });
});

describe('mustReload', () => {
  it('is true when the copy on screen is old or the outcome is unknown', () => {
    for (const problem of [P.stale, P.transition, P.inProgress, gateway(504)]) expect(mustReload(write(problem)), String(problem.status)).toBe(true);
    for (const problem of [P.concurrent, P.invalidRequest, gateway(503), gateway(403)]) expect(mustReload(write(problem)), String(problem.status)).toBe(false);
  });
});
