import {
  ANALYTICS_BLOOD_TYPES, ANALYTICS_COMPONENTS, ANALYTICS_DAYS_MAX, DATASETS, MODEL_PAGE_MAX, MODEL_PAGE_SIZE, MODEL_PAGE_SIZE_MAX, periodDays, REPORT_FORMATS,
  type Dashboard, type Dataset, type ForecastList, type ModelPage, type ModelVersion, type TrainingRun,
} from '../analytics';
import { ANALYTICS_READ_ROLES, EXPIRY_RISK_ROLES, TRAIN_ROLES } from '../analyticsAccess';
import { addDays, weeksOfPeriod } from '../analyticsSeries';
import { ecuadorDayKey } from '../guayaquilTime';
import { isIdempotencyKey } from '../idempotencyKey';
import {
  ANALYTICS_NOW, ANALYTICS_PROBLEMS as PROBLEMS, DASHBOARD, DASHBOARD_DEMO, DASHBOARD_EMPTY, EXPIRY_RISK, EXPIRY_RISK_NONE, FORECASTS_DEMO, FORECASTS_REAL, FORECASTS_UNTRAINED, MODELS_DEMO, MODELS_NONE,
  MODELS_REAL, REPORT_CSV, RUN_ID,
} from './analyticsFixtures';

/**
 * A simulated ms-analytics written by hand from contracts/ms-analytics.openapi.yaml, in memory: the indicators of a period and of
 * a point, the forecasts and the versions of each dataset (they never mix), a training that goes from QUEUED to its outcome, and
 * the report file. The unit tests of the screens use it as a `fetch` and the end-to-end tests behind page.route. Test code only
 * (subpath "./testing/analyticsBackend"). It holds no donor and no user.
 */
export interface AnalyticsCall {
  method: string;
  path: string;
  query: URLSearchParams;
  body?: unknown;
  idempotencyKey?: string | null;
}

export interface AnalyticsAnswer {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
  /** The schema of the contract the body must follow. */
  schema?: string;
  /** The body is a file: text sent as it is. */
  file?: boolean;
}

export interface AnalyticsData {
  /** A service that has heard nothing yet: no dates, no version, no number. */
  empty?: boolean;
  /** How many reads of a run see it QUEUED, and then as many RUNNING, before it ends (0: over at the first read). */
  runReads?: number;
  /** How the next training ends. */
  outcome?: 'PROMOTED' | 'KEPT_CURRENT' | 'NO_DATA' | 'FAILED';
}

const BASE = '/api/v1/analytics';
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const TODAY = ecuadorDayKey(ANALYTICS_NOW);
const NOW = ANALYTICS_NOW;

type Problem = (typeof PROBLEMS)[keyof typeof PROBLEMS];
const refused = (body: Problem, instance: string, headers?: Record<string, string>): AnalyticsAnswer => ({ status: body.status ?? 500, body: { ...body, instance }, schema: 'Problem', ...(headers && { headers }) });
const invalid = (instance: string, fields: string[]) => refused({ ...PROBLEMS.invalidRequest, fields: [...fields].sort() }, instance);
const isDate = (date: string) => !Number.isNaN(periodDays(date, date));
const half = (value: number) => Math.floor(value / 2);

/** The period a call asks for, or why it is refused. Without dates: the last 30 days up to today. */
function periodOf(query: URLSearchParams, path: string, wrong: string[], required = false): { from: string; to: string } | AnalyticsAnswer {
  const [from, to] = [query.get('from'), query.get('to')];
  if (from === null ? required : !isDate(from)) wrong.push('from');
  if (to === null ? required : !isDate(to)) wrong.push('to');
  if (wrong.length > 0) return invalid(path, wrong);
  const last = to ?? TODAY;
  const first = from ?? addDays(last, -29);
  const days = periodDays(first, last);
  if (days === 0) return refused(PROBLEMS.rangeInverted, path);
  return days > ANALYTICS_DAYS_MAX ? refused(PROBLEMS.tooLong, path) : { from: first, to: last };
}

export function createAnalyticsService({ empty = false, runReads = 1, outcome = 'PROMOTED' }: AnalyticsData = {}) {
  const dashboards: Record<Dataset, Dashboard> = { REAL: empty ? DASHBOARD_EMPTY : DASHBOARD, DEMO: empty ? { ...DASHBOARD_EMPTY, dataset: 'DEMO' } : DASHBOARD_DEMO };
  const forecasts: Record<Dataset, ForecastList> = { REAL: empty ? FORECASTS_UNTRAINED : FORECASTS_REAL, DEMO: empty ? { ...FORECASTS_UNTRAINED, dataset: 'DEMO' } : FORECASTS_DEMO };
  const models: Record<Dataset, ModelPage> = { REAL: empty ? MODELS_NONE : MODELS_REAL, DEMO: empty ? { ...MODELS_NONE, dataset: 'DEMO' } : MODELS_DEMO };
  const runs: Array<{ run: TrainingRun; reads: number }> = [];
  const keys = new Map<string, { content: string; id: string }>();
  let retryAfter = 0;

  const datasetOf = (query: URLSearchParams, wrong: string[]): Dataset => {
    const dataset = query.get('dataset') ?? 'REAL';
    if (!(DATASETS as readonly string[]).includes(dataset)) wrong.push('dataset');
    return dataset as Dataset;
  };

  const dashboard = ({ query, path }: AnalyticsCall): AnalyticsAnswer => {
    const wrong: string[] = [];
    const dataset = datasetOf(query, wrong);
    const pointId = query.get('pointId');
    if (pointId !== null && !UUID.test(pointId)) wrong.push('pointId');
    const period = periodOf(query, path, wrong);
    if ('status' in period) return period;

    const whole = dashboards[dataset];
    const weeks = weeksOfPeriod(period);
    // A point has about half of the network; the demand, the excursions and the campaigns are always the network's.
    const share = pointId === null ? (value: number) => value : half;
    const counts = weeks.map((weekStart) => ({ weekStart, count: share(whole.donations.byWeek.find((week) => week.weekStart === weekStart)?.count ?? 0) }));
    const units = weeks.map((weekStart) => ({ weekStart, units: whole.demand.byWeek.find((week) => week.weekStart === weekStart)?.units ?? 0 }));
    const [expired, ended] = [share(whole.expiry.expired), share(whole.expiry.ended)];
    const body: Dashboard = {
      ...whole,
      period,
      pointId,
      stock: { items: whole.stock.items.map((level) => ({ ...level, available: share(level.available), reserved: share(level.reserved) })), unknownUnits: share(whole.stock.unknownUnits) },
      donations: { total: counts.reduce((sum, { count }) => sum + count, 0), byWeek: counts },
      expiry: { expired, ended, rate: ended === 0 ? null : expired / ended },
      demand: { ...whole.demand, units: units.reduce((sum, week) => sum + week.units, 0), byWeek: units },
      alerts: { ...whole.alerts, stockCritical: share(whole.alerts.stockCritical) },
    };
    return { status: 200, body, schema: 'Dashboard' };
  };

  const expiryRisk = ({ query, path }: AnalyticsCall): AnalyticsAnswer => {
    const wrong: string[] = [];
    const dataset = datasetOf(query, wrong);
    if (wrong.length > 0) return invalid(path, wrong);
    const { updatedAt, dataSince } = dashboards[dataset];
    return { status: 200, body: { ...(empty ? EXPIRY_RISK_NONE : EXPIRY_RISK), dataset, updatedAt, dataSince }, schema: 'ExpiryRisk' };
  };

  const forecast = ({ query, path }: AnalyticsCall): AnalyticsAnswer => {
    const wrong: string[] = [];
    const dataset = datasetOf(query, wrong);
    const [bloodType, component] = [query.get('bloodType'), query.get('component')];
    if (bloodType !== null && !(ANALYTICS_BLOOD_TYPES as readonly string[]).includes(bloodType)) wrong.push('bloodType');
    if (component !== null && !(ANALYTICS_COMPONENTS as readonly string[]).includes(component)) wrong.push('component');
    if (wrong.length > 0) return invalid(path, wrong);
    const list = forecasts[dataset];
    return { status: 200, body: { ...list, items: list.items.filter((item) => item.bloodType === (bloodType ?? item.bloodType) && item.component === (component ?? item.component)) }, schema: 'ForecastList' };
  };

  const versions = ({ query, path }: AnalyticsCall): AnalyticsAnswer => {
    const wrong: string[] = [];
    const dataset = datasetOf(query, wrong);
    const [page, size] = [Number(query.get('page') ?? 0), Number(query.get('size') ?? MODEL_PAGE_SIZE)];
    if (!(Number.isInteger(page) && page >= 0 && page <= MODEL_PAGE_MAX)) wrong.push('page');
    if (!(Number.isInteger(size) && size >= 1 && size <= MODEL_PAGE_SIZE_MAX)) wrong.push('size');
    if (wrong.length > 0) return invalid(path, wrong);
    const all = models[dataset];
    const body: ModelPage = { ...all, items: all.items.slice(page * size, (page + 1) * size), page, size, totalItems: all.items.length, totalPages: Math.ceil(all.items.length / size) };
    return { status: 200, body, schema: 'ModelPage' };
  };

  /** The training ends: with a version, promoted or not, or without one. */
  const finish = (run: TrainingRun): TrainingRun => {
    const ended = { ...run, startedAt: run.startedAt ?? NOW, finishedAt: NOW };
    if (outcome === 'FAILED') return { ...ended, status: 'FAILED', errorCode: 'DATABASE_UNAVAILABLE' };
    if (outcome === 'NO_DATA') return { ...ended, status: 'SUCCEEDED', outcome };
    const all = models[run.dataset];
    const current = all.items.find(({ status }) => status === 'CURRENT');
    const promoted = outcome === 'PROMOTED';
    const number = Math.max(0, ...all.items.map(({ version }) => version)) + 1;
    const created: ModelVersion = {
      ...(current ?? { weeksUsed: 0, backtestWeeks: 0, mape: null, mapeSkippedWeeks: 0, intervalCoverage: null, series: [] }),
      version: number,
      status: promoted ? 'CURRENT' : 'REJECTED',
      trainedAt: NOW,
      runId: run.id,
      // What decides: lower than the current one over the same weeks, or not.
      wape: current?.wape == null ? null : Math.round((current.wape + (promoted ? -0.01 : 0.02)) * 100) / 100,
    };
    models[run.dataset] = { ...all, items: [created, ...all.items.map((item) => (promoted && item.status === 'CURRENT' ? { ...item, status: 'REPLACED' as const } : item))] };
    if (promoted) forecasts[run.dataset] = { ...forecasts[run.dataset], modelVersion: number, trainedAt: NOW };
    return { ...ended, status: 'SUCCEEDED', outcome, modelVersion: number };
  };

  const oneRun = (id: string, path: string): AnalyticsAnswer => {
    if (!UUID.test(id)) return invalid(path, ['id']);
    const entry = runs.find(({ run }) => run.id === id);
    if (!entry) return refused(PROBLEMS.runNotFound, path);
    const over = (run: TrainingRun) => run.status === 'SUCCEEDED' || run.status === 'FAILED';
    // Only one training runs at a time: a run waits as QUEUED while an older one is not over.
    if (!over(entry.run) && runs.find(({ run }) => !over(run)) === entry) {
      entry.reads += 1;
      if (entry.reads > 2 * runReads) entry.run = finish(entry.run);
      else if (entry.reads > runReads) entry.run = { ...entry.run, status: 'RUNNING', startedAt: NOW };
    }
    return { status: 200, body: entry.run, schema: 'TrainingRun' };
  };

  const train = ({ idempotencyKey, body, path }: AnalyticsCall): AnalyticsAnswer => {
    const key = idempotencyKey?.trim() ?? '';
    if (key === '') return refused(PROBLEMS.keyRequired, path);
    if (!isIdempotencyKey(key)) return refused(PROBLEMS.keyInvalid, path);
    const dataset = body !== null && typeof body === 'object' ? ((body as { dataset?: unknown }).dataset ?? 'REAL') : undefined;
    if (!(DATASETS as readonly unknown[]).includes(dataset)) return invalid(path, ['dataset']);
    const content = JSON.stringify(dataset);
    const used = keys.get(key);
    if (used && used.content !== content) return refused(PROBLEMS.keyReused, path);
    const id = used?.id ?? RUN_ID.replace(/.$/, (last) => ((Number.parseInt(last, 16) + runs.length) % 16).toString(16));
    if (!used) {
      keys.set(key, { content, id });
      runs.push({ reads: 0, run: { id, dataset: dataset as Dataset, trigger: 'MANUAL', status: 'QUEUED', requestedAt: NOW, startedAt: null, finishedAt: null, outcome: null, modelVersion: null, errorCode: null } });
    }
    return { status: 202, body: runs.find(({ run }) => run.id === id)!.run, schema: 'TrainingRun', headers: { Location: `${BASE}/models/runs/${id}` } };
  };

  const report = ({ query, path }: AnalyticsCall): AnalyticsAnswer => {
    const wrong: string[] = [];
    const dataset = datasetOf(query, wrong);
    const format = query.get('format');
    if (!(REPORT_FORMATS as readonly unknown[]).includes(format)) wrong.push('format');
    const period = periodOf(query, path, wrong, true);
    if ('status' in period) return period;
    const pdf = `%PDF-1.4\n% Yawar · indicadores del ${period.from} al ${period.to}${dataset === 'DEMO' ? '\n% DATOS FICTICIOS' : ''}\n`;
    return {
      status: 200,
      file: true,
      body: format === 'csv' ? REPORT_CSV : pdf,
      headers: {
        'Content-Type': format === 'csv' ? 'text/csv' : 'application/pdf',
        'Content-Disposition': `attachment; filename="yawar-indicadores-${period.from}-${period.to}.${format}"`,
        'Cache-Control': 'no-store',
      },
    };
  };

  const handle = (call: AnalyticsCall, roles: readonly string[]): AnalyticsAnswer => {
    const { method, path } = call;
    const route = `${method} ${path.slice(BASE.length)}`;
    const runId = /^GET \/models\/runs\/([^/]+)$/.exec(route)?.[1];
    const [allowed, answer]: [readonly string[], () => AnalyticsAnswer] | [] =
      route === 'GET /dashboard' ? [ANALYTICS_READ_ROLES, () => dashboard(call)]
      : route === 'GET /expiry-risk' ? [EXPIRY_RISK_ROLES, () => expiryRisk(call)]
      : route === 'GET /forecasts' ? [ANALYTICS_READ_ROLES, () => forecast(call)]
      : route === 'GET /models' ? [ANALYTICS_READ_ROLES, () => versions(call)]
      : route === 'GET /reports' ? [ANALYTICS_READ_ROLES, () => report(call)]
      : route === 'POST /models/train' ? [TRAIN_ROLES, () => train(call)]
      : runId !== undefined ? [TRAIN_ROLES, () => oneRun(decodeURIComponent(runId), path)]
      : [];
    // The roles are checked at the API Gateway, before the service; so is a path or a method that does not exist.
    if (!allowed || !answer || !roles.some((role) => (allowed as readonly string[]).includes(role))) return { status: 403 };
    if (retryAfter > 0) return refused(PROBLEMS.unavailable, path, { 'Retry-After': String(retryAfter) });
    return answer();
  };

  return {
    handle,
    /** The analytical database does not answer: 503 with this Retry-After, until `down(0)`. */
    down: (seconds: number) => {
      retryAfter = seconds;
    },
  };
}

export interface ServeAnalytics extends AnalyticsData {
  roles: readonly string[];
  /** Answers a call instead of the simulated API when it returns a response. */
  intercept?: (call: AnalyticsCall) => Response | undefined | Promise<Response | undefined>;
  /** Answers the calls of the other services; without it they are 404. */
  next?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}

/** The simulated service as a `fetch`. */
export function createAnalyticsBackend({ roles, intercept, next = async () => new Response(null, { status: 404 }), ...data }: ServeAnalytics) {
  const service = createAnalyticsService(data);
  const calls: AnalyticsCall[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    if (!url.pathname.startsWith(BASE)) return next(input, init);
    const call: AnalyticsCall = {
      method: init?.method ?? 'GET',
      path: url.pathname,
      query: url.searchParams,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      idempotencyKey: new Headers(init?.headers).get('Idempotency-Key'),
    };
    calls.push(call);
    const custom = await intercept?.(call);
    if (custom) return custom;
    const { status, body, headers, file } = service.handle(call, roles);
    if (file) return new Response(String(body), { status, headers });
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { ...(body !== undefined && { 'Content-Type': status < 400 ? 'application/json' : 'application/problem+json' }), ...headers },
    });
  };
  /** The calls, in order, as «METHOD /path?query» under /api/v1/analytics. */
  const log = () => calls.map(({ method, path, query }) => `${method} ${path.slice(BASE.length)}${query.size > 0 ? `?${query.toString()}` : ''}`);
  return { ...service, fetch, calls, log, writes: () => calls.filter(({ method }) => method !== 'GET') };
}
