import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient } from './api';
import { downloadReport, getDashboard, getExpiryRisk, listForecasts, listModels, periodDays } from './analytics';
import { analyticsFailure, analyticsFailureText, canRepeat } from './analyticsFailure';
import { getTrainingRun, trainModels } from './analyticsTraining';

const POINT = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const RUN = '4c5d6e7f-8a9b-4c0d-9e1f-2a3b4c5d6e7f';
const KEY = '0f8fad5b-d9cb-469f-a165-70867728950e';

interface Sent {
  call: string;
  body?: unknown;
  key: string | null;
}

/** A real client over a `fetch` that answers the bodies in order and remembers what was sent. */
function clientOf(...bodies: unknown[]) {
  const sent: Sent[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    sent.push({
      call: `${init?.method ?? 'GET'} ${String(input).replace('http://gateway/api/v1/analytics', '')}`,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      key: new Headers(init?.headers).get('Idempotency-Key'),
    });
    // As a real fetch: a cancelled signal ends the call.
    if (init?.signal?.aborted) throw new DOMException('The operation was aborted.', 'AbortError');
    const body = bodies.length > 1 ? bodies.shift() : bodies[0];
    return body instanceof Response ? body : Response.json(body);
  });
  return { api: createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch }), sent, calls: () => sent.map(({ call }) => call) };
}
const problem = (status: number, body?: object, headers: Record<string, string> = {}) =>
  new Response(body ? JSON.stringify(body) : null, { status, headers: { ...(body && { 'Content-Type': 'application/problem+json' }), ...headers } });
const failureOf = async (run: Promise<unknown>, write = false) => analyticsFailure(await run.then(() => undefined, (error: unknown) => error), { write });

describe('periodDays', () => {
  it.each([
    ['2026-12-24', '2026-12-24', 1],
    ['2026-12-01', '2026-12-30', 30],
    // A leap year from end to end: the most a period may cover.
    ['2028-01-01', '2028-12-31', 366],
    ['2026-12-24', '2026-12-23', 0],
  ])('counts both ends: %s to %s is %i', (from, to, days) => {
    expect(periodDays(from, to)).toBe(days);
  });

  it.each(['', '2026-2-3', '2026-02-30', '24/12/2026', '2026-12-24T00:00:00Z'])('does not count from «%s», which is not a date', (wrong) => {
    expect(periodDays(wrong, '2026-12-24')).toBeNaN();
    expect(periodDays('2026-12-01', wrong)).toBeNaN();
  });
});

describe('getDashboard', () => {
  it('asks for the last 30 days of the whole network when nothing is chosen', async () => {
    const { api, calls } = clientOf({ dataset: 'REAL' });

    expect((await getDashboard(api)).data).toEqual({ dataset: 'REAL' });
    expect(calls()).toEqual(['GET /dashboard']);
  });

  it('sends only what is set', async () => {
    const { api, calls } = clientOf({});

    await getDashboard(api, { from: '2026-12-01', to: '2026-12-24', pointId: POINT, dataset: 'DEMO' });
    await getDashboard(api, { from: '2026-12-01', pointId: '', dataset: undefined });

    expect(calls()).toEqual([`GET /dashboard?from=2026-12-01&to=2026-12-24&pointId=${POINT}&dataset=DEMO`, 'GET /dashboard?from=2026-12-01']);
  });

  it.each([
    { from: '2026-12-25', to: '2026-12-24' },
    { from: '2025-12-23', to: '2026-12-24' },
    { from: '24/12/2026' },
    { to: '2026-02-30' },
  ])('refuses %o before anything leaves the device', (wrong) => {
    const { api, calls } = clientOf({});

    expect(() => getDashboard(api, wrong)).toThrow(RangeError);
    expect(calls()).toEqual([]);
  });

  it('accepts a period of exactly 366 days', async () => {
    const { api, calls } = clientOf({});

    await getDashboard(api, { from: '2028-01-01', to: '2028-12-31' });

    expect(calls()).toHaveLength(1);
  });
});

describe('the other reads', () => {
  it('asks for the expiry risk of a dataset', async () => {
    const { api, calls } = clientOf({ totalAtRisk: 3 });

    expect((await getExpiryRisk(api)).data).toEqual({ totalAtRisk: 3 });
    await getExpiryRisk(api, 'DEMO');

    expect(calls()).toEqual(['GET /expiry-risk', 'GET /expiry-risk?dataset=DEMO']);
  });

  it('asks for every forecast, or the ones of a blood type and a component', async () => {
    const { api, calls } = clientOf({ items: [] });

    await listForecasts(api);
    await listForecasts(api, { bloodType: 'O_POS', component: 'RBC', dataset: 'DEMO' });

    expect(calls()).toEqual(['GET /forecasts', 'GET /forecasts?bloodType=O_POS&component=RBC&dataset=DEMO']);
  });

  it('asks for the first page of 20 versions', async () => {
    const { api, calls } = clientOf({ items: [] });

    await listModels(api);
    await listModels(api, { dataset: 'DEMO', page: 2, size: 5 });

    expect(calls()).toEqual(['GET /models?page=0&size=20', 'GET /models?dataset=DEMO&page=2&size=5']);
  });

  it.each([{ page: -1 }, { page: 1.5 }, { page: 10_001 }, { size: 0 }, { size: 51 }])('refuses the page %o', (wrong) => {
    const { api, calls } = clientOf({});

    expect(() => listModels(api, wrong)).toThrow(RangeError);
    expect(calls()).toEqual([]);
  });

  it('reads one run, and refuses an empty id', async () => {
    const { api, calls } = clientOf({ id: RUN });

    expect((await getTrainingRun(api, RUN)).data).toEqual({ id: RUN });
    expect(() => getTrainingRun(api, '')).toThrow(RangeError);
    await getTrainingRun(api, 'a/b');

    expect(calls()).toEqual([`GET /models/runs/${RUN}`, 'GET /models/runs/a%2Fb']);
  });

  it('passes the signal that cancels a read', async () => {
    const { api } = clientOf({});
    const gone = AbortSignal.abort();

    for (const read of [getDashboard(api, {}, gone), getExpiryRisk(api, undefined, gone), listForecasts(api, {}, gone), listModels(api, {}, gone), getTrainingRun(api, RUN, gone)]) {
      await expect(read).rejects.toBeDefined();
    }
    // Without it the same reads answer.
    await expect(getDashboard(api)).resolves.toBeDefined();
  });
});

describe('trainModels', () => {
  it('asks once with the dataset and the key of the intent', async () => {
    const { api, sent } = clientOf(new Response(JSON.stringify({ id: RUN, status: 'QUEUED' }), { status: 202, headers: { 'Content-Type': 'application/json' } }));

    expect((await trainModels(api, 'DEMO', KEY)).data).toEqual({ id: RUN, status: 'QUEUED' });

    expect(sent).toEqual([{ call: 'POST /models/train', body: { dataset: 'DEMO' }, key: KEY }]);
  });

  it.each(['', 'short', 'with spaces in it', 'x'.repeat(65)])('refuses the key «%s» before anything leaves the device', (key) => {
    const { api, calls } = clientOf({});

    expect(() => trainModels(api, 'REAL', key)).toThrow(RangeError);
    expect(calls()).toEqual([]);
  });
});

describe('downloadReport', () => {
  it('downloads the file of a period with the name of the server', async () => {
    const { api, calls } = clientOf(new Response('section,indicator', { headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="yawar-indicadores-2026-12-01-2026-12-24.csv"' } }));

    const file = await downloadReport(api, { format: 'csv', from: '2026-12-01', to: '2026-12-24' });

    expect(calls()).toEqual(['GET /reports?format=csv&from=2026-12-01&to=2026-12-24']);
    expect(file.fileName).toBe('yawar-indicadores-2026-12-01-2026-12-24.csv');
    expect(await file.blob.text()).toBe('section,indicator');
  });

  it('names the file itself when the header of the server cannot be read, and says the dataset', async () => {
    const { api, calls } = clientOf(new Response('%PDF', { headers: { 'Content-Type': 'application/pdf' } }));

    expect((await downloadReport(api, { format: 'pdf', from: '2026-12-01', to: '2026-12-24', dataset: 'DEMO' })).fileName).toBe('yawar-indicadores-2026-12-01-2026-12-24.pdf');
    expect(calls()).toEqual(['GET /reports?format=pdf&from=2026-12-01&to=2026-12-24&dataset=DEMO']);
  });

  it.each([
    { format: 'xlsx', from: '2026-12-01', to: '2026-12-24' },
    { format: 'csv', from: '2026-12-25', to: '2026-12-24' },
    { format: 'csv', from: '2025-12-23', to: '2026-12-24' },
    { format: 'pdf', from: '', to: '2026-12-24' },
    { format: 'pdf', from: '2026-12-01', to: '' },
  ])('refuses %o before anything leaves the device', (wrong) => {
    const { api, calls } = clientOf({});

    expect(() => downloadReport(api, wrong as Parameters<typeof downloadReport>[1])).toThrow(RangeError);
    expect(calls()).toEqual([]);
  });
});

describe('analyticsFailure', () => {
  const unavailable = { type: 'https://yawar.ec/problems/analytics-unavailable', title: 'Indicadores no disponibles', status: 503, detail: 'No pudimos consultar los indicadores. Intenta de nuevo en unos segundos.' };
  const tooLong = { type: 'https://yawar.ec/problems/invalid-request', title: 'Datos no válidos', status: 400, detail: 'El período no puede pasar de 366 días.', fields: ['from', 'to'], code: 'date-range-too-long' };
  const noRun = { type: 'https://yawar.ec/problems/training-run-not-found', title: 'Entrenamiento no encontrado', status: 404, detail: 'No encontramos ese entrenamiento.' };

  it.each([
    [401, undefined, 'session-expired'],
    [403, undefined, 'forbidden'],
    [404, undefined, 'not-found'],
    [404, noRun, 'not-found'],
    [400, tooLong, 'invalid-request'],
    [429, undefined, 'rate-limited'],
    [503, unavailable, 'unavailable'],
    [503, undefined, 'unavailable'],
    [504, undefined, 'unavailable'],
    [500, { type: 'https://yawar.ec/problems/internal-error', title: 'Error interno', status: 500, detail: 'x' }, 'unavailable'],
    // Answers the contract does not give to a read: nothing is guessed about them.
    [409, undefined, 'unknown'],
    [412, undefined, 'unknown'],
    [418, { type: 'https://yawar.ec/problems/training-already-running', title: 'Ya hay un entrenamiento', status: 418, detail: 'x' }, 'unknown'],
  ] as const)('reads a %i as it is', async (status, body, kind) => {
    const { api } = clientOf(problem(status, body));

    expect((await failureOf(getDashboard(api))).kind).toBe(kind);
  });

  it('keeps the wait of a 429 and of a 503, the fields and the reason of a refused period', async () => {
    const { api } = clientOf(problem(429, undefined, { 'Retry-After': '12' }), problem(503, unavailable, { 'Retry-After': '5' }), problem(400, tooLong));

    expect(await failureOf(getDashboard(api))).toMatchObject({ kind: 'rate-limited', retryAfterSeconds: 12 });
    expect(await failureOf(getDashboard(api))).toMatchObject({ kind: 'unavailable', code: 'analytics-unavailable', retryAfterSeconds: 5 });
    expect(await failureOf(getDashboard(api))).toMatchObject({ kind: 'invalid-request', fields: ['from', 'to'], range: 'date-range-too-long' });
  });

  it('says that the service could not be reached', async () => {
    const api = createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch: async () => Promise.reject(new TypeError('Failed to fetch')) });

    expect((await failureOf(getDashboard(api))).kind).toBe('unreachable');
    // A training whose answer was lost may have started.
    expect((await failureOf(trainModels(api, 'REAL', KEY), true)).kind).toBe('unknown-outcome');
  });

  it('reads the answers of a training', async () => {
    const key = (code: string, status: number) => problem(status, { type: `https://yawar.ec/problems/${code}`, title: 't', status, detail: 'd' });
    const { api } = clientOf(key('idempotency-key-required', 400), key('idempotency-key-invalid', 400), key('idempotency-key-reused', 422), problem(503, unavailable), problem(504));

    // The key is made by this client: a refused one is its own mistake.
    for (let index = 0; index < 3; index += 1) expect((await failureOf(trainModels(api, 'REAL', KEY), true)).kind).toBe('client-bug');
    // The service says that nothing was done.
    expect((await failureOf(trainModels(api, 'REAL', KEY), true)).kind).toBe('unavailable');
    expect((await failureOf(trainModels(api, 'REAL', KEY), true)).kind).toBe('unknown-outcome');
  });

  it('calls a mistake of this client what was thrown before sending', () => {
    expect(analyticsFailure(new RangeError('x'))).toEqual({ kind: 'client-bug', status: 0, fields: [] });
  });

  describe('in words', () => {
    const text = async (response: Response, write = false) => analyticsFailureText(await failureOf(write ? trainModels(clientOf(response).api, 'REAL', KEY) : getDashboard(clientOf(response).api), write));
    const GENERIC = { title: 'No se pudo completar la acción.', detail: 'Inténtalo de nuevo más tarde.' };

    it('says its own words where the answer has none or better ones exist', async () => {
      expect(await text(problem(401))).toEqual({ title: 'Tu sesión expiró.', detail: 'Vuelve a ingresar para continuar.' });
      expect(await text(problem(403))).toEqual({ title: 'Sin permiso', detail: 'Tu cuenta no tiene permiso para ver estos datos.' });
      expect(await text(problem(503, unavailable))).toEqual({ title: 'Los indicadores no están disponibles.', detail: 'No pudimos consultarlos. Inténtalo de nuevo en unos segundos.' });
      expect(await text(problem(429, undefined, { 'Retry-After': '12' }))).toEqual({ title: 'Demasiadas solicitudes en poco tiempo.', detail: 'Espera 12 s y vuelve a intentarlo.' });
      expect(await text(problem(429))).toEqual({ title: 'Demasiadas solicitudes en poco tiempo.', detail: 'Espera un minuto y vuelve a intentarlo.' });
      expect(await text(problem(504), true)).toEqual({ title: 'No sabemos si el entrenamiento empezó.', detail: 'El servicio tardó demasiado en responder. Puedes pedirlo de nuevo: no se iniciará dos veces.' });
    });

    it('shows the words of the service for the codes the contract names', async () => {
      expect(await text(problem(400, tooLong))).toEqual({ title: 'Datos no válidos', detail: 'El período no puede pasar de 366 días.' });
      expect(await text(problem(404, noRun))).toEqual({ title: 'Entrenamiento no encontrado', detail: 'No encontramos ese entrenamiento.' });
      // The same refusals the screens explain before asking, in the words of this client: one voice for both.
      expect(await text(problem(400, { ...tooLong, detail: 'La fecha final no puede ser anterior a la inicial.', code: 'date-range-inverted' }))).toEqual({
        title: 'Datos no válidos', detail: 'La fecha inicial no puede ser posterior a la final.',
      });
    });

    it.each([
      ['a code this client does not know', problem(409, { type: 'https://yawar.ec/problems/training-already-running', title: 'Ya hay un entrenamiento', status: 409, detail: 'Espera a que termine.' })],
      ['a known status under an unknown code', problem(400, { type: 'https://yawar.ec/problems/insufficient-data', title: 'Datos insuficientes', status: 400, detail: 'x' })],
      ['a status without words', problem(418)],
      ['a 404 of the gateway', problem(404)],
      ['a body that is not a problem', new Response('<html>', { status: 422, headers: { 'Content-Type': 'text/html' } })],
    ])('says the generic words for %s, never invented ones', async (_, response) => {
      expect(await text(response)).toEqual(GENERIC);
    });
  });

  it('says when asking again is a reasonable next step', async () => {
    const kinds = async (...responses: Response[]) => Promise.all(responses.map(async (response) => canRepeat(await failureOf(getDashboard(clientOf(response).api)))));

    expect(await kinds(problem(429), problem(503), problem(504))).toEqual([true, true, true]);
    expect(await kinds(problem(401), problem(403), problem(400), problem(404), problem(418))).toEqual([false, false, false, false, false]);
    expect(canRepeat(analyticsFailure(new ApiError(0), { write: true }))).toBe(true);
  });
});
