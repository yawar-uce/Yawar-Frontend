import { describe, expect, it } from 'vitest';
import {
  ANALYTICS_BLOOD_TYPES, ANALYTICS_COMPONENTS, ANALYTICS_DAYS_MAX, DATASETS, FORECAST_METHODS, FORECAST_STATUSES, HISTORY_WEEKS_MAX, MODEL_PAGE_MAX, MODEL_PAGE_SIZE, MODEL_PAGE_SIZE_MAX, MODEL_STATUSES,
  periodDays, REPORT_FORMATS, RUN_OUTCOMES, RUN_STATUSES, RUN_TRIGGERS,
  type AlertsIndicator, type BaselineErrors, type CampaignsIndicator, type Dashboard, type DemandIndicator, type DonationsIndicator, type ExpiryIndicator, type ExpiryRisk, type ExpiryRiskItem, type Forecast,
  type ForecastList, type ForecastWeek, type ModelPage, type ModelSeries, type ModelVersion, type Period, type StockIndicator, type StockLevel, type TrainingRun, type WeekCount, type WeekUnits,
} from './analytics';
import { ANALYTICS_READ_ROLES, canSeeExpiryRisk, canTrainModels, EXPIRY_RISK_ROLES, TRAIN_ROLES } from './analyticsAccess';
import { ROLES } from './roles';
import {
  ANALYTICS_NOW, ANALYTICS_PROBLEMS, DASHBOARD, DASHBOARD_DEMO, DASHBOARD_EMPTY, EXPIRY_RISK, EXPIRY_RISK_NONE, FORECASTS_DEMO, FORECASTS_REAL, FORECASTS_UNTRAINED, MODELS_DEMO, MODELS_NONE,
  MODELS_REAL, REPORT_CSV, RUN_ID, RUNS,
} from './testing/analyticsFixtures';
import { readContract } from './testing/contractDocument';
import { assertSupportedDocument, validateAgainstSchema, type OpenApiParameter } from './testing/openapiSchema';
import { problemTextErrors } from './testing/problemTexts';

// Contract test of the analytics client against contracts/ms-analytics.openapi.yaml, a byte-equal copy of the backend's
// docs/openapi/ms-analytics.yaml: the lists, the roles and the types of the client must say what it says.
const spec = readContract('ms-analytics');
const { info, components } = spec as unknown as { info: { description: string }; components: { parameters: Record<string, OpenApiParameter> } };
const schemas = spec.components!.schemas!;
const BASE = '/api/v1/analytics';
const operations = Object.entries(spec.paths!).flatMap(([path, methods]) => Object.entries(methods).map(([method, operation]) => ({ call: `${method} ${path.replace(BASE, '')}`, operation })));
const named = (id: string) => operations.find(({ operation }) => operation.operationId === id)!.operation;
const parameters = (id: string) => (named(id).parameters ?? []).map((entry) => ('$ref' in entry ? components.parameters[String(entry.$ref).split('/').pop()!] : entry) as OpenApiParameter);
/** The names of the parameters of an operation, the shared ones included. */
const parametersOf = (id: string) => parameters(id).map(({ name }) => name);
/** The roles the table of the description gives to the row that names `operation`. */
const rolesOf = (operation: string) =>
  info.description.split('\n').find((line) => line.startsWith('|') && line.includes(operation))!.split('|')[2].split(',').map((role) => role.trim());

const STAMP = { dataset: true, period: true, updatedAt: true, dataSince: true } as const;
/** Every member of the types of the client, as the compiler sees them. */
const MODELED = {
  Period: { from: true, to: true } satisfies Record<keyof Period, true>,
  Dashboard: { ...STAMP, pointId: true, stock: true, donations: true, expiry: true, demand: true, alerts: true, campaigns: true } satisfies Record<keyof Dashboard, true>,
  StockIndicator: { items: true, unknownUnits: true } satisfies Record<keyof StockIndicator, true>,
  StockLevel: { bloodType: true, component: true, available: true, reserved: true } satisfies Record<keyof StockLevel, true>,
  DonationsIndicator: { total: true, byWeek: true } satisfies Record<keyof DonationsIndicator, true>,
  WeekCount: { weekStart: true, count: true } satisfies Record<keyof WeekCount, true>,
  ExpiryIndicator: { expired: true, ended: true, rate: true } satisfies Record<keyof ExpiryIndicator, true>,
  DemandIndicator: { requests: true, units: true, byWeek: true, delivered: true, medianHoursToDelivery: true, p90HoursToDelivery: true } satisfies Record<keyof DemandIndicator, true>,
  WeekUnits: { weekStart: true, units: true } satisfies Record<keyof WeekUnits, true>,
  AlertsIndicator: { stockCritical: true, excursions: true } satisfies Record<keyof AlertsIndicator, true>,
  CampaignsIndicator: { launched: true, closed: true, invited: true, appointments: true, donations: true, masked: true } satisfies Record<keyof CampaignsIndicator, true>,
  ExpiryRisk: { ...STAMP, totalAtRisk: true, items: true } satisfies Record<keyof ExpiryRisk, true>,
  ExpiryRiskItem: {
    bloodType: true, component: true, available: true, unitsAtRisk: true, firstExpiry: true, weeklyDemand: true, forecastStatus: true,
  } satisfies Record<keyof ExpiryRiskItem, true>,
  ForecastList: { ...STAMP, modelVersion: true, trainedAt: true, items: true } satisfies Record<keyof ForecastList, true>,
  Forecast: {
    bloodType: true, component: true, status: true, method: true, shortHistory: true, weeksUsed: true, weeks: true, mape: true, mapeSkippedWeeks: true, wape: true, intervalCoverage: true,
    history: true, baseline: true,
  } satisfies Record<keyof Forecast, true>,
  BaselineErrors: { wape: true, mape: true, mapeSkippedWeeks: true } satisfies Record<keyof BaselineErrors, true>,
  ForecastWeek: { weekStart: true, demand: true, low: true, high: true } satisfies Record<keyof ForecastWeek, true>,
  ModelVersion: {
    version: true, status: true, trainedAt: true, runId: true, weeksUsed: true, backtestWeeks: true, wape: true, mape: true, mapeSkippedWeeks: true, intervalCoverage: true, series: true,
  } satisfies Record<keyof ModelVersion, true>,
  ModelSeries: {
    bloodType: true, component: true, method: true, parameters: true, weeksUsed: true, wape: true, mape: true, mapeSkippedWeeks: true, intervalCoverage: true,
  } satisfies Record<keyof ModelSeries, true>,
  ModelPage: { ...STAMP, items: true, page: true, size: true, totalItems: true, totalPages: true } satisfies Record<keyof ModelPage, true>,
  TrainingRun: {
    id: true, dataset: true, trigger: true, status: true, requestedAt: true, startedAt: true, finishedAt: true, outcome: true, modelVersion: true, errorCode: true,
  } satisfies Record<keyof TrainingRun, true>,
};

describe('the ms-analytics snapshot', () => {
  it('uses only keywords the validator implements', () => {
    expect(() => assertSupportedDocument(spec)).not.toThrow();
  });

  it('documents exactly the seven operations the client calls', () => {
    expect(operations.map(({ call, operation }) => `${call} ${operation.operationId}`).sort()).toEqual(
      [
        'get /dashboard getDashboard', 'get /expiry-risk getExpiryRisk', 'get /forecasts listForecasts', 'get /models listModels', 'post /models/train trainModels',
        'get /models/runs/{id} getTrainingRun', 'get /reports downloadReport',
      ].sort(),
    );
  });

  it('takes the parameters and the header the client sends', () => {
    expect(parametersOf('getDashboard')).toEqual(['from', 'to', 'pointId', 'dataset']);
    expect(parametersOf('getExpiryRisk')).toEqual(['dataset']);
    expect(parametersOf('listForecasts')).toEqual(['bloodType', 'component', 'dataset']);
    expect(parametersOf('listModels')).toEqual(['dataset', 'page', 'size']);
    expect(parametersOf('trainModels')).toEqual(['Idempotency-Key']);
    expect(parametersOf('getTrainingRun')).toEqual(['id']);
    expect(parametersOf('downloadReport')).toEqual(['format', 'from', 'to', 'dataset']);
    expect(components.parameters.idempotencyKey).toMatchObject({ required: true, schema: { pattern: '^[A-Za-z0-9._:-]{8,64}$' } });
    // The dates are optional on the dashboard and required for a file.
    expect(parameters('getDashboard').filter(({ required }) => required)).toEqual([]);
    expect(parameters('downloadReport').filter(({ required }) => required).map(({ name }) => name)).toEqual(['format', 'from', 'to']);
  });

  it('sends nothing but the dataset to train, and nobody', () => {
    expect(Object.keys(schemas.TrainModels.properties!)).toEqual(['dataset']);
  });

  it('answers the statuses the client handles, so a new one is noticed', () => {
    const statuses = Object.fromEntries(operations.map(({ operation }) => [operation.operationId, Object.keys(operation.responses ?? {}).join()]));
    expect(statuses).toEqual({
      getDashboard: '200,400,401,403,503', getExpiryRisk: '200,400,401,403,503', listForecasts: '200,400,401,403,503', listModels: '200,400,401,403,503',
      trainModels: '202,400,401,403,422,503', getTrainingRun: '200,400,401,403,404,503', downloadReport: '200,400,401,403,503',
    });
  });

  it('gives each operation to the roles of the client', () => {
    expect(ANALYTICS_READ_ROLES).toEqual(['recruitment', 'logistics', 'administrator', 'auditor']);
    for (const read of ['`GET /api/v1/analytics/dashboard`', '`GET /api/v1/analytics/models`', '`GET /api/v1/analytics/reports`']) expect(rolesOf(read), read).toEqual([...ANALYTICS_READ_ROLES]);
    // `agent` is the AI agent, not a person of this client.
    expect(rolesOf('`GET /api/v1/analytics/forecasts`')).toEqual([...ANALYTICS_READ_ROLES, 'agent']);
    expect(rolesOf('`GET /api/v1/analytics/expiry-risk`')).toEqual([...EXPIRY_RISK_ROLES]);
    expect(rolesOf('`POST /api/v1/analytics/models/train`')).toEqual([...TRAIN_ROLES]);
  });

  it.each(ROLES)('lets %s see the expiry risk and train only as the table says', (role) => {
    expect(canSeeExpiryRisk([role])).toBe(['logistics', 'administrator', 'auditor'].includes(role));
    expect(canTrainModels([role])).toBe(role === 'administrator');
  });

  it('gives a caller with several roles the widest of them', () => {
    expect(canSeeExpiryRisk(['recruitment', 'logistics'])).toBe(true);
    expect(canTrainModels(['auditor', 'administrator'])).toBe(true);
    expect(canTrainModels([])).toBe(false);
  });

  it('declares exactly the members the client models', () => {
    for (const [name, members] of Object.entries(MODELED)) expect(Object.keys(schemas[name].properties!).sort(), name).toEqual(Object.keys(members).sort());
  });

  it('lists the values the client exports', () => {
    expect(schemas.Dataset.enum).toEqual([...DATASETS]);
    expect(schemas.Dataset.default).toBe('REAL');
    expect(schemas.BloodType.enum).toEqual([...ANALYTICS_BLOOD_TYPES]);
    expect(schemas.Component.enum).toEqual([...ANALYTICS_COMPONENTS]);
    expect(schemas.ForecastStatus.enum).toEqual([...FORECAST_STATUSES]);
    expect(schemas.ForecastMethod.enum).toEqual([...FORECAST_METHODS]);
    expect(schemas.Forecast.properties!.method.enum).toEqual([...FORECAST_METHODS, null]);
    expect(schemas.ModelStatus.enum).toEqual([...MODEL_STATUSES]);
    expect(schemas.TrainingRun.properties!.status.enum).toEqual([...RUN_STATUSES]);
    expect(schemas.TrainingRun.properties!.trigger.enum).toEqual([...RUN_TRIGGERS]);
    expect(schemas.TrainingRun.properties!.outcome.enum).toEqual([...RUN_OUTCOMES, null]);
    expect(parameters('downloadReport')[0].schema).toMatchObject({ enum: [...REPORT_FORMATS] });
  });

  it('bounds the periods and the pages as the client does', () => {
    expect(ANALYTICS_DAYS_MAX).toBe(366);
    expect(components.parameters.to.schema ? (components.parameters.to as unknown as { description: string }).description : '').toContain(`at most ${ANALYTICS_DAYS_MAX} days`);
    expect(components.parameters.page.schema).toMatchObject({ minimum: 0, maximum: MODEL_PAGE_MAX, default: 0 });
    expect(components.parameters.size.schema).toMatchObject({ minimum: 1, maximum: MODEL_PAGE_SIZE_MAX, default: MODEL_PAGE_SIZE });
  });

  it('brings the history and the baseline of a forecast as optional members, 26 weeks at most', () => {
    expect(schemas.Forecast.properties!.history).toMatchObject({ type: 'array', maxItems: HISTORY_WEEKS_MAX, items: { $ref: '#/components/schemas/WeekUnits' } });
    expect(schemas.Forecast.required).not.toContain('history');
    expect(schemas.Forecast.required).not.toContain('baseline');
    expect(schemas.BaselineErrors.required).toEqual(['wape', 'mape', 'mapeSkippedWeeks']);
  });

  it('says «unknown» apart from zero: the dates of the data and the figures that could not be computed may be null', () => {
    for (const read of ['Dashboard', 'ExpiryRisk', 'ForecastList', 'ModelPage']) {
      expect(schemas[read].properties!.updatedAt.type, read).toEqual(['string', 'null']);
      expect(schemas[read].properties!.dataSince.type, read).toEqual(['string', 'null']);
    }
    const nullable = (schema: string, member: string) => (schemas[schema].properties![member].type as string[]).includes('null');
    expect(nullable('ExpiryIndicator', 'rate')).toBe(true);
    expect(nullable('DemandIndicator', 'medianHoursToDelivery')).toBe(true);
    expect(nullable('DemandIndicator', 'p90HoursToDelivery')).toBe(true);
    for (const member of ['mape', 'wape', 'intervalCoverage']) expect(nullable('Forecast', member), member).toBe(true);
  });
});

describe('the fixtures of analytics', () => {
  const dashboards = { DASHBOARD, DASHBOARD_EMPTY, DASHBOARD_DEMO };
  const forecasts = { FORECASTS_REAL, FORECASTS_DEMO, FORECASTS_UNTRAINED };
  const isMonday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay() === 1;
  const order = (bloodType: string, component: string) => ANALYTICS_BLOOD_TYPES.indexOf(bloodType as never) * 10 + ANALYTICS_COMPONENTS.indexOf(component as never);
  const sorted = (items: ReadonlyArray<{ bloodType: string; component: string }>) => items.map(({ bloodType, component }) => order(bloodType, component));

  it('are answers of the contract', () => {
    expect([
      ...Object.values(dashboards).flatMap((body) => validateAgainstSchema(spec, 'Dashboard', body)),
      ...[EXPIRY_RISK, EXPIRY_RISK_NONE].flatMap((body) => validateAgainstSchema(spec, 'ExpiryRisk', body)),
      ...Object.values(forecasts).flatMap((body) => validateAgainstSchema(spec, 'ForecastList', body)),
      ...[MODELS_REAL, MODELS_DEMO, MODELS_NONE].flatMap((body) => validateAgainstSchema(spec, 'ModelPage', body)),
      ...Object.values(RUNS).flatMap((body) => validateAgainstSchema(spec, 'TrainingRun', body)),
    ]).toEqual([]);
  });

  it.each(Object.entries(dashboards))('%s counts its weeks as the contract says: every week that touches the period, Mondays, the oldest first', (_, { period, donations, demand, expiry }) => {
    const first = new Date(`${period.from}T00:00:00Z`);
    first.setUTCDate(first.getUTCDate() - ((first.getUTCDay() + 6) % 7));
    const weeks: string[] = [];
    for (const day = first; day.toISOString().slice(0, 10) <= period.to; day.setUTCDate(day.getUTCDate() + 7)) weeks.push(day.toISOString().slice(0, 10));

    expect(donations.byWeek.map(({ weekStart }) => weekStart)).toEqual(weeks);
    expect(demand.byWeek.map(({ weekStart }) => weekStart)).toEqual(weeks);
    expect(weeks.every(isMonday)).toBe(true);
    expect(donations.byWeek.reduce((sum, { count }) => sum + count, 0)).toBe(donations.total);
    expect(demand.byWeek.reduce((sum, { units }) => sum + units, 0)).toBe(demand.units);
    expect(expiry.rate).toBe(expiry.ended === 0 ? null : expiry.expired / expiry.ended);
    expect(demand.medianHoursToDelivery === null).toBe(demand.delivered === 0);
    expect(demand.p90HoursToDelivery === null).toBe(demand.delivered === 0);
  });

  it('have a dashboard without data, one with a week of zero and units nobody could type', () => {
    expect(DASHBOARD_EMPTY).toMatchObject({ updatedAt: null, dataSince: null, stock: { items: [] } });
    expect(DASHBOARD.donations.byWeek.filter(({ count }) => count === 0)).toHaveLength(1);
    expect(DASHBOARD.stock.unknownUnits).toBeGreaterThan(0);
    expect(DASHBOARD.campaigns.masked).toBe(true);
    expect(sorted(DASHBOARD.stock.items)).toEqual([...sorted(DASHBOARD.stock.items)].sort((a, b) => a - b));
    expect(DASHBOARD_DEMO.dataset).toBe('DEMO');
    expect(Date.parse(DASHBOARD.updatedAt!)).toBeLessThan(Date.parse(ANALYTICS_NOW));
  });

  it('sort the expiry risk by the units at risk and add them up', () => {
    const risks = EXPIRY_RISK.items.map(({ unitsAtRisk }) => unitsAtRisk);

    expect(risks).toEqual([...risks].sort((a, b) => b - a));
    expect(risks.reduce((sum, units) => sum + units, 0)).toBe(EXPIRY_RISK.totalAtRisk);
    for (const { unitsAtRisk, available, weeklyDemand, forecastStatus } of EXPIRY_RISK.items) {
      expect(unitsAtRisk).toBeLessThanOrEqual(available);
      expect(weeklyDemand === null).toBe(forecastStatus === 'INSUFFICIENT_DATA');
    }
    // Only what the stock of the dashboard has available.
    for (const { bloodType, component, available } of EXPIRY_RISK.items) expect(DASHBOARD.stock.items).toContainEqual(expect.objectContaining({ bloodType, component, available }));
    expect(EXPIRY_RISK_NONE).toMatchObject({ totalAtRisk: 0, items: [] });
  });

  it.each(Object.entries(forecasts))('%s forecasts as the contract says a forecast is', (_, { period, modelVersion, trainedAt, items }) => {
    expect(sorted(items)).toEqual([...sorted(items)].sort((a, b) => a - b));
    expect(trainedAt === null).toBe(modelVersion === null);
    for (const { status, method, shortHistory, weeksUsed, weeks, mape, wape, bloodType } of items) {
      const insufficient = status === 'INSUFFICIENT_DATA';
      expect(insufficient, bloodType).toBe(weeksUsed < 4);
      expect(method === null, bloodType).toBe(insufficient);
      expect(weeks.length, bloodType).toBe(insufficient ? 0 : 4);
      expect(shortHistory, bloodType).toBe(weeksUsed < 12);
      if (shortHistory && !insufficient) expect(method, bloodType).toBe('MOVING_AVERAGE');
      // The history each method asks for: the method is chosen over 8 weeks and measured over the 8 after them.
      if (method === 'HOLT') expect(weeksUsed, bloodType).toBeGreaterThanOrEqual(20);
      if (method === 'HOLT_WINTERS') expect(weeksUsed, bloodType).toBeGreaterThanOrEqual(120);
      if (insufficient) expect([mape, wape], bloodType).toEqual([null, null]);
      expect(weeks.every(({ weekStart, demand, low, high }) => isMonday(weekStart) && low >= 0 && low <= demand && demand <= high), bloodType).toBe(true);
      if (weeks.length > 0) expect([weeks[0].weekStart, weeks.length * 7], bloodType).toEqual([period.from, periodDays(period.from, period.to)]);
    }
    if (modelVersion === null) expect(items.every(({ status }) => status === 'INSUFFICIENT_DATA')).toBe(true);
  });

  it('have every method, a short history and a MAPE that could not be computed', () => {
    const all = [...FORECASTS_REAL.items, ...FORECASTS_DEMO.items];

    expect(new Set(all.flatMap(({ method }) => method ?? []))).toEqual(new Set(FORECAST_METHODS));
    expect(new Set(all.map(({ status }) => status))).toEqual(new Set(FORECAST_STATUSES));
    expect(FORECASTS_REAL.items.every(({ shortHistory }) => shortHistory)).toBe(true);
    expect(FORECASTS_REAL.items.filter(({ status, mape, mapeSkippedWeeks }) => status === 'OK' && mape === null && mapeSkippedWeeks > 0)).toHaveLength(1);
    expect(FORECASTS_DEMO.modelVersion).toBe(MODELS_DEMO.items.find(({ status }) => status === 'CURRENT')?.version);
    expect(FORECASTS_REAL.modelVersion).toBe(MODELS_REAL.items.find(({ status }) => status === 'CURRENT')?.version);
  });

  it.each(Object.entries(forecasts))('%s brings what really happened before each forecast, and the moving average to compare with', (_, { period, items }) => {
    for (const { bloodType, method, weeksUsed, history, baseline, mapeSkippedWeeks } of items) {
      expect(history, bloodType).toBeDefined();
      expect(history!.length, bloodType).toBe(Math.min(weeksUsed, HISTORY_WEEKS_MAX));
      // Mondays, one after another, the oldest first, and all of them before the first week of the forecast.
      history!.forEach(({ weekStart, units }, index) => {
        expect(isMonday(weekStart), bloodType).toBe(true);
        expect(units, bloodType).toBeGreaterThanOrEqual(0);
        if (index > 0) expect(periodDays(history![index - 1].weekStart, weekStart), bloodType).toBe(8);
      });
      if (history!.length > 0) expect(history![history!.length - 1].weekStart < period.from, bloodType).toBe(true);
      // Nothing to compare with when the method IS the moving average, or when there is no number.
      expect(baseline === null, bloodType).toBe(method === null || method === 'MOVING_AVERAGE');
      if (history!.length > 0) expect(history!.slice(-8).filter(({ units }) => units === 0).length, bloodType).toBeGreaterThanOrEqual(Math.min(mapeSkippedWeeks, 1));
    }
  });

  it('has a long history, cut at 26 weeks, and a forecast with errors of the moving average that are worse', () => {
    const [seasonal] = FORECASTS_DEMO.items;

    expect(seasonal.history).toHaveLength(26);
    expect(seasonal.baseline!.wape!).toBeGreaterThan(seasonal.wape!);
    expect(validateAgainstSchema(spec, 'Forecast', { ...seasonal, history: [...seasonal.history!, seasonal.history![0]] })).not.toEqual([]);
  });

  it('keep one current version per dataset, the newest first, and reject the one that was not better', () => {
    for (const { items, totalItems } of [MODELS_REAL, MODELS_DEMO]) {
      expect(items.map(({ version }) => version)).toEqual(items.map(({ version }) => version).sort((a, b) => b - a));
      expect(items.filter(({ status }) => status === 'CURRENT')).toHaveLength(1);
      expect(totalItems).toBe(items.length);
    }
    const current = MODELS_DEMO.items.find(({ status }) => status === 'CURRENT')!;
    const rejected = MODELS_DEMO.items.find(({ status }) => status === 'REJECTED')!;
    expect(new Set(MODELS_DEMO.items.map(({ status }) => status))).toEqual(new Set(MODEL_STATUSES));
    expect(rejected.wape!).toBeGreaterThanOrEqual(current.wape!);
    expect(rejected.version).toBeGreaterThan(current.version);
    expect(rejected.runId).toBe(RUN_ID);
    expect(MODELS_NONE).toMatchObject({ period: null, items: [], totalItems: 0 });
  });

  it('have a run in every state, with an outcome only when it succeeded and an error only when it failed', () => {
    expect(new Set(Object.values(RUNS).map(({ status }) => status))).toEqual(new Set(RUN_STATUSES));
    expect(new Set(Object.values(RUNS).flatMap(({ outcome }) => outcome ?? []))).toEqual(new Set(RUN_OUTCOMES));
    for (const { status, outcome, errorCode, finishedAt, modelVersion, id } of Object.values(RUNS)) {
      expect(id).toBe(RUN_ID);
      expect(outcome !== null, status).toBe(status === 'SUCCEEDED');
      expect(errorCode !== null, status).toBe(status === 'FAILED');
      expect(finishedAt !== null, status).toBe(status === 'SUCCEEDED' || status === 'FAILED');
      expect(modelVersion !== null, `${status} ${outcome}`).toBe(outcome === 'PROMOTED' || outcome === 'KEPT_CURRENT');
    }
  });

  it('start a report with the header row of the contract', () => {
    expect(REPORT_CSV.split('\n')[0]).toBe('section,indicator,bloodType,component,weekStart,value');
    expect((named('downloadReport') as { description?: string }).description).toContain('(`section`, `indicator`, `bloodType`, `component`, `weekStart`, `value`)');
  });

  it('are problems of the contract, with the words the service answers', () => {
    expect(Object.keys(ANALYTICS_PROBLEMS)).toEqual(['invalidRequest', 'rangeInverted', 'tooLong', 'keyRequired', 'keyInvalid', 'runNotFound', 'keyReused', 'unavailable']);
    for (const problem of Object.values(ANALYTICS_PROBLEMS)) {
      expect(validateAgainstSchema(spec, 'Problem', problem), problem.type).toEqual([]);
      expect(problemTextErrors('ms-analytics', problem), problem.type).toEqual([]);
      expect(info.description).toContain(`\`${String(problem.type).split('/').pop()}\``);
    }
    expect(ANALYTICS_PROBLEMS.tooLong).toMatchObject({ fields: ['from', 'to'], code: 'date-range-too-long' });
    expect(ANALYTICS_PROBLEMS.rangeInverted).toMatchObject({ fields: ['from', 'to'], code: 'date-range-inverted', detail: 'La fecha final no puede ser anterior a la inicial.' });
    expect(ANALYTICS_PROBLEMS.invalidRequest.code).toBeUndefined();
    // The table of the contract has the words of every code: each one is there as the service says it.
    for (const { type, title, detail, status, code } of Object.values(ANALYTICS_PROBLEMS)) {
      const name = String(type).split('/').pop();
      expect(info.description, name).toContain(`| \`${name}\`${code ? ` + \`${code}\`` : ''} | ${status} | ${title} | ${detail} |`);
    }
  });
});
