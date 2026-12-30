import { describe, expect, it } from 'vitest';
import type { Dashboard, ExpiryRisk, ForecastList, ModelPage, TrainingRun } from '../analytics';
import { createAnalyticsBackend, createAnalyticsService, type AnalyticsCall, type AnalyticsData } from './analyticsBackend';
import { ANALYTICS_POINT, DASHBOARD, DASHBOARD_DEMO, EXPIRY_RISK, FORECASTS_DEMO, FORECASTS_REAL, MODELS_DEMO, MODELS_REAL, REPORT_CSV } from './analyticsFixtures';
import { readContract } from './contractDocument';
import { validateAgainstSchema } from './openapiSchema';
import { problemTextErrors } from './problemTexts';

// The simulated ms-analytics answers what the contract says: every body is checked against it, and every error against the
// words of the service.
const spec = readContract('ms-analytics');
const ROLES = ['donor', 'recruitment', 'logistics', 'hospital', 'administrator', 'auditor'];
const KEY = 'key-00001';

function open(role = 'administrator', data?: AnalyticsData) {
  const service = createAnalyticsService(data);
  const call = (method: string, path: string, more: Partial<AnalyticsCall> = {}, as = role) => {
    const url = new URL(`http://gateway/api/v1/analytics${path}`);
    const answer = service.handle({ method, path: url.pathname, query: url.searchParams, ...more }, [as]);
    if (answer.body !== undefined && !answer.file) {
      expect(answer.schema, `${method} ${path}`).toBeDefined();
      expect(validateAgainstSchema(spec, answer.schema!, answer.body), `${method} ${path}`).toEqual([]);
      if (answer.schema === 'Problem') expect(problemTextErrors('ms-analytics', answer.body), `${method} ${path}`).toEqual([]);
    }
    return answer;
  };
  const read = <Body>(path: string) => call('GET', path).body as Body;
  const train = (key: string | null = KEY, body: unknown = { dataset: 'DEMO' }) => call('POST', '/models/train', { idempotencyKey: key, body });
  return { service, call, read, train };
}
const codeOf = ({ body }: { body?: unknown }) => (body as { type: string } | undefined)?.type.split('/').pop();
const problemOf = ({ body }: { body?: unknown }) => body as { fields?: string[]; code?: string; detail: string };

describe('the simulated ms-analytics', () => {
  it('gives each operation to its roles: recruitment has no expiry risk and only the administrator trains', () => {
    const allowed = (method: string, path: string) => ROLES.filter((role) => open(role).call(method, path, { idempotencyKey: KEY, body: {} }).status !== 403);
    const READ = ['recruitment', 'logistics', 'administrator', 'auditor'];

    for (const path of ['/dashboard', '/forecasts', '/models', '/reports?format=csv&from=2026-12-13&to=2027-01-11']) expect(allowed('GET', path), path).toEqual(READ);
    expect(allowed('GET', '/expiry-risk')).toEqual(['logistics', 'administrator', 'auditor']);
    expect(allowed('POST', '/models/train')).toEqual(['administrator']);
    expect(allowed('GET', '/models/runs/4c5d6e7f-8a9b-4c0d-9e1f-2a3b4c5d6e7f')).toEqual(['administrator']);
    // A 403 has no body; so has any other path or method.
    expect(open('recruitment').call('GET', '/expiry-risk')).toEqual({ status: 403 });
    expect(open().call('DELETE', '/dashboard')).toEqual({ status: 403 });
    expect(open().call('GET', '/nothing')).toEqual({ status: 403 });
  });

  describe('the dashboard', () => {
    it('answers the last 30 days of the whole network when nothing is asked', () => {
      expect(open().read<Dashboard>('/dashboard')).toEqual(DASHBOARD);
      expect(open().read<Dashboard>('/dashboard?dataset=DEMO')).toEqual(DASHBOARD_DEMO);
    });

    it('counts the weeks of the period that was asked: every week that touches it, zero where nothing happened', () => {
      const { period, donations, demand } = open().read<Dashboard>('/dashboard?from=2026-12-28&to=2027-01-06');

      expect(period).toEqual({ from: '2026-12-28', to: '2027-01-06' });
      expect(donations).toEqual({ total: 16, byWeek: [{ weekStart: '2026-12-28', count: 7 }, { weekStart: '2027-01-04', count: 9 }] });
      expect(demand.byWeek).toEqual([{ weekStart: '2026-12-28', units: 9 }, { weekStart: '2027-01-04', units: 13 }]);
      expect(demand.units).toBe(22);
      // Before the service began to listen there is a week of the calendar, with nothing in it.
      expect(open().read<Dashboard>('/dashboard?from=2026-11-02&to=2026-11-10').donations).toEqual({ total: 0, byWeek: [{ weekStart: '2026-11-02', count: 0 }, { weekStart: '2026-11-09', count: 0 }] });
    });

    it('with a point gives the stock, the donations, the expiry and the stock alerts of that point; the demand stays the network\'s', () => {
      const point = open().read<Dashboard>(`/dashboard?pointId=${ANALYTICS_POINT}`);

      expect(point.pointId).toBe(ANALYTICS_POINT);
      expect(point.donations.total).toBeLessThan(DASHBOARD.donations.total);
      expect(point.donations.byWeek.reduce((sum, { count }) => sum + count, 0)).toBe(point.donations.total);
      expect(point.stock.items.reduce((sum, { available }) => sum + available, 0)).toBeLessThan(DASHBOARD.stock.items.reduce((sum, { available }) => sum + available, 0));
      expect(point.alerts.stockCritical).toBeLessThan(DASHBOARD.alerts.stockCritical);
      expect(point.demand).toEqual(DASHBOARD.demand);
      expect(point.campaigns).toEqual(DASHBOARD.campaigns);
      expect(point.alerts.excursions).toBe(DASHBOARD.alerts.excursions);
    });

    it.each([
      ['?from=2027-01-11&to=2027-01-10', 'date-range-inverted', ['from', 'to']],
      ['?from=2026-01-10&to=2027-01-11', 'date-range-too-long', ['from', 'to']],
      ['?from=11/01/2027', undefined, ['from']],
      ['?to=2027-02-30', undefined, ['to']],
      ['?pointId=7', undefined, ['pointId']],
      ['?dataset=TEST', undefined, ['dataset']],
      ['?dataset=TEST&from=x', undefined, ['dataset', 'from']],
    ])('refuses %s with a 400 that names what is wrong', (query, code, fields) => {
      const answer = open().call('GET', `/dashboard${query}`);

      expect(answer.status).toBe(400);
      expect(codeOf(answer)).toBe('invalid-request');
      expect(problemOf(answer).code).toBe(code);
      expect(problemOf(answer).fields).toEqual(fields);
    });

    it('accepts 366 days', () => {
      expect(open().call('GET', '/dashboard?from=2026-01-11&to=2027-01-11').status).toBe(200);
    });
  });

  it('answers the expiry risk of the dataset', () => {
    expect(open('logistics').read<ExpiryRisk>('/expiry-risk')).toEqual(EXPIRY_RISK);
    expect(open('logistics').read<ExpiryRisk>('/expiry-risk?dataset=DEMO').dataset).toBe('DEMO');
    expect(open('logistics').call('GET', '/expiry-risk?dataset=x').status).toBe(400);
  });

  it('answers the forecasts of a dataset, all or those of a blood type and a component', () => {
    const { read, call } = open('recruitment');

    expect(read<ForecastList>('/forecasts')).toEqual(FORECASTS_REAL);
    expect(read<ForecastList>('/forecasts?dataset=DEMO')).toEqual(FORECASTS_DEMO);
    expect(read<ForecastList>('/forecasts?dataset=DEMO&bloodType=O_POS&component=RBC').items).toEqual([FORECASTS_DEMO.items[0]]);
    expect(read<ForecastList>('/forecasts?bloodType=B_NEG').items).toEqual([]);
    expect(problemOf(call('GET', '/forecasts?bloodType=X&component=Y')).fields).toEqual(['bloodType', 'component']);
  });

  it('answers the versions of a dataset in pages', () => {
    const { read, call } = open('auditor');

    expect(read<ModelPage>('/models')).toEqual(MODELS_REAL);
    expect(read<ModelPage>('/models?dataset=DEMO')).toEqual(MODELS_DEMO);
    expect(read<ModelPage>('/models?dataset=DEMO&page=1&size=2')).toMatchObject({ items: [MODELS_DEMO.items[2]], page: 1, size: 2, totalItems: 3, totalPages: 2 });
    expect(problemOf(call('GET', '/models?page=-1&size=51')).fields).toEqual(['page', 'size']);
  });

  describe('a training', () => {
    const run = ({ body }: { body?: unknown }) => body as TrainingRun;

    it('is accepted at once as QUEUED, with the path of the run', () => {
      const answer = open().train();

      expect(answer.status).toBe(202);
      expect(run(answer)).toMatchObject({ dataset: 'DEMO', trigger: 'MANUAL', status: 'QUEUED', startedAt: null, finishedAt: null, outcome: null, modelVersion: null, errorCode: null });
      expect(answer.headers).toEqual({ Location: `/api/v1/analytics/models/runs/${run(answer).id}` });
    });

    it('goes through RUNNING and ends, read after read; then it stays as it ended', () => {
      const { train, read } = open();
      const { id } = run(train());

      expect([1, 2, 3, 4].map(() => read<TrainingRun>(`/models/runs/${id}`).status)).toEqual(['QUEUED', 'RUNNING', 'SUCCEEDED', 'SUCCEEDED']);
      expect(read<TrainingRun>(`/models/runs/${id}`)).toMatchObject({ outcome: 'PROMOTED', modelVersion: 5, errorCode: null });
    });

    it('PROMOTED: the new version is the current one of that dataset, and the one before was replaced', () => {
      const { train, read } = open('administrator', { runReads: 0 });
      const { id } = run(train());

      expect(read<TrainingRun>(`/models/runs/${id}`).outcome).toBe('PROMOTED');
      expect(read<ModelPage>('/models?dataset=DEMO').items.map(({ version, status }) => `${version} ${status}`)).toEqual(['5 CURRENT', '4 REJECTED', '3 REPLACED', '2 REPLACED']);
      expect(read<ModelPage>('/models?dataset=DEMO').items[0].runId).toBe(id);
      expect(read<ForecastList>('/forecasts?dataset=DEMO').modelVersion).toBe(5);
      // The other dataset never moves.
      expect(read<ModelPage>('/models')).toEqual(MODELS_REAL);
      expect(read<ForecastList>('/forecasts')).toEqual(FORECASTS_REAL);
    });

    it('KEPT_CURRENT: the new version is stored as rejected and the current one stays', () => {
      const { train, read } = open('administrator', { runReads: 0, outcome: 'KEPT_CURRENT' });
      const { id } = run(train());

      expect(read<TrainingRun>(`/models/runs/${id}`)).toMatchObject({ status: 'SUCCEEDED', outcome: 'KEPT_CURRENT', modelVersion: 5 });
      expect(read<ModelPage>('/models?dataset=DEMO').items.map(({ version, status }) => `${version} ${status}`)).toEqual(['5 REJECTED', '4 REJECTED', '3 CURRENT', '2 REPLACED']);
      expect(read<ForecastList>('/forecasts?dataset=DEMO').modelVersion).toBe(3);
    });

    it('NO_DATA and FAILED create no version', () => {
      for (const [outcome, expected] of [['NO_DATA', { status: 'SUCCEEDED', outcome: 'NO_DATA', modelVersion: null, errorCode: null }], ['FAILED', { status: 'FAILED', outcome: null, modelVersion: null, errorCode: 'DATABASE_UNAVAILABLE' }]] as const) {
        const { train, read } = open('administrator', { runReads: 0, outcome });
        const { id } = run(train());

        expect(read<TrainingRun>(`/models/runs/${id}`), outcome).toMatchObject(expected);
        expect(read<ModelPage>('/models?dataset=DEMO'), outcome).toEqual(MODELS_DEMO);
      }
    });

    it('returns the same run for the same key and body, and starts nothing', () => {
      const { train, read } = open('administrator', { runReads: 0 });
      const first = run(train());
      read<TrainingRun>(`/models/runs/${first.id}`);

      const again = train();

      expect(again.status).toBe(202);
      expect(run(again).id).toBe(first.id);
      expect(read<ModelPage>('/models?dataset=DEMO').totalItems).toBe(4);
    });

    it('queues a second training asked with another key: only one runs at a time', () => {
      const { train } = open();
      const first = run(train());
      const second = train('key-00002');

      expect(second.status).toBe(202);
      expect(run(second)).toMatchObject({ status: 'QUEUED' });
      expect(run(second).id).not.toBe(first.id);
    });

    it.each([
      [null, { dataset: 'DEMO' }, 400, 'idempotency-key-required', undefined],
      ['   ', { dataset: 'DEMO' }, 400, 'idempotency-key-required', undefined],
      ['short', { dataset: 'DEMO' }, 400, 'idempotency-key-invalid', undefined],
      [KEY, { dataset: 'TEST' }, 400, 'invalid-request', ['dataset']],
      [KEY, 'x', 400, 'invalid-request', ['dataset']],
    ])('refuses the key %j with the body %j', (key, body, status, code, fields) => {
      const answer = open().train(key, body);

      expect([answer.status, codeOf(answer)]).toEqual([status, code]);
      if (fields) expect(problemOf(answer).fields).toEqual(fields);
    });

    it('trains the real data when no dataset is given', () => {
      expect(run(open().train(KEY, {})).dataset).toBe('REAL');
    });

    it('answers 422 to a key that was used with another body', () => {
      const { train } = open();
      train();

      const answer = train(KEY, { dataset: 'REAL' });

      expect([answer.status, codeOf(answer)]).toEqual([422, 'idempotency-key-reused']);
    });

    it('does not know a run nobody asked for, nor an id that is not one', () => {
      const { call } = open();
      const missing = call('GET', '/models/runs/00000000-0000-4000-8000-000000000000');

      expect([missing.status, codeOf(missing)]).toEqual([404, 'training-run-not-found']);
      expect(problemOf(call('GET', '/models/runs/7')).fields).toEqual(['id']);
    });
  });

  describe('a report', () => {
    it('is a file named after its period, never cached', () => {
      const answer = open('auditor').call('GET', '/reports?format=csv&from=2026-12-13&to=2027-01-11');

      expect(answer).toEqual({
        status: 200, file: true, body: REPORT_CSV,
        headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="yawar-indicadores-2026-12-13-2027-01-11.csv"', 'Cache-Control': 'no-store' },
      });
    });

    it('is a PDF that says «DATOS FICTICIOS» for the fictitious dataset', () => {
      const real = open().call('GET', '/reports?format=pdf&from=2026-12-13&to=2027-01-11');
      const demo = open().call('GET', '/reports?format=pdf&from=2026-12-13&to=2027-01-11&dataset=DEMO');

      expect(real.headers).toMatchObject({ 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="yawar-indicadores-2026-12-13-2027-01-11.pdf"' });
      expect(String(real.body).startsWith('%PDF-')).toBe(true);
      expect(String(real.body)).not.toContain('DATOS FICTICIOS');
      expect(String(demo.body)).toContain('DATOS FICTICIOS');
    });

    it.each([
      ['?from=2026-12-13&to=2027-01-11', undefined, ['format']],
      ['?format=xlsx&from=2026-12-13&to=2027-01-11', undefined, ['format']],
      ['?format=csv', undefined, ['from', 'to']],
      ['?format=csv&from=2026-12-13', undefined, ['to']],
      ['?format=csv&from=2027-01-11&to=2027-01-10', 'date-range-inverted', ['from', 'to']],
      ['?format=pdf&from=2026-01-10&to=2027-01-11', 'date-range-too-long', ['from', 'to']],
    ])('refuses %s', (query, code, fields) => {
      const answer = open().call('GET', `/reports${query}`);

      expect(answer.status).toBe(400);
      expect(problemOf(answer)).toMatchObject({ fields, ...(code && { code }) });
    });
  });

  it('answers 503 with its Retry-After while the analytical database is down, and never figures', () => {
    const { service, call, train } = open();
    service.down(5);

    for (const answer of [call('GET', '/dashboard'), call('GET', '/expiry-risk'), call('GET', '/forecasts'), call('GET', '/models'), call('GET', '/reports?format=csv&from=2026-12-13&to=2027-01-11'), train()]) {
      expect([answer.status, codeOf(answer), answer.headers]).toEqual([503, 'analytics-unavailable', { 'Retry-After': '5' }]);
    }
    service.down(0);
    expect(call('GET', '/dashboard').status).toBe(200);
  });

  it('serves the dashboard a test gives it: an empty service', () => {
    expect(open('auditor', { empty: true }).read<Dashboard>('/dashboard')).toMatchObject({ updatedAt: null, dataSince: null, stock: { items: [] }, expiry: { rate: null } });
    expect(open('auditor', { empty: true }).read<ForecastList>('/forecasts')).toMatchObject({ modelVersion: null });
    expect(open('auditor', { empty: true }).read<ModelPage>('/models')).toMatchObject({ period: null, items: [] });
    expect(open('auditor', { empty: true }).read<ExpiryRisk>('/expiry-risk')).toMatchObject({ totalAtRisk: 0, items: [] });
  });
});

describe('the simulated ms-analytics as a fetch', () => {
  it('answers the calls of the service, remembers them and leaves the others to the next one', async () => {
    const backend = createAnalyticsBackend({ roles: ['auditor'], next: async () => new Response('other', { status: 200 }) });

    const dashboard = await backend.fetch('http://gateway/api/v1/analytics/dashboard?dataset=DEMO');
    const other = await backend.fetch('http://gateway/api/v1/points');

    expect(dashboard.headers.get('Content-Type')).toBe('application/json');
    expect(await dashboard.json()).toEqual(DASHBOARD_DEMO);
    expect(await other.text()).toBe('other');
    expect(backend.log()).toEqual(['GET /dashboard?dataset=DEMO']);
  });

  it('sends a file as it is, a problem as a problem and what a test intercepts first', async () => {
    const backend = createAnalyticsBackend({ roles: ['administrator'], intercept: ({ path }) => (path.endsWith('/models') ? new Response(null, { status: 418 }) : undefined) });

    const file = await backend.fetch('http://gateway/api/v1/analytics/reports?format=csv&from=2026-12-13&to=2027-01-11');
    const refused = await backend.fetch('http://gateway/api/v1/analytics/dashboard?dataset=x');
    const trained = await backend.fetch('http://gateway/api/v1/analytics/models/train', { method: 'POST', body: JSON.stringify({ dataset: 'DEMO' }), headers: { 'Idempotency-Key': KEY } });

    expect(await file.text()).toBe(REPORT_CSV);
    expect(file.headers.get('Content-Disposition')).toContain('yawar-indicadores-2026-12-13-2027-01-11.csv');
    expect(refused.headers.get('Content-Type')).toBe('application/problem+json');
    expect((await backend.fetch('http://gateway/api/v1/analytics/models')).status).toBe(418);
    expect(trained.status).toBe(202);
    expect(backend.calls[2]).toMatchObject({ method: 'POST', body: { dataset: 'DEMO' }, idempotencyKey: KEY });
    expect(backend.writes()).toHaveLength(1);
  });
});
