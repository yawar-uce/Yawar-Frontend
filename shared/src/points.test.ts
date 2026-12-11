import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient } from './api';
import { DAYS_OF_WEEK, getDonationPoint, listDonationPoints, POINT_STATUSES, POINT_TYPES } from './points';
import { parseProblem } from './problem';
import {
  POINT_FIXED,
  POINTS_PAGE_FIRST,
  PROBLEM_INVALID_REQUEST,
  PROBLEM_POINT_NOT_FOUND,
} from './testing/appointmentsFixtures';

function setup(response: Response) {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(response);
  const api = createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch: fetchMock });
  const init = () => fetchMock.mock.calls[0][1];
  return { api, fetchMock, init };
}

const problem = (body: unknown, status: number, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/problem+json', ...extra } });

describe('listDonationPoints', () => {
  it('asks the gateway for the first page of 20 with the token', async () => {
    const { api, fetchMock, init } = setup(Response.json(POINTS_PAGE_FIRST));

    const result = await listDonationPoints(api);

    expect(fetchMock.mock.calls[0][0]).toBe('http://gateway/api/v1/donation-points?page=0&size=20');
    expect(init()?.method).toBe('GET');
    expect(new Headers(init()?.headers).get('Authorization')).toBe('Bearer jwt');
    expect(result.data).toEqual(POINTS_PAGE_FIRST);
  });

  it('passes the page and size asked for', async () => {
    const { api, fetchMock } = setup(Response.json(POINTS_PAGE_FIRST));

    await listDonationPoints(api, { page: 2, size: 50 });

    expect(fetchMock.mock.calls[0][0]).toBe('http://gateway/api/v1/donation-points?page=2&size=50');
  });

  it('reports how stale the answer is when the gateway serves degraded data', async () => {
    const { api } = setup(Response.json(POINTS_PAGE_FIRST, { headers: { 'X-Data-Age': '42' } }));

    expect((await listDonationPoints(api)).dataAgeSeconds).toBe(42);
  });

  it('fails with the code of an invalid-request problem', async () => {
    const { api } = setup(problem(PROBLEM_INVALID_REQUEST, 400));

    const error = await listDonationPoints(api).catch((failure: unknown) => failure);

    expect(error).toBeInstanceOf(ApiError);
    expect(parseProblem(error)).toMatchObject({ status: 400, code: 'invalid-request', fields: ['size'] });
  });

  it('fails with status 401 and no code when the token is rejected', async () => {
    const { api } = setup(new Response(null, { status: 401, headers: { 'WWW-Authenticate': 'Bearer' } }));

    expect(parseProblem(await listDonationPoints(api).catch((failure: unknown) => failure))).toMatchObject({
      status: 401,
      code: undefined,
    });
  });

  it('keeps Retry-After of a 503', async () => {
    const { api } = setup(problem({ type: 'https://yawar.ec/problems/busy-try-again', status: 503 }, 503, { 'Retry-After': '3' }));

    expect(parseProblem(await listDonationPoints(api).catch((failure: unknown) => failure))).toMatchObject({
      code: 'busy-try-again',
      retryAfterSeconds: 3,
    });
  });
});

describe('getDonationPoint', () => {
  it('reads one point and its ETag', async () => {
    const { api, fetchMock } = setup(Response.json(POINT_FIXED, { headers: { ETag: '"3"' } }));

    const result = await getDonationPoint(api, POINT_FIXED.id);

    expect(fetchMock.mock.calls[0][0]).toBe(`http://gateway/api/v1/donation-points/${POINT_FIXED.id}`);
    expect(result.data).toEqual(POINT_FIXED);
    expect(result.etag).toBe('"3"');
  });

  it('encodes the id so it cannot change the path', async () => {
    const { api, fetchMock } = setup(Response.json(POINT_FIXED));

    await getDonationPoint(api, '../donors/me');

    expect(fetchMock.mock.calls[0][0]).toBe('http://gateway/api/v1/donation-points/..%2Fdonors%2Fme');
  });

  it('fails with point-not-found for a point that is not visible', async () => {
    const { api } = setup(problem(PROBLEM_POINT_NOT_FOUND, 404));

    expect(parseProblem(await getDonationPoint(api, 'x').catch((failure: unknown) => failure))).toMatchObject({
      status: 404,
      code: 'point-not-found',
    });
  });
});

describe('the enum lists of the client', () => {
  it('list every value once, the week starting on Monday', () => {
    expect(DAYS_OF_WEEK).toHaveLength(7);
    expect(DAYS_OF_WEEK[0]).toBe('MONDAY');
    expect(new Set(DAYS_OF_WEEK).size).toBe(7);
    expect(POINT_TYPES).toEqual(['FIXED', 'TEMPORARY']);
    expect(POINT_STATUSES).toEqual(['ACTIVE', 'CLOSED']);
  });
});
