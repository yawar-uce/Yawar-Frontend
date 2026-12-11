import { describe, expect, it } from 'vitest';
import { ApiError, type ProblemDetail } from './api';
import { parseProblem, problemCode } from './problem';

describe('problemCode', () => {
  it.each([
    ['https://yawar.ec/problems/slot-full', 'slot-full'],
    ['https://yawar.ec/problems/slot-full/', undefined],
    ['https://yawar.ec/problems/not-eligible?x=1#top', 'not-eligible'],
    ['/problems/busy-try-again', 'busy-try-again'],
    ['point-not-found', 'point-not-found'],
    ['about:blank', undefined],
    ['https://yawar.ec/problems/', undefined],
    ['https://yawar.ec/problems', 'problems'],
    ['https://yawar.ec/', undefined],
    ['https://yawar.ec/problems/Not Valid!', undefined],
    ['', undefined],
    [undefined, undefined],
  ])('reads %s as %s', (type, expected) => {
    expect(problemCode(type)).toBe(expected);
  });
});

describe('parseProblem', () => {
  it('exposes the code, the Spanish texts and the extra members of a problem+json', () => {
    const error = new ApiError(
      422,
      {
        type: 'https://yawar.ec/problems/not-eligible',
        title: 'No puedes reservar todavía',
        detail: 'Tu próxima fecha es el 2 de enero.',
        status: 422,
        nextEligibleDate: '2027-01-02',
      },
      undefined,
    );

    expect(parseProblem(error)).toEqual({
      status: 422,
      code: 'not-eligible',
      title: 'No puedes reservar todavía',
      detail: 'Tu próxima fecha es el 2 de enero.',
      fields: [],
      reason: undefined,
      nextEligibleDate: '2027-01-02',
      retryAfterSeconds: undefined,
    });
  });

  it('lists the invalid fields of invalid-request and the reason of invalid-point', () => {
    const invalidRequest = new ApiError(400, {
      type: 'https://yawar.ec/problems/invalid-request',
      fields: ['page', 'size', 7 as unknown as string],
    });
    const invalidPoint = new ApiError(422, {
      type: 'https://yawar.ec/problems/invalid-point',
      reason: 'valid-to-in-the-past',
    });

    expect(parseProblem(invalidRequest)).toMatchObject({ code: 'invalid-request', fields: ['page', 'size'] });
    expect(parseProblem(invalidPoint)).toMatchObject({ code: 'invalid-point', reason: 'valid-to-in-the-past' });
  });

  it('reads the invalid fields from `properties` too, where the schema of ms-donors declares them', () => {
    // `properties` is not a member of ProblemDetail (ms-appointments has none), hence the casts.
    const body = (value: object) => value as ProblemDetail;
    const nested = new ApiError(400, body({ type: 'https://yawar.ec/problems/invalid-request', properties: { fields: ['preferredPointId', 3] } }));
    const both = new ApiError(400, body({ fields: ['phone'], properties: { fields: ['preferredPointId'] } }));
    const odd = new ApiError(400, body({ properties: null }));

    expect(parseProblem(nested).fields).toEqual(['preferredPointId']);
    expect(parseProblem(both).fields).toEqual(['phone']);
    expect(parseProblem(odd).fields).toEqual([]);
  });

  it('carries Retry-After for busy-try-again', () => {
    const error = new ApiError(503, { type: 'https://yawar.ec/problems/busy-try-again' }, 5);

    expect(parseProblem(error)).toMatchObject({ status: 503, code: 'busy-try-again', retryAfterSeconds: 5 });
  });

  it('never takes the code from the text', () => {
    const error = new ApiError(409, { title: 'slot-full', detail: 'slot-full' });

    expect(parseProblem(error).code).toBeUndefined();
  });

  it.each([
    ['a bare status (401, 403 and gateway pages carry no body)', new ApiError(401)],
    ['a body of another shape', new ApiError(500, 'Bad Gateway' as unknown as never)],
    ['an unusable type', new ApiError(500, { type: 'about:blank' })],
  ])('gives a generic error for %s', (_name, error) => {
    expect(parseProblem(error)).toMatchObject({ status: error.status, code: undefined, fields: [] });
  });

  it('reports an unreachable gateway as status 0 and anything else as generic', () => {
    expect(parseProblem(new ApiError(0))).toMatchObject({ status: 0, code: undefined });
    expect(parseProblem(new TypeError('boom'))).toEqual({ status: 0, fields: [] });
    expect(parseProblem(undefined)).toEqual({ status: 0, fields: [] });
  });
});
