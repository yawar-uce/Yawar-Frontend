import { describe, expect, it, vi } from 'vitest';
import { createApiClient } from './api';
import {
  changeMyConsent,
  deleteMyAccount,
  exportMyData,
  getMyDonorProfile,
  requestBloodTypeCorrection,
  toUpdateRequest,
  updateMyDonorProfile,
  type DonorResponse,
} from './donors';

function setup(response: Response) {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(response);
  const api = createApiClient({
    baseUrl: 'http://gateway',
    getToken: async () => 'jwt',
    fetch: fetchMock,
  });
  const init = () => fetchMock.mock.calls[0][1];
  return { api, fetchMock, init };
}

const profile: DonorResponse = {
  id: '1',
  birthDate: '1990-05-01',
  sex: 'FEMALE',
  weightKg: 60.5,
  phone: '+593990000000',
  telegramUsername: 'yawar_donor',
  preferredChannel: 'EMAIL',
  preferredPointId: '7d444840-9dc0-11d1-b245-5ffdce74fad2',
  bloodType: 'O+',
  bloodTypeConfirmed: true,
  profileComplete: true,
  missingFields: [],
  nextEligibleDate: null,
  consents: [],
};

describe('getMyDonorProfile', () => {
  it('reads the own profile through the gateway', async () => {
    const { api, fetchMock } = setup(Response.json({ id: '1' }, { headers: { ETag: '"2"' } }));

    const result = await getMyDonorProfile(api);

    expect(fetchMock.mock.calls[0][0]).toBe('http://gateway/api/v1/donors/me');
    expect(result.data).toEqual({ id: '1' });
    expect(result.etag).toBe('"2"');
  });
});

describe('updateMyDonorProfile', () => {
  it('PUTs the body with the ETag exactly as received and returns the new ETag', async () => {
    const body = toUpdateRequest(profile);
    const { api, fetchMock, init } = setup(Response.json(profile, { headers: { ETag: '"4"' } }));

    const result = await updateMyDonorProfile(api, body, '"3"');

    expect(fetchMock.mock.calls[0][0]).toBe('http://gateway/api/v1/donors/me');
    expect(init()?.method).toBe('PUT');
    expect((init()?.headers as Headers).get('If-Match')).toBe('"3"');
    expect(JSON.parse(init()?.body as string)).toEqual(body);
    expect(result.etag).toBe('"4"');
  });

  it.each([409, 412, 422, 428])('rejects with status %i', async (status) => {
    const { api } = setup(new Response(null, { status }));

    await expect(updateMyDonorProfile(api, {}, '"3"')).rejects.toMatchObject({ status });
  });
});

describe('toUpdateRequest', () => {
  it('keeps the fields the form does not edit so the full replace does not erase them', () => {
    const request = toUpdateRequest(profile);

    expect(request.bloodType).toBe('O+');
    expect(request.preferredPointId).toBe(profile.preferredPointId);
    expect(request).not.toHaveProperty('id');
    expect(request).not.toHaveProperty('consents');
    expect(request).not.toHaveProperty('bloodTypeConfirmed');
  });
});

describe('changeMyConsent', () => {
  it('POSTs the wanted state of the purpose', async () => {
    const { api, fetchMock, init } = setup(Response.json(profile));

    await changeMyConsent(api, 'COMMUNICATIONS', false);

    expect(fetchMock.mock.calls[0][0]).toBe('http://gateway/api/v1/donors/me/consents');
    expect(init()?.method).toBe('POST');
    expect(JSON.parse(init()?.body as string)).toEqual({
      purpose: 'COMMUNICATIONS',
      granted: false,
    });
  });
});

describe('exportMyData', () => {
  it('returns the file under the name given by the API', async () => {
    const { api, fetchMock } = setup(
      new Response('{}', {
        headers: {
          'Content-Type': 'application/json',
          'Content-Disposition': 'attachment; filename="yawar-my-data-2026-12-08.json"',
        },
      }),
    );

    const file = await exportMyData(api);

    expect(fetchMock.mock.calls[0][0]).toBe('http://gateway/api/v1/donors/me/export');
    expect(file.fileName).toBe('yawar-my-data-2026-12-08.json');
  });

  it('falls back to a fixed name', async () => {
    const { api } = setup(new Response('{}'));

    expect((await exportMyData(api)).fileName).toBe('yawar-my-data.json');
  });
});

describe('deleteMyAccount', () => {
  it('DELETEs with the typed email and accepts the 204', async () => {
    const { api, fetchMock, init } = setup(new Response(null, { status: 204 }));

    const result = await deleteMyAccount(api, 'ana@example.test');

    expect(fetchMock.mock.calls[0][0]).toBe('http://gateway/api/v1/donors/me');
    expect(init()?.method).toBe('DELETE');
    expect(JSON.parse(init()?.body as string)).toEqual({ email: 'ana@example.test' });
    expect(result.status).toBe(204);
  });

  it.each([403, 409, 422, 503])('rejects with status %i', async (status) => {
    const { api } = setup(new Response(null, { status }));

    await expect(deleteMyAccount(api, 'ana@example.test')).rejects.toMatchObject({ status });
  });
});

describe('requestBloodTypeCorrection', () => {
  it('POSTs without a body and accepts the 202', async () => {
    const { api, fetchMock, init } = setup(new Response(null, { status: 202 }));

    const result = await requestBloodTypeCorrection(api);

    expect(fetchMock.mock.calls[0][0]).toBe('http://gateway/api/v1/donors/me/blood-type-correction');
    expect(init()?.method).toBe('POST');
    expect(init()?.body).toBeUndefined();
    expect(result.status).toBe(202);
  });
});
