import type { Dashboard, ExpiryRisk, Forecast, ForecastList, ForecastWeek, ModelPage, ModelSeries, ModelVersion, TrainingRun } from '../analytics';
import type { ProblemDetail } from '../api';

/**
 * Answers of ms-analytics as contracts/ms-analytics.openapi.yaml describes them (analytics.contract.test.ts validates each one).
 * Test data: imported by tests and by the simulated services only.
 */

export const ANALYTICS_NOW = '';
export const ANALYTICS_POINT = '';
// Shaped, and wrong on purpose: the next commit writes the real answers.
const PERIOD = { from: '2027-01-01', to: '2027-01-01' };
const NO_DASHBOARD = {
  period: PERIOD, stock: { items: [], unknownUnits: 0 }, donations: { total: -1, byWeek: [] }, expiry: { expired: 0, ended: 0, rate: 0 },
  demand: { units: -1, byWeek: [], delivered: 0, medianHoursToDelivery: 0, p90HoursToDelivery: 0 }, campaigns: { masked: false },
} as unknown as Dashboard;
const NO_RISK = { period: PERIOD, totalAtRisk: -1, items: [] } as unknown as ExpiryRisk;
const NO_FORECASTS = { period: PERIOD, modelVersion: 0, trainedAt: null, items: [] } as unknown as ForecastList;
const NO_MODELS = { period: PERIOD, items: [], totalItems: -1 } as unknown as ModelPage;
export const DASHBOARD = NO_DASHBOARD;
export const DASHBOARD_EMPTY = NO_DASHBOARD;
export const DASHBOARD_DEMO = NO_DASHBOARD;
export const EXPIRY_RISK = NO_RISK;
export const EXPIRY_RISK_NONE = NO_RISK;
export const FORECASTS_REAL = NO_FORECASTS;
export const FORECASTS_DEMO = NO_FORECASTS;
export const FORECASTS_UNTRAINED = NO_FORECASTS;
export const MODELS_REAL = NO_MODELS;
export const MODELS_DEMO = NO_MODELS;
export const MODELS_NONE = NO_MODELS;
export const RUN_ID = '';
export const RUNS = {} as Record<'queued' | 'running' | 'promoted' | 'kept' | 'noData' | 'failed', TrainingRun>;
export const REPORT_CSV = '';
export const ANALYTICS_PROBLEMS = {} as Record<'tooLong' | 'runNotFound' | 'unavailable', ProblemDetail & { code?: string }>;
// Kept for the types the next commit uses.
export type { Forecast, ForecastWeek, ModelSeries, ModelVersion };
