import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient } from './api';
import {
  closeDonationPoint,
  createDonationPoint,
  DAYS_OF_WEEK,
  getDonationPoint,
  listDonationPoints,
  POINT_STATUSES,
  POINT_TYPES,
  toUpdatePointRequest,
  updateDonationPoint,
  type PointResponse,
} from './points';
import { parseProblem } from './problem';
import {
  POINT_CLOSE_TEMPORARY,
  POINT_CLOSED,
  POINT_CREATE_FIXED,
  POINT_CREATE_TEMPORARY,
  POINT_FIXED,
  POINT_TEMPORARY,
  POINT_UPDATE,
  POINTS_PAGE_FIRST,
  PROBLEM_CONCURRENT_CHANGE,
  PROBLEM_IF_MATCH_REQUIRED,
  PROBLEM_INVALID_POINT,
  PROBLEM_INVALID_POINT_REQUEST,
  PROBLEM_INVALID_REQUEST,
  PROBLEM_POINT_CLOSED,
  PROBLEM_POINT_NOT_FOUND,
  PROBLEM_STALE_POINT,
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

describe('createDonationPoint', () => {
  it('POSTs the body to the collection with the token and no ETag header, and returns the point with its ETag', async () => {
    const created = { ...POINT_FIXED, id: 'new-id' };
    const { api, fetchMock, init } = setup(Response.json(created, { status: 201, headers: { ETag: '"0"', Location: '/api/v1/donation-points/new-id' } }));

    const result = await createDonationPoint(api, POINT_CREATE_FIXED);

    expect(fetchMock.mock.calls[0][0]).toBe('http://gateway/api/v1/donation-points');
    expect(init()?.method).toBe('POST');
    expect(JSON.parse(String(init()?.body))).toEqual(POINT_CREATE_FIXED);
    const headers = new Headers(init()?.headers);
    expect(headers.get('Authorization')).toBe('Bearer jwt');
    expect(headers.get('If-Match')).toBeNull();
    expect(result).toMatchObject({ status: 201, etag: '"0"', data: created });
  });

  it('fails with the fields of an invalid-request problem', async () => {
    const { api } = setup(problem(PROBLEM_INVALID_POINT_REQUEST, 400));

    expect(parseProblem(await createDonationPoint(api, POINT_CREATE_FIXED).catch((failure: unknown) => failure))).toMatchObject({
      status: 400,
      code: 'invalid-request',
      fields: ['lat', 'name'],
    });
  });

  it('fails with the reason of an invalid-point problem', async () => {
    const { api } = setup(problem(PROBLEM_INVALID_POINT, 422));

    expect(parseProblem(await createDonationPoint(api, POINT_CREATE_TEMPORARY).catch((failure: unknown) => failure))).toMatchObject({
      status: 422,
      code: 'invalid-point',
      reason: 'validTo is before today',
    });
  });

  it('fails with status 403 and no code for a token without a staff role', async () => {
    const { api } = setup(new Response(null, { status: 403 }));

    expect(parseProblem(await createDonationPoint(api, POINT_CREATE_FIXED).catch((failure: unknown) => failure))).toMatchObject({
      status: 403,
      code: undefined,
    });
  });
});

describe('updateDonationPoint', () => {
  it('PUTs the body to the point with If-Match exactly as the ETag was read', async () => {
    const { api, fetchMock, init } = setup(Response.json({ ...POINT_FIXED, name: POINT_UPDATE.name }, { headers: { ETag: '"4"' } }));

    const result = await updateDonationPoint(api, POINT_FIXED.id, POINT_UPDATE, '"3"');

    expect(fetchMock.mock.calls[0][0]).toBe(`http://gateway/api/v1/donation-points/${POINT_FIXED.id}`);
    expect(init()?.method).toBe('PUT');
    expect(new Headers(init()?.headers).get('If-Match')).toBe('"3"');
    expect(JSON.parse(String(init()?.body))).toEqual(POINT_UPDATE);
    expect(result.etag).toBe('"4"');
  });

  it('encodes the id so it cannot change the path', async () => {
    const { api, fetchMock } = setup(Response.json(POINT_FIXED));

    await updateDonationPoint(api, '../donors/me', POINT_UPDATE, '"1"');

    expect(fetchMock.mock.calls[0][0]).toBe('http://gateway/api/v1/donation-points/..%2Fdonors%2Fme');
  });

  it.each([
    [409, PROBLEM_CONCURRENT_CHANGE, 'concurrent-change'],
    [412, PROBLEM_STALE_POINT, 'stale-point'],
    [422, PROBLEM_POINT_CLOSED, 'point-closed'],
    [422, PROBLEM_INVALID_POINT, 'invalid-point'],
    [428, PROBLEM_IF_MATCH_REQUIRED, 'if-match-required'],
    [404, PROBLEM_POINT_NOT_FOUND, 'point-not-found'],
  ])('fails with status %i and the code %s', async (status, body, code) => {
    const { api } = setup(problem(body, status));

    expect(parseProblem(await updateDonationPoint(api, POINT_FIXED.id, POINT_UPDATE, '"3"').catch((failure: unknown) => failure))).toMatchObject({ status, code });
  });
});

describe('toUpdatePointRequest', () => {
  it('keeps the data of a fixed point and sends no validity dates', () => {
    const request = toUpdatePointRequest(POINT_FIXED);

    expect(request).toMatchObject({ name: POINT_FIXED.name, address: POINT_FIXED.address, lat: POINT_FIXED.lat, lon: POINT_FIXED.lon, status: 'ACTIVE' });
    expect(request.schedules).toEqual(POINT_FIXED.schedules);
    expect(Object.keys(request)).not.toContain('validFrom');
    expect(Object.keys(request)).not.toContain('validTo');
    expect(Object.keys(request)).not.toContain('type');
    expect(Object.keys(request)).not.toContain('freeSlots');
    expect(Object.keys(request)).not.toContain('id');
  });

  it('keeps the validity dates of a temporary point', () => {
    expect(toUpdatePointRequest(POINT_TEMPORARY)).toMatchObject({ validFrom: '2026-12-14', validTo: '2026-12-18' });
  });

  it('leaves out a date the point does not have, and a slot size or capacity it does not state', () => {
    const point: PointResponse = {
      ...POINT_TEMPORARY,
      validFrom: null,
      validTo: undefined,
      schedules: [{ dayOfWeek: 'MONDAY', opens: '08:00:00', closes: '12:00:00' }],
    };

    const request = toUpdatePointRequest(point);

    expect(Object.keys(request)).not.toContain('validFrom');
    expect(Object.keys(request)).not.toContain('validTo');
    expect(request.schedules).toEqual([{ dayOfWeek: 'MONDAY', opens: '08:00:00', closes: '12:00:00' }]);
  });

  it('does not share the schedule array with the point', () => {
    const request = toUpdatePointRequest(POINT_FIXED);

    expect(request.schedules).not.toBe(POINT_FIXED.schedules);
    expect(request.schedules[0]).not.toBe(POINT_FIXED.schedules[0]);
  });
});

describe('closeDonationPoint', () => {
  it('PUTs the current data of the point with status CLOSED and the ETag read with it', async () => {
    const { api, fetchMock, init } = setup(Response.json({ ...POINT_TEMPORARY, status: 'CLOSED', freeSlots: [] }, { headers: { ETag: '"2"' } }));

    const result = await closeDonationPoint(api, POINT_TEMPORARY, '"1"');

    expect(fetchMock.mock.calls[0][0]).toBe(`http://gateway/api/v1/donation-points/${POINT_TEMPORARY.id}`);
    expect(init()?.method).toBe('PUT');
    expect(new Headers(init()?.headers).get('If-Match')).toBe('"1"');
    expect(JSON.parse(String(init()?.body))).toEqual(POINT_CLOSE_TEMPORARY);
    expect(result.data.status).toBe('CLOSED');
  });

  it('closes a point that is already closed the same way (the API answers 200 and changes nothing)', async () => {
    const { api, init } = setup(Response.json(POINT_CLOSED));

    await closeDonationPoint(api, POINT_CLOSED, '"9"');

    expect(JSON.parse(String(init()?.body))).toMatchObject({ status: 'CLOSED' });
  });

  it('fails with stale-point when the point changed after it was read', async () => {
    const { api } = setup(problem(PROBLEM_STALE_POINT, 412));

    expect(parseProblem(await closeDonationPoint(api, POINT_FIXED, '"1"').catch((failure: unknown) => failure))).toMatchObject({
      status: 412,
      code: 'stale-point',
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
