import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from './api';
import { cancelRequest, createRequest, deliverRequest, dispatchRequest, getRequest, getRequestHistory, listRequests } from './distribution';

const ID = 'a1000002-0000-4000-8000-000000000002';
const KEY = '0f6f2f3e-7c57-4b0e-9d4b-0a7f6f1d2c3b';
const BODY = { bloodType: 'O_NEG', component: 'RBC', quantity: 2, priority: 'URGENT' } as const;

function fake() {
  const request = vi.fn((path: string, options?: Record<string, unknown>) => Promise.resolve({ status: 200, data: { path, options } }));
  return { api: { request } as unknown as ApiClient, request };
}

describe('createRequest', () => {
  it('posts the request with the Idempotency-Key of the intent', async () => {
    const { api, request } = fake();

    await createRequest(api, BODY, KEY);

    expect(request).toHaveBeenCalledExactlyOnceWith('/api/v1/requests', { method: 'POST', body: BODY, headers: { 'Idempotency-Key': KEY } });
  });

  it('sends the hospital logistics names, and leaves the member out when there is none', async () => {
    const { api, request } = fake();

    await createRequest(api, { ...BODY, hospitalCode: 'quito-hcam' }, KEY);
    await createRequest(api, { ...BODY, hospitalCode: undefined }, KEY);

    expect(request.mock.calls[0][1]?.body).toEqual({ ...BODY, hospitalCode: 'quito-hcam' });
    expect(Object.keys(request.mock.calls[1][1]?.body as object)).not.toContain('hospitalCode');
  });

  it('refuses a key or a quantity the API would not accept, before sending', () => {
    const { api, request } = fake();

    expect(() => createRequest(api, BODY, 'corta')).toThrow(RangeError);
    for (const quantity of [0, 51, 1.5]) expect(() => createRequest(api, { ...BODY, quantity }, KEY)).toThrow(RangeError);
    expect(request).not.toHaveBeenCalled();
  });
});

describe('the reads', () => {
  it('lists a page of 20 by default', async () => {
    const { api, request } = fake();

    await listRequests(api);

    expect(request).toHaveBeenCalledWith('/api/v1/requests?page=0&size=20', { signal: undefined });
  });

  it('repeats the status in the query and adds the priority and the page', async () => {
    const { api, request } = fake();

    await listRequests(api, { statuses: ['PENDING', 'RESERVED'], priority: 'EMERGENCY', page: 2, size: 50 });

    expect(request.mock.calls[0][0]).toBe('/api/v1/requests?status=PENDING&status=RESERVED&priority=EMERGENCY&page=2&size=50');
  });

  it('refuses a page or a size out of the limits of the contract', () => {
    const { api } = fake();

    for (const page of [-1, 10_001, 0.5]) expect(() => listRequests(api, { page })).toThrow(RangeError);
    for (const size of [0, 51]) expect(() => listRequests(api, { size })).toThrow(RangeError);
  });

  it('reads one request and a page of its history', async () => {
    const { api, request } = fake();
    const { signal } = new AbortController();

    await getRequest(api, ID, signal);
    await getRequestHistory(api, ID, { page: 1, size: 10, signal });

    expect(request.mock.calls).toEqual([
      [`/api/v1/requests/${ID}`, { signal }],
      [`/api/v1/requests/${ID}/history?page=1&size=10`, { signal }],
    ]);
  });

  it('refuses an empty id instead of calling the list', () => {
    const { api, request } = fake();

    expect(() => getRequest(api, '')).toThrow(RangeError);
    expect(request).not.toHaveBeenCalled();
  });
});

describe('the writes with If-Match', () => {
  it.each([
    ['cancel', cancelRequest],
    ['dispatch', dispatchRequest],
    ['deliver', deliverRequest],
  ] as const)('%s posts without a body and with the ETag of the last read', async (action, write) => {
    const { api, request } = fake();

    await write(api, ID, '"2"');

    expect(request).toHaveBeenCalledExactlyOnceWith(`/api/v1/requests/${ID}/${action}`, { method: 'POST', headers: { 'If-Match': '"2"' } });
  });

  it('refuses to write without a strong ETag', () => {
    const { api, request } = fake();

    for (const etag of ['', '*', 'W/"2"', '2']) expect(() => cancelRequest(api, ID, etag)).toThrow(RangeError);
    expect(request).not.toHaveBeenCalled();
  });
});
