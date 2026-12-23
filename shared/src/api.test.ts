import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient, fileNameFromContentDisposition, requestSignal } from './api';

function clientReturning(response: Response, token: string | undefined = 'jwt') {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(response);
  const client = createApiClient({
    baseUrl: 'http://gateway/',
    getToken: async () => token,
    fetch: fetchMock,
  });
  return { client, fetchMock };
}

function sentHeaders(fetchMock: ReturnType<typeof clientReturning>['fetchMock']) {
  return fetchMock.mock.calls[0][1]?.headers as Headers;
}

describe('createApiClient', () => {
  it('calls the gateway with the bearer token and returns the data', async () => {
    const { client, fetchMock } = clientReturning(Response.json({ id: '1' }));

    const result = await client.request('/api/v1/donors/me');

    expect(fetchMock.mock.calls[0][0]).toBe('http://gateway/api/v1/donors/me');
    expect(sentHeaders(fetchMock).get('Authorization')).toBe('Bearer jwt');
    expect(result).toEqual({ status: 200, data: { id: '1' } });
  });

  it('sends no Authorization header when there is no session', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
    const client = createApiClient({
      baseUrl: 'http://gateway',
      getToken: async () => undefined,
      fetch: fetchMock,
    });

    await client.request('/api/v1/donors');

    expect(sentHeaders(fetchMock).has('Authorization')).toBe(false);
  });

  it('serialises the body and forwards extra headers', async () => {
    const { client, fetchMock } = clientReturning(new Response(null, { status: 202 }));

    await client.request('/api/v1/appointments', {
      method: 'POST',
      body: { slot: 'a' },
      headers: { 'Idempotency-Key': 'key-1' },
    });

    expect(fetchMock.mock.calls[0][1]?.body).toBe('{"slot":"a"}');
    expect(sentHeaders(fetchMock).get('Content-Type')).toBe('application/json');
    expect(sentHeaders(fetchMock).get('Idempotency-Key')).toBe('key-1');
  });

  it('exposes the ETag and the age of degraded data', async () => {
    const { client } = clientReturning(
      Response.json({}, { headers: { ETag: '"3"', 'X-Data-Age': '42' } }),
    );

    const result = await client.request('/api/v1/donors/me');

    expect(result.etag).toBe('"3"');
    expect(result.dataAgeSeconds).toBe(42);
  });

  it('exposes the Date of the server as an ISO instant, and nothing when it is missing or not a date', async () => {
    const withDate = await clientReturning(Response.json({}, { headers: { Date: 'Mon, 14 Dec 2026 15:00:05 GMT' } })).client.request('/api/v1/x');
    const withoutDate = await clientReturning(Response.json({})).client.request('/api/v1/x');
    const garbage = await clientReturning(Response.json({}, { headers: { Date: 'ayer' } })).client.request('/api/v1/x');

    expect(withDate.serverTime).toBe('2026-12-14T15:00:05.000Z');
    expect(withoutDate.serverTime).toBeUndefined();
    expect(garbage.serverTime).toBeUndefined();
  });

  it('throws the problem detail of a failed request', async () => {
    const { client } = clientReturning(
      new Response(JSON.stringify({ title: 'Not a donor' }), {
        status: 422,
        headers: { 'Content-Type': 'application/problem+json' },
      }),
    );

    await expect(client.request('/api/v1/donors/me')).rejects.toMatchObject({
      status: 422,
      message: 'Not a donor',
    });
  });

  it('reports an unreachable gateway as status 0', async () => {
    const client = createApiClient({
      baseUrl: 'http://gateway',
      getToken: async () => undefined,
      fetch: vi.fn<typeof fetch>().mockRejectedValue(new TypeError('offline')),
    });

    await expect(client.request('/api/v1/donors/me')).rejects.toEqual(new ApiError(0));
  });

  it('answers a 204 without a body', async () => {
    const { client } = clientReturning(new Response(null, { status: 204 }));

    const result = await client.request('/api/v1/donors/me', { method: 'DELETE' });

    expect(result.status).toBe(204);
    expect(result.data).toBeUndefined();
  });

  it.each([409, 412, 422, 503])('turns a %i problem+json into an ApiError', async (status) => {
    const { client } = clientReturning(
      new Response(JSON.stringify({ title: 'Problem', status }), {
        status,
        headers: { 'Content-Type': 'application/problem+json' },
      }),
    );

    await expect(client.request('/api/v1/donors/me')).rejects.toMatchObject({
      status,
      problem: { title: 'Problem', status },
    });
  });

  it.each([
    ['5', 5],
    [' 30 ', 30],
    ['Wed, 21 Oct 2026 07:28:00 GMT', undefined],
    ['-1', undefined],
    ['soon', undefined],
  ])('reads Retry-After "%s" as %s seconds', async (header, expected) => {
    const { client } = clientReturning(
      new Response('{}', {
        status: 503,
        headers: { 'Content-Type': 'application/problem+json', 'Retry-After': header },
      }),
    );

    await expect(client.request('/api/v1/appointments')).rejects.toMatchObject({
      status: 503,
      retryAfterSeconds: expected,
    });
  });

  it('keeps the new problem fields of the appointments service', async () => {
    const body = { type: 'https://yawar.ec/problems/not-eligible', status: 422, nextEligibleDate: '2027-01-02' };
    const { client } = clientReturning(
      new Response(JSON.stringify(body), { status: 422, headers: { 'Content-Type': 'application/problem+json' } }),
    );

    await expect(client.request('/api/v1/appointments')).rejects.toMatchObject({ problem: body });
  });
});

describe('requestSignal', () => {
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  it('is only the timeout when the caller gives no signal', async () => {
    const signal = requestSignal(20);

    expect(signal.aborted).toBe(false);
    await sleep(60);
    expect(signal.aborted).toBe(true);
    expect(signal.reason).toMatchObject({ name: 'TimeoutError' });
  });

  it('aborts with the caller, and keeps the time limit when the caller signal is slow', async () => {
    const caller = new AbortController();
    const signal = requestSignal(20, caller.signal);

    await sleep(60);
    expect(caller.signal.aborted).toBe(false);
    expect(signal.aborted).toBe(true);

    const other = new AbortController();
    const cancellable = requestSignal(10_000, other.signal);
    other.abort(new Error('left the page'));
    expect(cancellable.aborted).toBe(true);
    expect((cancellable.reason as Error).message).toBe('left the page');
  });

  it('is already aborted when the caller signal is', () => {
    expect(requestSignal(10_000, AbortSignal.abort(new Error('gone'))).aborted).toBe(true);
  });

  describe('without AbortSignal.any (older browsers)', () => {
    const native = AbortSignal.any;
    beforeEach(() => {
      Object.defineProperty(AbortSignal, 'any', { value: undefined, configurable: true, writable: true });
    });
    afterEach(() => {
      Object.defineProperty(AbortSignal, 'any', { value: native, configurable: true, writable: true });
    });

    it('still follows the caller and the timeout', async () => {
      const caller = new AbortController();
      const cancellable = requestSignal(10_000, caller.signal);
      caller.abort(new Error('left the page'));
      expect(cancellable.aborted).toBe(true);
      expect((cancellable.reason as Error).message).toBe('left the page');

      const slow = requestSignal(20, new AbortController().signal);
      await sleep(60);
      expect(slow.aborted).toBe(true);
    });

    it('is aborted at once when the caller signal already is', () => {
      expect(requestSignal(10_000, AbortSignal.abort(new Error('gone'))).aborted).toBe(true);
    });
  });
});

describe('createApiClient and the time limit', () => {
  it('sends a signal that still times out when the caller provides its own', async () => {
    const fetchMock = vi.fn<typeof fetch>((_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      }),
    );
    const client = createApiClient({ baseUrl: 'http://gateway', getToken: async () => undefined, fetch: fetchMock, timeoutMs: 20 });

    await expect(client.request('/api/v1/donation-points', { signal: new AbortController().signal })).rejects.toMatchObject({ status: 0 });
  });
});

describe('fileNameFromContentDisposition', () => {
  it.each([
    ['attachment; filename="yawar-my-data-2026-12-08.json"', 'yawar-my-data-2026-12-08.json'],
    ['attachment; filename=data.json', 'data.json'],
    ["attachment; filename*=UTF-8''mis%20datos.json", 'mis datos.json'],
    ["attachment; FileName* = UTF-8'es'mis%20datos.json; size=12", 'mis datos.json'],
    ["attachment; filename=plain.json; filename*=UTF-8''extended.json", 'extended.json'],
    ["attachment; filename*=UTF-8''; filename=plain.json", 'plain.json'],
    ["attachment; filename*=no-quotes.json", undefined],
    [`attachment; filename*${' '.repeat(50_000)}`, undefined],
    ['attachment; filename="../../etc/passwd"', 'passwd'],
    ['attachment; filename="..\\\\evil.exe"', 'evil.exe'],
    ['attachment; filename=".."', undefined],
    ['attachment', undefined],
    [null, undefined],
  ])('reads %s', (header, expected) => {
    expect(fileNameFromContentDisposition(header)).toBe(expected);
  });
});

describe('download', () => {
  it('returns the bytes and the file name of the server', async () => {
    const { client, fetchMock } = clientReturning(
      new Response('{"a":1}', {
        headers: {
          'Content-Type': 'application/json',
          'Content-Disposition': 'attachment; filename="export.json"',
        },
      }),
    );

    const file = await client.download('/api/v1/donors/me/export', {
      fallbackFileName: 'fallback.json',
    });

    expect(file.fileName).toBe('export.json');
    expect(await file.blob.text()).toBe('{"a":1}');
    expect(sentHeaders(fetchMock).get('Authorization')).toBe('Bearer jwt');
  });

  it('uses the fallback name when the header is missing', async () => {
    const { client } = clientReturning(new Response('{}'));

    const file = await client.download('/api/v1/donors/me/export', {
      fallbackFileName: 'fallback.json',
    });

    expect(file.fileName).toBe('fallback.json');
  });

  it('sends no Authorization header without a session', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}'));
    const client = createApiClient({
      baseUrl: 'http://gateway',
      getToken: async () => undefined,
      fetch: fetchMock,
    });

    await client.download('/api/v1/donors/me/export', { fallbackFileName: 'f.json' });

    expect(sentHeaders(fetchMock).has('Authorization')).toBe(false);
  });

  it('throws the problem of a failed download', async () => {
    const { client } = clientReturning(
      new Response(JSON.stringify({ title: 'No profile' }), {
        status: 404,
        headers: { 'Content-Type': 'application/problem+json' },
      }),
    );

    await expect(
      client.download('/api/v1/donors/me/export', { fallbackFileName: 'f.json' }),
    ).rejects.toMatchObject({ status: 404, message: 'No profile' });
  });
});
