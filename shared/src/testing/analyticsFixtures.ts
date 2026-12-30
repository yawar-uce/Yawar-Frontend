import type { Dashboard, ExpiryRisk, Forecast, ForecastList, ForecastWeek, ModelPage, ModelSeries, ModelVersion, TrainingRun, WeekUnits } from '../analytics';
import type { ProblemDetail } from '../api';

/**
 * Answers of ms-analytics as contracts/ms-analytics.openapi.yaml describes them (analytics.contract.test.ts validates each one).
 * Test data: imported by tests and by the simulated services only.
 */

/** The instant the fixtures were «read» at: a Monday in Ecuador (10:00). */
export const ANALYTICS_NOW = '2027-01-11T15:00:00Z';
/** A donation point of the catalog of ms-appointments. */
export const ANALYTICS_POINT = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

const REAL = { dataset: 'REAL', updatedAt: '2027-01-11T14:59:58Z', dataSince: '2026-12-01T13:00:00Z' } as const;
const DEMO = { dataset: 'DEMO', updatedAt: '2027-01-11T14:59:58Z', dataSince: '2024-01-01T05:00:00Z' } as const;
const LAST_30_DAYS = { from: '2026-12-13', to: '2027-01-11' } as const;
/** The Mondays of the weeks that touch the last 30 days, the oldest first. */
const WEEKS = ['2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28', '2027-01-04', '2027-01-11'] as const;
const byWeek = <Key extends string>(key: Key, values: readonly number[]) => WEEKS.map((weekStart, index) => ({ weekStart, [key]: values[index] }) as { weekStart: string } & Record<Key, number>);

/** The whole network, real data. The week of 21 December had no donation and no request: a zero, not a gap. */
export const DASHBOARD: Dashboard = {
  ...REAL,
  period: LAST_30_DAYS,
  pointId: null,
  stock: {
    items: [
      { bloodType: 'O_NEG', component: 'RBC', available: 4, reserved: 1 },
      { bloodType: 'O_POS', component: 'RBC', available: 31, reserved: 6 },
      { bloodType: 'O_POS', component: 'PLASMA', available: 12, reserved: 0 },
      { bloodType: 'A_POS', component: 'WHOLE_BLOOD', available: 3, reserved: 0 },
      { bloodType: 'A_POS', component: 'RBC', available: 18, reserved: 2 },
      { bloodType: 'AB_POS', component: 'PLATELETS', available: 5, reserved: 0 },
    ],
    unknownUnits: 2,
  },
  donations: { total: 37, byWeek: byWeek('count', [4, 8, 0, 7, 9, 9]) },
  expiry: { expired: 3, ended: 40, rate: 0.075 },
  demand: { requests: 21, units: 48, byWeek: byWeek('units', [6, 10, 0, 9, 13, 10]), delivered: 17, medianHoursToDelivery: 5.5, p90HoursToDelivery: 20 },
  alerts: { stockCritical: 4, excursions: 1 },
  campaigns: { launched: 2, closed: 1, invited: 100, appointments: 12, donations: 0, masked: true },
};

/** A service that has heard nothing yet: no dates, no rate, no times. Unknown, which is not zero. */
export const DASHBOARD_EMPTY: Dashboard = {
  dataset: 'REAL',
  period: LAST_30_DAYS,
  updatedAt: null,
  dataSince: null,
  pointId: null,
  stock: { items: [], unknownUnits: 0 },
  donations: { total: 0, byWeek: byWeek('count', [0, 0, 0, 0, 0, 0]) },
  expiry: { expired: 0, ended: 0, rate: null },
  demand: { requests: 0, units: 0, byWeek: byWeek('units', [0, 0, 0, 0, 0, 0]), delivered: 0, medianHoursToDelivery: null, p90HoursToDelivery: null },
  alerts: { stockCritical: 0, excursions: 0 },
  campaigns: { launched: 0, closed: 0, invited: 0, appointments: 0, donations: 0, masked: false },
};

/** The same period of the fictitious dataset. */
export const DASHBOARD_DEMO: Dashboard = {
  ...DASHBOARD,
  ...DEMO,
  stock: { items: DASHBOARD.stock.items.map((level) => ({ ...level, available: level.available * 3 })), unknownUnits: 0 },
  donations: { total: 412, byWeek: byWeek('count', [58, 71, 66, 69, 74, 74]) },
  expiry: { expired: 9, ended: 380, rate: 9 / 380 },
  demand: { requests: 160, units: 371, byWeek: byWeek('units', [52, 63, 58, 61, 70, 67]), delivered: 151, medianHoursToDelivery: 4, p90HoursToDelivery: 11.5 },
  alerts: { stockCritical: 1, excursions: 0 },
  campaigns: { launched: 3, closed: 3, invited: 540, appointments: 96, donations: 71, masked: false },
};

/** Sorted by the units at risk; the second has no forecast, so every unit that expires within 7 days counts. */
export const EXPIRY_RISK: ExpiryRisk = {
  ...REAL,
  period: { from: '2027-01-11', to: '2027-02-22' },
  totalAtRisk: 5,
  items: [
    { bloodType: 'AB_POS', component: 'PLATELETS', available: 5, unitsAtRisk: 3, firstExpiry: '2027-01-13', weeklyDemand: 2.4, forecastStatus: 'OK' },
    { bloodType: 'A_POS', component: 'WHOLE_BLOOD', available: 3, unitsAtRisk: 2, firstExpiry: '2027-01-15', weeklyDemand: null, forecastStatus: 'INSUFFICIENT_DATA' },
    { bloodType: 'O_POS', component: 'RBC', available: 31, unitsAtRisk: 0, firstExpiry: '2027-01-30', weeklyDemand: 9.5, forecastStatus: 'OK' },
  ],
};

/** Nothing available, so nothing at risk. */
export const EXPIRY_RISK_NONE: ExpiryRisk = { ...REAL, period: { from: '2027-01-11', to: '2027-01-11' }, totalAtRisk: 0, items: [] };

const NEXT_WEEKS = ['2027-01-18', '2027-01-25', '2027-02-01', '2027-02-08'] as const;
const weeksOf = (rows: ReadonlyArray<readonly [demand: number, low: number, high: number]>): ForecastWeek[] => rows.map(([demand, low, high], index) => ({ weekStart: NEXT_WEEKS[index], demand, low, high }));
const NO_FORECAST: Omit<Forecast, 'bloodType' | 'component' | 'weeksUsed' | 'history'> = {
  status: 'INSUFFICIENT_DATA', method: null, shortHistory: true, weeks: [], mape: null, mapeSkippedWeeks: 0, wape: null, intervalCoverage: null, baseline: null,
};
/** What really happened in the weeks that end with the one of `ANALYTICS_NOW`, the oldest first. */
const historyOf = (units: readonly number[]): WeekUnits[] =>
  units.map((value, index) => ({ weekStart: new Date(Date.parse('2027-01-11T00:00:00Z') - (units.length - 1 - index) * 7 * 86_400_000).toISOString().slice(0, 10), units: value }));
/** 26 weeks with the shape of a season, a slow trend and nothing random. */
const longHistory = (base: number, swing: number) => historyOf(Array.from({ length: 26 }, (_, week) => base + Math.round(swing * Math.sin(week / 4)) + (week % 5) + Math.floor(week / 9)));
const FORECAST_PERIOD = { from: '2027-01-18', to: '2027-02-14' } as const;

/**
 * The real history is short (the service listens since December): the moving average, a series whose weeks of the backtest
 * all had zero demand (no MAPE, and it says how many were skipped) and one without a number.
 */
export const FORECASTS_REAL: ForecastList = {
  ...REAL,
  period: FORECAST_PERIOD,
  modelVersion: 2,
  trainedAt: '2027-01-11T06:00:12Z',
  items: [
    {
      bloodType: 'O_NEG', component: 'RBC', status: 'OK', method: 'MOVING_AVERAGE', shortHistory: true, weeksUsed: 6,
      weeks: weeksOf([[0, 0, 1.5], [0, 0, 1.5], [0, 0, 1.6], [0, 0, 1.7]]),
      mape: null, mapeSkippedWeeks: 4, wape: null, intervalCoverage: 1,
      history: historyOf([2, 1, 0, 0, 0, 0]), baseline: null,
    },
    {
      bloodType: 'O_POS', component: 'RBC', status: 'OK', method: 'MOVING_AVERAGE', shortHistory: true, weeksUsed: 6,
      weeks: weeksOf([[9.5, 5, 14], [9.5, 4.8, 14.2], [9.5, 4.6, 14.4], [9.5, 4.4, 14.6]]),
      mape: 0.21, mapeSkippedWeeks: 1, wape: 0.19, intervalCoverage: 0.75,
      history: historyOf([8, 11, 0, 10, 9, 10]), baseline: null,
    },
    { bloodType: 'A_POS', component: 'PLATELETS', ...NO_FORECAST, weeksUsed: 2, history: historyOf([0, 1]) },
  ],
};

/** Three years of fictitious weeks: the season of the year, the trend, and still one series without history. */
export const FORECASTS_DEMO: ForecastList = {
  ...DEMO,
  period: FORECAST_PERIOD,
  modelVersion: 3,
  trainedAt: '2027-01-11T06:00:12Z',
  items: [
    {
      bloodType: 'O_POS', component: 'RBC', status: 'OK', method: 'HOLT_WINTERS', shortHistory: false, weeksUsed: 148,
      weeks: weeksOf([[41.2, 33, 49.5], [43, 34.1, 52], [39.8, 30.2, 49.4], [44.5, 34, 55.1]]),
      mape: 0.14, mapeSkippedWeeks: 0, wape: 0.13, intervalCoverage: 0.75,
      history: longHistory(36, 6), baseline: { wape: 0.21, mape: 0.23, mapeSkippedWeeks: 0 },
    },
    {
      bloodType: 'A_POS', component: 'RBC', status: 'OK', method: 'HOLT', shortHistory: false, weeksUsed: 60,
      weeks: weeksOf([[22, 16.5, 27.5], [22.6, 16.6, 28.6], [23.2, 16.7, 29.7], [23.8, 16.8, 30.8]]),
      mape: 0.18, mapeSkippedWeeks: 0, wape: 0.17, intervalCoverage: 0.875,
      history: longHistory(17, 2), baseline: { wape: 0.2, mape: 0.22, mapeSkippedWeeks: 0 },
    },
    { bloodType: 'AB_NEG', component: 'PLATELETS', ...NO_FORECAST, weeksUsed: 2, history: historyOf([0, 1]) },
  ],
};

/** Before the first training: no version, no number anywhere. */
export const FORECASTS_UNTRAINED: ForecastList = {
  dataset: 'REAL',
  period: FORECAST_PERIOD,
  updatedAt: null,
  dataSince: null,
  modelVersion: null,
  trainedAt: null,
  items: [{ bloodType: 'O_POS', component: 'RBC', ...NO_FORECAST, weeksUsed: 0, history: [] }],
};

export const RUN_ID = '4c5d6e7f-8a9b-4c0d-9e1f-2a3b4c5d6e7f';
const RUN = { id: RUN_ID, dataset: 'DEMO', trigger: 'MANUAL', requestedAt: '2027-01-11T15:00:00Z' } as const;
const NOT_ENDED = { finishedAt: null, outcome: null, modelVersion: null, errorCode: null } as const;
const ENDED = { startedAt: '2027-01-11T15:00:01Z', finishedAt: '2027-01-11T15:00:12Z' } as const;

/** One training in each of the states a screen has to tell apart. */
export const RUNS: Record<'queued' | 'running' | 'promoted' | 'kept' | 'noData' | 'failed', TrainingRun> = {
  queued: { ...RUN, status: 'QUEUED', startedAt: null, ...NOT_ENDED },
  running: { ...RUN, status: 'RUNNING', startedAt: '2027-01-11T15:00:01Z', ...NOT_ENDED },
  promoted: { ...RUN, status: 'SUCCEEDED', ...ENDED, outcome: 'PROMOTED', modelVersion: 4, errorCode: null },
  kept: { ...RUN, status: 'SUCCEEDED', ...ENDED, outcome: 'KEPT_CURRENT', modelVersion: 4, errorCode: null },
  noData: { ...RUN, status: 'SUCCEEDED', ...ENDED, outcome: 'NO_DATA', modelVersion: null, errorCode: null },
  failed: { ...RUN, status: 'FAILED', ...ENDED, outcome: null, modelVersion: null, errorCode: 'DATABASE_UNAVAILABLE' },
};

const seriesOf = ({ bloodType, component, method, weeksUsed, mape, mapeSkippedWeeks, wape, intervalCoverage }: Forecast, parameters: Record<string, number>): ModelSeries => ({
  bloodType, component, method: method ?? 'MOVING_AVERAGE', parameters, weeksUsed, wape, mape, mapeSkippedWeeks, intervalCoverage,
});
const DEMO_SERIES = [
  seriesOf(FORECASTS_DEMO.items[0], { alpha: 0.2, beta: 0.05, gamma: 0.1, seasonLength: 52 }),
  seriesOf(FORECASTS_DEMO.items[1], { alpha: 0.3, beta: 0.1 }),
];
const version = (number: number, status: ModelVersion['status'], trainedAt: string, runId: string, wape: number | null, more: Partial<ModelVersion> = {}): ModelVersion => ({
  version: number, status, trainedAt, runId, weeksUsed: 148, backtestWeeks: 8, wape, mape: wape === null ? null : wape + 0.01, mapeSkippedWeeks: 0, intervalCoverage: 0.78, series: DEMO_SERIES, ...more,
});
const pageOf = (items: ModelVersion[]) => ({ items, page: 0, size: 20, totalItems: items.length, totalPages: items.length > 0 ? 1 : 0 });

/** The newest first: version 4 was not better than 3 over the same weeks, so 3 is still the current one. */
export const MODELS_DEMO: ModelPage = {
  ...DEMO,
  period: { from: '2024-01-01', to: '2027-01-10' },
  ...pageOf([
    version(4, 'REJECTED', '2027-01-11T15:00:12Z', RUN_ID, 0.16),
    version(3, 'CURRENT', '2027-01-11T06:00:12Z', '3b4c5d6e-7f8a-4b9c-8d0e-1f2a3b4c5d6e', 0.13),
    version(2, 'REPLACED', '2027-01-04T06:00:09Z', '2a3b4c5d-6e7f-4a8b-9c0d-0e1f2a3b4c5d', 0.15),
  ]),
};

/** The real dataset: two short versions, both of the moving average. */
export const MODELS_REAL: ModelPage = {
  ...REAL,
  period: { from: '2026-11-30', to: '2027-01-10' },
  ...pageOf([
    version(2, 'CURRENT', '2027-01-11T06:00:12Z', '1f2a3b4c-5d6e-4f7a-8b9c-0d1e2f3a4b5c', 0.19, {
      weeksUsed: 6, backtestWeeks: 4, mape: 0.21, mapeSkippedWeeks: 5, intervalCoverage: 0.8,
      series: [seriesOf(FORECASTS_REAL.items[0], { window: 4 }), seriesOf(FORECASTS_REAL.items[1], { window: 4 })],
    }),
    version(1, 'REPLACED', '2027-01-04T06:00:09Z', '0e1f2a3b-4c5d-4e6f-9a7b-8c9d0e1f2a3b', 0.24, {
      weeksUsed: 5, backtestWeeks: 4, mape: null, mapeSkippedWeeks: 4, intervalCoverage: 0.75, series: [seriesOf(FORECASTS_REAL.items[1], { window: 4 })],
    }),
  ]),
};

/** Before the first training. */
export const MODELS_NONE: ModelPage = { dataset: 'REAL', period: null, updatedAt: null, dataSince: null, ...pageOf([]) };

/** The first rows of a report, as the contract describes its CSV. */
export const REPORT_CSV = ['section,indicator,bloodType,component,weekStart,value', 'donations,total,,,,37', 'donations,byWeek,,,2027-01-04,9', 'stock,available,O_NEG,RBC,,4', ''].join('\n');

const TYPE = 'https://yawar.ec/problems';
/** The errors of the service, in the words the table of the contract gives to each code. */
export const ANALYTICS_PROBLEMS: Record<
  'invalidRequest' | 'rangeInverted' | 'tooLong' | 'keyRequired' | 'keyInvalid' | 'runNotFound' | 'keyReused' | 'unavailable',
  ProblemDetail & { code?: string }
> = {
  invalidRequest: { type: `${TYPE}/invalid-request`, title: 'Datos no válidos', status: 400, detail: 'Revisa los datos enviados.', instance: '/api/v1/analytics/forecasts', fields: ['bloodType'] },
  rangeInverted: {
    type: `${TYPE}/invalid-request`, title: 'Datos no válidos', status: 400, detail: 'La fecha final no puede ser anterior a la inicial.', instance: '/api/v1/analytics/dashboard',
    fields: ['from', 'to'], code: 'date-range-inverted',
  },
  tooLong: {
    type: `${TYPE}/invalid-request`, title: 'Datos no válidos', status: 400, detail: 'El período no puede pasar de 366 días.', instance: '/api/v1/analytics/dashboard',
    fields: ['from', 'to'], code: 'date-range-too-long',
  },
  keyRequired: { type: `${TYPE}/idempotency-key-required`, title: 'Falta Idempotency-Key', status: 400, detail: 'Envía en Idempotency-Key una clave única para esta solicitud.' },
  keyInvalid: { type: `${TYPE}/idempotency-key-invalid`, title: 'Idempotency-Key no válida', status: 400, detail: 'La clave debe tener de 8 a 64 letras, dígitos o los signos . _ : -' },
  runNotFound: {
    type: `${TYPE}/training-run-not-found`, title: 'Entrenamiento no encontrado', status: 404, detail: 'No encontramos ese entrenamiento.', instance: `/api/v1/analytics/models/runs/${RUN_ID}`,
  },
  keyReused: { type: `${TYPE}/idempotency-key-reused`, title: 'Clave de idempotencia ya usada', status: 422, detail: 'Esa clave ya se usó para una solicitud con otros datos.' },
  unavailable: {
    type: `${TYPE}/analytics-unavailable`, title: 'Indicadores no disponibles', status: 503, detail: 'No pudimos consultar los indicadores. Intenta de nuevo en unos segundos.',
    instance: '/api/v1/analytics/dashboard',
  },
};
