import { describe, expect, it } from 'vitest';
import {
  ANALYTICS_BLOOD_TYPES, ANALYTICS_COMPONENTS, ANALYTICS_DAYS_MAX, DATASETS, FORECAST_METHODS, FORECAST_STATUSES, MODEL_PAGE_MAX, MODEL_PAGE_SIZE, MODEL_PAGE_SIZE_MAX, MODEL_STATUSES,
  REPORT_FORMATS, RUN_OUTCOMES, RUN_STATUSES, RUN_TRIGGERS,
  type AlertsIndicator, type CampaignsIndicator, type Dashboard, type DemandIndicator, type DonationsIndicator, type ExpiryIndicator, type ExpiryRisk, type ExpiryRiskItem, type Forecast,
  type ForecastList, type ForecastWeek, type ModelPage, type ModelSeries, type ModelVersion, type Period, type StockIndicator, type StockLevel, type TrainingRun, type WeekCount, type WeekUnits,
} from './analytics';
import { ANALYTICS_READ_ROLES, canSeeExpiryRisk, canTrainModels, EXPIRY_RISK_ROLES, TRAIN_ROLES } from './analyticsAccess';
import { ROLES } from './roles';
import { readContract } from './testing/contractDocument';
import { assertSupportedDocument, type OpenApiParameter } from './testing/openapiSchema';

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
  } satisfies Record<keyof Forecast, true>,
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
