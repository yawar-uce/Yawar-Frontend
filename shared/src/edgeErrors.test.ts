import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient, type TokenRenewal } from './api';
import { appointmentFailure } from './appointmentFailure';
import { intakeFailure } from './intakeFailure';
import { inventoryFailure } from './inventoryFailure';
import { parseProblem } from './problem';

// The edge (Amazon API Gateway and its Lambda authorizer, ADR-051 of the backend) answers its own errors with
// `{"message": "..."}` and application/json; the services answer theirs with application/problem+json.
const edge = (status: number, message: string) => Response.json({ message }, { status });
const problem = (status: number, code: string, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ type: `https://yawar.ec/problems/${code}`, title: 'Título', status }), {
    status,
    headers: { 'Content-Type': 'application/problem+json', ...headers },
  });
const ok = () => Response.json({ id: '1' });

function setUp(answers: Response[], renewal?: TokenRenewal) {
  const fetchMock = vi.fn<typeof fetch>();
  for (const answer of answers) fetchMock.mockResolvedValueOnce(answer);
  const renewToken = vi.fn<(sent: string) => Promise<TokenRenewal>>().mockResolvedValue(renewal ?? { kind: 'valid' });
  const client = createApiClient({ baseUrl: 'https://edge.example.test', getToken: async () => 'old', renewToken, fetch: fetchMock });
  const tokens = () => fetchMock.mock.calls.map(([, init]) => (init?.headers as Headers).get('Authorization'));
  return { client, fetchMock, renewToken, tokens };
}
const failureOf = (call: Promise<unknown>) => call.then(() => expect.unreachable('the call must fail'), (error: unknown) => error as ApiError);

describe('the two formats of an error', () => {
  it.each([
    [401, 'Unauthorized'],
    [403, 'Forbidden'],
    [429, 'Too Many Requests'],
    [503, 'Service Unavailable'],
    [504, 'Endpoint request timed out'],
  ])('a %i of the edge is known by its status: its text is never taken for a problem', async (status, message) => {
    const error = await failureOf(setUp([edge(status, message)]).client.request('/api/v1/donors/me'));

    expect(error).toBeInstanceOf(ApiError);
    expect(error.problem).toBeUndefined();
    expect(parseProblem(error)).toEqual({ status, fields: [] });
  });

  it('a 429 of a service keeps its problem and its Retry-After; the one of the edge has neither', async () => {
    const service = await failureOf(setUp([problem(429, 'rate-limit-exceeded', { 'Retry-After': '12' })]).client.request('/api/v1/fridges'));
    const throttled = await failureOf(setUp([edge(429, 'Too Many Requests')]).client.request('/api/v1/fridges'));

    expect(parseProblem(service)).toMatchObject({ status: 429, code: 'rate-limit-exceeded', title: 'Título', retryAfterSeconds: 12 });
    expect(parseProblem(throttled)).toEqual({ status: 429, fields: [] });
    expect(appointmentFailure(throttled).kind).toBe(appointmentFailure(service).kind);
    expect(intakeFailure(throttled).kind).toBe(intakeFailure(service).kind);
    expect(inventoryFailure(throttled)).toMatchObject({ kind: 'rate-limited', retryAfterSeconds: undefined });
    expect(inventoryFailure(service)).toMatchObject({ kind: 'rate-limited', retryAfterSeconds: 12 });
  });

  it.each(['not json', '[]', 'null', '"text"', '{"message": 5}'])('a body that is neither (%s) leaves the status', async (body) => {
    const answer = new Response(body, { status: 403, headers: { 'Content-Type': 'application/json' } });
    const { client, renewToken } = setUp([answer]);

    expect((await failureOf(client.request('/api/v1/donors/me'))).status).toBe(403);
    expect(renewToken).not.toHaveBeenCalled();
  });
});

describe('a 403 of the edge (R20)', () => {
  it('with an expired token: one renewal and one retry of the same request, with the same Idempotency-Key', async () => {
    const { client, fetchMock, renewToken, tokens } = setUp([edge(403, 'Forbidden'), ok()], { kind: 'renewed', token: 'new' });

    const answer = await client.request('/api/v1/appointments', { method: 'POST', body: { slot: 'a' }, headers: { 'Idempotency-Key': 'key-1' } });

    expect(answer.data).toEqual({ id: '1' });
    expect(renewToken).toHaveBeenCalledExactlyOnceWith('old');
    expect(tokens()).toEqual(['Bearer old', 'Bearer new']);
    for (const [url, init] of fetchMock.mock.calls) {
      expect(url).toBe('https://edge.example.test/api/v1/appointments');
      expect(init).toMatchObject({ method: 'POST', body: '{"slot":"a"}' });
      expect((init?.headers as Headers).get('Idempotency-Key')).toBe('key-1');
    }
  });

  it('that cannot be renewed is an ended session: the screens ask to sign in again', async () => {
    const { client, fetchMock } = setUp([edge(403, 'Forbidden')], { kind: 'ended' });

    const error = await failureOf(client.request('/api/v1/appointments/me'));

    expect(error.status).toBe(401);
    expect(appointmentFailure(error)).toEqual({ kind: 'session-expired' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('with a token that was good is about the role: no permission, and no retry', async () => {
    const { client, fetchMock } = setUp([edge(403, 'Forbidden')], { kind: 'valid' });

    const error = await failureOf(client.request('/api/v1/appointments/me'));

    expect(error.status).toBe(403);
    expect(appointmentFailure(error)).toEqual({ kind: 'forbidden' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('refused again with the new token is about the role too: never a second retry', async () => {
    const { client, fetchMock, renewToken } = setUp([edge(403, 'Forbidden'), edge(403, 'Forbidden')], { kind: 'renewed', token: 'new' });

    expect((await failureOf(client.request('/api/v1/fridges'))).status).toBe(403);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(renewToken).toHaveBeenCalledTimes(1);
  });

  it('applies to a download as well', async () => {
    const { client, tokens } = setUp([edge(403, 'Forbidden'), new Response('{}')], { kind: 'renewed', token: 'new' });

    await client.download('/api/v1/donors/me/export', { fallbackFileName: 'f.json' });

    expect(tokens()).toEqual(['Bearer old', 'Bearer new']);
  });
});

describe('a 403 of a service', () => {
  it.each([
    ['with a problem', () => problem(403, 'hospital-not-allowed')],
    ['with an empty body', () => new Response(null, { status: 403 })],
    ['with a problem that also has a message', () => Response.json({ type: 'about:blank', title: 'Forbidden', message: 'x' }, { status: 403 })],
  ])('%s is about the permission: the token is not renewed', async (_name, answer) => {
    const { client, fetchMock, renewToken } = setUp([answer()], { kind: 'renewed', token: 'new' });

    expect((await failureOf(client.request('/api/v1/requests'))).status).toBe(403);
    expect(renewToken).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
