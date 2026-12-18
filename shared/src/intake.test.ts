import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from './api';
import { INTAKE_PAGE_SIZE_MAX, INTAKE_STATUSES, listIntakeAppointments, recordDonation } from './intake';

const POINT = '3f1b6a52-8c1e-4d6f-9a57-0b6f6c1d2e01';
const APPOINTMENT = 'b1000000-0000-4000-8000-000000000001';
const KEY = '7c9e6679-7425-40de-944b-e07fc1f90ae7'; // gitleaks:allow (a fixed test Idempotency-Key, not a secret)

function fakeApi() {
  const request = vi.fn<(path: string, options?: { method?: string; headers?: Record<string, string>; body?: unknown; signal?: AbortSignal }) => Promise<{ status: number; data: undefined }>>(
    () => Promise.resolve({ status: 200, data: undefined }),
  );
  return { api: { request } as unknown as ApiClient, request };
}

describe('listIntakeAppointments', () => {
  it('asks for the point, the local day, the page and the size of the intake list', async () => {
    const { api, request } = fakeApi();

    await listIntakeAppointments(api, POINT, '2026-12-14', 2, 10);

    const [path, options] = request.mock.calls[0];
    const url = new URL(path, 'http://gateway');
    expect(url.pathname).toBe('/api/v1/appointments');
    expect(Object.fromEntries(url.searchParams)).toEqual({ pointId: POINT, date: '2026-12-14', page: '2', size: '10' });
    expect(options?.method).toBeUndefined();
    expect(options?.headers).toBeUndefined();
  });

  it('defaults to the first page of the size the API defaults to, and passes the abort signal', async () => {
    const { api, request } = fakeApi();
    const controller = new AbortController();

    await listIntakeAppointments(api, POINT, '2026-12-14', undefined, undefined, controller.signal);

    const query = new URL(request.mock.calls[0][0], 'http://gateway').searchParams;
    expect(query.get('page')).toBe('0');
    expect(query.get('size')).toBe('20');
    expect(request.mock.calls[0][1]?.signal).toBe(controller.signal);
  });

  it('accepts the largest page of 50 and refuses what the API would refuse, before sending', () => {
    const { api, request } = fakeApi();

    expect(() => listIntakeAppointments(api, POINT, '2026-12-14', 0, INTAKE_PAGE_SIZE_MAX)).not.toThrow();
    expect(() => listIntakeAppointments(api, POINT, '2026-12-14', 0, 51)).toThrow(RangeError);
    expect(() => listIntakeAppointments(api, POINT, '2026-12-14', 0, 0)).toThrow(RangeError);
    expect(() => listIntakeAppointments(api, POINT, '2026-12-14', -1)).toThrow(RangeError);
    expect(() => listIntakeAppointments(api, POINT, '2026-12-14', 1.5)).toThrow(RangeError);
    expect(() => listIntakeAppointments(api, POINT, '14/12/2026')).toThrow(RangeError);
    expect(() => listIntakeAppointments(api, '', '2026-12-14')).toThrow(RangeError);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('encodes the point id in the query', async () => {
    const { api, request } = fakeApi();

    await listIntakeAppointments(api, 'a&b=c', '2026-12-14');

    expect(new URL(request.mock.calls[0][0], 'http://gateway').searchParams.get('pointId')).toBe('a&b=c');
  });
});

describe('recordDonation', () => {
  it('posts to the donation of the appointment with the Idempotency-Key and no body', async () => {
    const { api, request } = fakeApi();

    await recordDonation(api, APPOINTMENT, KEY);

    const [path, options] = request.mock.calls[0];
    expect(path).toBe(`/api/v1/appointments/${APPOINTMENT}/donation`);
    expect(options?.method).toBe('POST');
    expect(options?.headers).toEqual({ 'Idempotency-Key': KEY });
    expect(options?.body).toBeUndefined();
  });

  it('refuses a key the API would refuse, before anything leaves the device', () => {
    const { api, request } = fakeApi();

    for (const key of ['', 'short', 'has space in it', 'a'.repeat(65)]) expect(() => recordDonation(api, APPOINTMENT, key), key).toThrow(RangeError);
    expect(request).not.toHaveBeenCalled();
  });

  it('encodes the id in the path and passes the abort signal', async () => {
    const { api, request } = fakeApi();
    const controller = new AbortController();

    await recordDonation(api, 'a/b', KEY, controller.signal);

    expect(request.mock.calls[0][0]).toBe('/api/v1/appointments/a%2Fb/donation');
    expect(request.mock.calls[0][1]?.signal).toBe(controller.signal);
  });
});

describe('the statuses of an intake line', () => {
  it('never include CANCELLED, which the API does not list', () => {
    expect([...INTAKE_STATUSES]).toEqual(['BOOKED', 'COMPLETED', 'NO_SHOW']);
  });
});
