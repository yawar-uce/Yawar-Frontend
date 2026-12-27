import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient } from './api';
import { bloodTypeFailure, CONFIRMABLE_BLOOD_TYPES, confirmDonorBloodType, isBloodTypeRetryable, listBloodTypeCorrections } from './bloodTypeStaff';
import { PENDING_CORRECTIONS } from './testing/donorsFixtures';

const DONOR = 'd1000000-0000-4000-8000-000000000001';

function apiAnswering(response: () => Response) {
  const fetchMock = vi.fn<typeof fetch>(async () => response());
  const api = createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch: fetchMock });
  return { api, fetchMock };
}

describe('confirmDonorBloodType', () => {
  it('offers exactly the 8 types of the contract', () => {
    expect([...CONFIRMABLE_BLOOD_TYPES].sort()).toEqual(['A+', 'A-', 'AB+', 'AB-', 'B+', 'B-', 'O+', 'O-']);
  });

  it('sends a PUT with the type in the body only, the donor id in the path and the token', async () => {
    const { api, fetchMock } = apiAnswering(() => new Response(null, { status: 204 }));

    const answer = await confirmDonorBloodType(api, DONOR, 'AB+');

    expect(answer.status).toBe(204);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(`http://gateway/api/v1/donors/${DONOR}/blood-type`);
    expect(init?.method).toBe('PUT');
    expect(init?.body).toBe('{"bloodType":"AB+"}');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer jwt');
  });

  it('refuses an empty donor id or a type outside the contract before anything leaves the device', () => {
    const { api, fetchMock } = apiAnswering(() => new Response(null, { status: 204 }));

    expect(() => confirmDonorBloodType(api, '', 'O+')).toThrow(RangeError);
    // The message of the error never carries the value: it is health data.
    expect(() => confirmDonorBloodType(api, DONOR, 'Z+' as 'O+')).toThrow(/^The blood type is not one of the contract$/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('listBloodTypeCorrections', () => {
  it('reads the open requests', async () => {
    const { api, fetchMock } = apiAnswering(() => Response.json(PENDING_CORRECTIONS));

    const answer = await listBloodTypeCorrections(api);

    expect(answer.data).toEqual(PENDING_CORRECTIONS);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://gateway/api/v1/donors/blood-type-corrections');
  });
});

describe('bloodTypeFailure', () => {
  it.each([
    [400, 'invalid-request', false],
    [401, 'session-expired', false],
    [403, 'forbidden', false],
    [404, 'donor-not-found', false],
    [409, 'changed-meanwhile', true],
    [429, 'too-many-requests', true],
    [0, 'unanswered', true],
    [503, 'unanswered', true],
    [418, 'unknown', false],
  ] as const)('reads %i as %s (the same request may be repeated: %s)', (status, kind, retryable) => {
    expect(bloodTypeFailure(new ApiError(status))).toBe(kind);
    expect(isBloodTypeRetryable(kind)).toBe(retryable);
  });

  it('never calls a programming error an unanswered request', () => {
    expect(bloodTypeFailure(new RangeError('x'))).toBe('unknown');
  });
});
