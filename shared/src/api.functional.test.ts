import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ApiError, createApiClient, type ProblemDetail } from './api';

// Functional tests (YAW-223): the client of the gateway talks to a real HTTP server of Node, over the network stack, so
// headers, ETags, status codes and file downloads are the ones fetch really sends and receives. The server plays ms-donors:
// one resource with an ETag, If-Match on writes, problem+json on errors.
interface Seen {
  method: string;
  url: string;
  authorization?: string;
  ifMatch?: string;
  accept?: string;
  body: string;
}

let server: Server;
let baseUrl: string;
let seen: Seen[];
let version: number;
let resource: { name: string };

const send = (response: ServerResponse, status: number, headers: Record<string, string>, body?: string | Buffer) => {
  response.writeHead(status, headers);
  response.end(body);
};

const problem = (response: ServerResponse, status: number, extra: ProblemDetail = {}) =>
  send(
    response,
    status,
    { 'Content-Type': 'application/problem+json' },
    JSON.stringify({ type: 'about:blank', title: `Problem ${status}`, status, ...extra }),
  );

async function handle(request: IncomingMessage, response: ServerResponse) {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  const body = Buffer.concat(chunks).toString('utf8');
  const url = request.url ?? '/';
  seen.push({
    method: request.method ?? 'GET',
    url,
    authorization: request.headers.authorization,
    ifMatch: request.headers['if-match'],
    accept: request.headers.accept,
    body,
  });

  if (!request.headers.authorization?.startsWith('Bearer ')) return problem(response, 401, { title: 'Unauthorized' });

  if (url === '/api/v1/donors/me' && request.method === 'GET') {
    return send(response, 200, { 'Content-Type': 'application/json', ETag: `"${version}"` }, JSON.stringify(resource));
  }
  if (url === '/api/v1/donors/me' && request.method === 'PUT') {
    if (request.headers['if-match'] !== `"${version}"`) {
      return problem(response, 412, { title: 'Precondition Failed', detail: 'The profile changed in another session.' });
    }
    resource = JSON.parse(body) as { name: string };
    version += 1;
    return send(response, 200, { 'Content-Type': 'application/json', ETag: `"${version}"` }, JSON.stringify(resource));
  }
  if (url === '/api/v1/donors/me' && request.method === 'DELETE') return send(response, 204, {});
  if (url === '/api/v1/degraded') {
    return send(response, 200, { 'Content-Type': 'application/json', 'X-Data-Age': '42' }, JSON.stringify({ cached: true }));
  }
  if (url === '/api/v1/export') {
    return send(
      response,
      200,
      {
        'Content-Type': 'application/json',
        'Content-Disposition': `attachment; filename="../../etc/yawar-my-data.json"; filename*=UTF-8''yawar-mi-informaci%C3%B3n.json`,
      },
      JSON.stringify({ profile: resource }),
    );
  }
  if (url === '/api/v1/export-plain') {
    return send(response, 200, { 'Content-Type': 'application/octet-stream' }, Buffer.from([1, 2, 3, 4]));
  }
  if (url === '/api/v1/forbidden') return problem(response, 403, { title: 'Forbidden', detail: 'Staff tokens cannot use donor endpoints.' });
  if (url === '/api/v1/gone') return problem(response, 410, { title: 'Gone' });
  if (url === '/api/v1/broken') return send(response, 500, { 'Content-Type': 'text/html' }, '<h1>Bad gateway</h1>');
  if (url === '/api/v1/broken-json') return send(response, 502, { 'Content-Type': 'application/json' }, '{not json');
  if (url === '/api/v1/slow') return; // never answers: the client must time out
  return problem(response, 404, { title: 'Not Found' });
}

beforeAll(async () => {
  server = createServer((request, response) => {
    handle(request, response).catch(() => send(response, 500, {}));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  seen = [];
  version = 1;
  resource = { name: 'Ana' };
});

const clientWith = (token: string | undefined, timeoutMs?: number) =>
  createApiClient({ baseUrl: `${baseUrl}/`, getToken: async () => token, timeoutMs });
const client = (timeoutMs?: number) => clientWith('jwt', timeoutMs);

const failure = async (run: () => Promise<unknown>): Promise<ApiError> => {
  try {
    await run();
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError);
    return error as ApiError;
  }
  throw new Error('the request was expected to fail');
};

describe('the client against an HTTP server', () => {
  it('reads a resource with its bearer token and returns the ETag', async () => {
    const result = await client().request<{ name: string }>('/api/v1/donors/me');

    expect(result).toMatchObject({ status: 200, data: { name: 'Ana' }, etag: '"1"' });
    expect(seen[0]).toMatchObject({ method: 'GET', authorization: 'Bearer jwt', accept: 'application/json' });
  });

  it('saves with If-Match, gets the new ETag, and the next write needs it', async () => {
    const api = client();
    const { etag } = await api.request('/api/v1/donors/me');

    const saved = await api.request<{ name: string }>('/api/v1/donors/me', {
      method: 'PUT',
      body: { name: 'Ana María' },
      headers: { 'If-Match': etag! },
    });

    expect(saved).toMatchObject({ status: 200, data: { name: 'Ana María' }, etag: '"2"' });
    expect(seen[1]).toMatchObject({ method: 'PUT', ifMatch: '"1"' });
    expect(JSON.parse(seen[1].body)).toEqual({ name: 'Ana María' });

    const stale = await failure(() =>
      api.request('/api/v1/donors/me', { method: 'PUT', body: { name: 'Otra' }, headers: { 'If-Match': etag! } }),
    );
    expect(stale.status).toBe(412);
  });

  it('fails with 412 and the problem when the ETag is stale', async () => {
    const api = client();
    version = 7; // another session saved in the meantime

    const error = await failure(() =>
      api.request('/api/v1/donors/me', { method: 'PUT', body: { name: 'x' }, headers: { 'If-Match': '"1"' } }),
    );

    expect(error.status).toBe(412);
    expect(error.problem).toMatchObject({ title: 'Precondition Failed', detail: 'The profile changed in another session.' });
    expect(error.message).toBe('Precondition Failed');
    expect(resource).toEqual({ name: 'Ana' }); // nothing was written
  });

  it('fails with 401 when there is no token, and sends no Authorization header', async () => {
    const error = await failure(() => clientWith(undefined).request('/api/v1/donors/me'));

    expect(error.status).toBe(401);
    expect(error.problem?.title).toBe('Unauthorized');
    expect(seen[0].authorization).toBeUndefined();
  });

  it.each([
    ['/api/v1/forbidden', 403, 'Forbidden'],
    ['/api/v1/gone', 410, 'Gone'],
    ['/api/v1/missing', 404, 'Not Found'],
  ] as const)('turns the problem+json of %s into an ApiError', async (path, status, title) => {
    const error = await failure(() => client().request(path));

    expect(error).toMatchObject({ name: 'ApiError', status });
    expect(error.problem).toMatchObject({ title, status });
  });

  it('keeps the status of an error that is not problem+json, with no problem', async () => {
    const html = await failure(() => client().request('/api/v1/broken'));
    expect(html.status).toBe(500);
    expect(html.problem).toBeUndefined();
    expect(html.message).toBe('API request failed with status 500');

    const badJson = await failure(() => client().request('/api/v1/broken-json'));
    expect(badJson.status).toBe(502);
    expect(badJson.problem).toBeUndefined();
  });

  it('returns no data for a 204 and reads the age of degraded data', async () => {
    expect(await client().request('/api/v1/donors/me', { method: 'DELETE' })).toMatchObject({ status: 204, data: undefined });
    expect(await client().request('/api/v1/degraded')).toMatchObject({ data: { cached: true }, dataAgeSeconds: 42 });
  });

  it('reports status 0 when the server cannot be reached', async () => {
    const lost = createApiClient({ baseUrl: 'http://127.0.0.1:1', getToken: async () => 'jwt' });

    expect((await failure(() => lost.request('/api/v1/donors/me'))).status).toBe(0);
  });

  it('gives up with status 0 when the server never answers', async () => {
    const error = await failure(() => client(150).request('/api/v1/slow'));

    expect(error.status).toBe(0);
  });

  it('downloads a file named by the server, reduced to a safe name', async () => {
    const file = await client().download('/api/v1/export', { fallbackFileName: 'fallback.json' });

    expect(file.fileName).toBe('yawar-mi-información.json'); // filename* wins and is not a path
    expect(JSON.parse(await file.blob.text())).toEqual({ profile: { name: 'Ana' } });
    expect(seen[0].accept).toBe('application/json, */*');
    expect(seen[0].authorization).toBe('Bearer jwt');
  });

  it('downloads the bytes as they are and uses the fallback name when there is no header', async () => {
    const file = await client().download('/api/v1/export-plain', { fallbackFileName: 'fallback.bin' });

    expect(file.fileName).toBe('fallback.bin');
    expect(new Uint8Array(await file.blob.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
  });

  it('fails a download with the problem of the server', async () => {
    const error = await failure(() => client().download('/api/v1/forbidden', { fallbackFileName: 'x' }));

    expect(error).toMatchObject({ status: 403, problem: { title: 'Forbidden' } });
  });
});
