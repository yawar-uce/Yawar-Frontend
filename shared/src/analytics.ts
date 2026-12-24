import type { ApiClient, ApiFile, ApiResponse } from './api';
import type { Page } from './traceability';

/**
 * The indicators, the forecast of the weekly demand and the reports (ms-analytics). Typed exactly as
 * contracts/ms-analytics.openapi.yaml says (analytics.contract.test.ts keeps both equal). No answer holds a donor or a user.
 * Staff code: import it from `@yawar/shared/analytics`.
 */

/** REAL: what happened. DEMO: fictitious demand, to show the forecast. They never mix. */
export const DATASETS = ['REAL', 'DEMO'] as const;
export type Dataset = (typeof DATASETS)[number];

/** The blood type of units and requests. Never the blood type of a person. */
export const ANALYTICS_BLOOD_TYPES = ['O_NEG', 'O_POS', 'A_NEG', 'A_POS', 'B_NEG', 'B_POS', 'AB_NEG', 'AB_POS'] as const;
export type AnalyticsBloodType = (typeof ANALYTICS_BLOOD_TYPES)[number];

export const ANALYTICS_COMPONENTS = ['WHOLE_BLOOD', 'RBC', 'PLASMA', 'PLATELETS'] as const;
export type AnalyticsComponent = (typeof ANALYTICS_COMPONENTS)[number];

/** INSUFFICIENT_DATA: fewer than 4 weeks of history, so there is no number. */
export const FORECAST_STATUSES = ['OK', 'INSUFFICIENT_DATA'] as const;
export type ForecastStatus = (typeof FORECAST_STATUSES)[number];

export const FORECAST_METHODS = ['MOVING_AVERAGE', 'HOLT', 'HOLT_WINTERS'] as const;
export type ForecastMethod = (typeof FORECAST_METHODS)[number];

export const MODEL_STATUSES = ['CURRENT', 'REPLACED', 'REJECTED'] as const;
export type ModelStatus = (typeof MODEL_STATUSES)[number];

export const RUN_STATUSES = ['QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export const RUN_TRIGGERS = ['MANUAL', 'SCHEDULED'] as const;
export type RunTrigger = (typeof RUN_TRIGGERS)[number];

export const RUN_OUTCOMES = ['PROMOTED', 'KEPT_CURRENT', 'NO_DATA'] as const;
export type RunOutcome = (typeof RUN_OUTCOMES)[number];

export const REPORT_FORMATS = ['csv', 'pdf'] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];

/** The most days a period may cover, both ends included. */
export const ANALYTICS_DAYS_MAX = 366;
export const MODEL_PAGE_SIZE = 20;
export const MODEL_PAGE_SIZE_MAX = 50;
export const MODEL_PAGE_MAX = 10_000;

/** Local dates (America/Guayaquil), both included. */
export interface Period {
  from: string;
  to: string;
}

/** What every read says about itself. */
export interface Stamp {
  dataset: Dataset;
  period: Period;
  /** When the newest event of the dataset was stored; null without data. */
  updatedAt: string | null;
  /** Since when there are data: before it nothing is known, which is not zero. Null without data. */
  dataSince: string | null;
}

export interface StockLevel {
  bloodType: AnalyticsBloodType;
  component: AnalyticsComponent;
  available: number;
  reserved: number;
}

/** The stock as it is now (not of the period). */
export interface StockIndicator {
  items: StockLevel[];
  /** Units known only in part: in no item. Unknown, not zero. */
  unknownUnits: number;
}

export interface WeekCount {
  /** Monday of the week. */
  weekStart: string;
  count: number;
}

export interface DonationsIndicator {
  total: number;
  byWeek: WeekCount[];
}

export interface ExpiryIndicator {
  expired: number;
  ended: number;
  /** `expired` / `ended`; null when `ended` is 0. */
  rate: number | null;
}

export interface WeekUnits {
  weekStart: string;
  units: number;
}

export interface DemandIndicator {
  requests: number;
  units: number;
  byWeek: WeekUnits[];
  delivered: number;
  /** Null when `delivered` is 0. */
  medianHoursToDelivery: number | null;
  p90HoursToDelivery: number | null;
}

export interface AlertsIndicator {
  stockCritical: number;
  excursions: number;
}

export interface CampaignsIndicator {
  launched: number;
  closed: number;
  invited: number;
  appointments: number;
  donations: number;
  /** Some total was published as «fewer than 5» and added as 0: the sums are a lower bound. */
  masked: boolean;
}

/** Indicators of one period (schema Dashboard). */
export interface Dashboard extends Stamp {
  /** The point that was asked for; null for the whole network. */
  pointId?: string | null;
  stock: StockIndicator;
  donations: DonationsIndicator;
  expiry: ExpiryIndicator;
  demand: DemandIndicator;
  alerts: AlertsIndicator;
  campaigns: CampaignsIndicator;
}

export interface ExpiryRiskItem {
  bloodType: AnalyticsBloodType;
  component: AnalyticsComponent;
  available: number;
  /** Available units that expire before the forecast demand uses them. */
  unitsAtRisk: number;
  firstExpiry: string | null;
  /** Null without a forecast. */
  weeklyDemand: number | null;
  forecastStatus: ForecastStatus;
}

export interface ExpiryRisk extends Stamp {
  totalAtRisk: number;
  items: ExpiryRiskItem[];
}

export interface ForecastWeek {
  weekStart: string;
  demand: number;
  /** The 80 % interval, never negative. */
  low: number;
  high: number;
}

/** Forecast of one blood type and component. The errors are fractions (0.14 = 14 %). */
export interface Forecast {
  bloodType: AnalyticsBloodType;
  component: AnalyticsComponent;
  status: ForecastStatus;
  /** Null when INSUFFICIENT_DATA. */
  method: ForecastMethod | null;
  /** Fewer than 12 weeks of history: only the moving average was possible. */
  shortHistory: boolean;
  weeksUsed: number;
  /** The next weeks, the nearest first; empty when INSUFFICIENT_DATA. */
  weeks: ForecastWeek[];
  /** Without the weeks of zero demand; null when every week was skipped or there is no backtest. */
  mape: number | null;
  mapeSkippedWeeks: number;
  wape: number | null;
  intervalCoverage: number | null;
}

export interface ForecastList extends Stamp {
  /** Null before the first training. */
  modelVersion: number | null;
  trainedAt: string | null;
  items: Forecast[];
}

export interface ModelSeries {
  bloodType: AnalyticsBloodType;
  component: AnalyticsComponent;
  method: ForecastMethod;
  parameters: Record<string, number>;
  weeksUsed: number;
  wape: number | null;
  mape: number | null;
  mapeSkippedWeeks: number;
  intervalCoverage: number | null;
}

/** The result of one training, for every blood type and component. */
export interface ModelVersion {
  version: number;
  status: ModelStatus;
  trainedAt: string;
  runId: string;
  weeksUsed: number;
  backtestWeeks: number;
  /** What decides whether a version replaces the current one. */
  wape: number | null;
  mape: number | null;
  mapeSkippedWeeks: number;
  intervalCoverage: number | null;
  series: ModelSeries[];
}

/** One page of versions, the newest first. `period`: the weeks the current one was trained with; null before the first training. */
export type ModelPage = Page<ModelVersion> & Omit<Stamp, 'period'> & { period: Period | null };

/** One training, from the request to its end. */
export interface TrainingRun {
  id: string;
  dataset: Dataset;
  trigger: RunTrigger;
  status: RunStatus;
  requestedAt: string;
  startedAt?: string | null;
  finishedAt?: string | null;
  /** Only when SUCCEEDED. */
  outcome?: RunOutcome | null;
  /** The version this run created, promoted or not. */
  modelVersion?: number | null;
  /** Only when FAILED: DATABASE_UNAVAILABLE or INTERNAL; new values may be added. */
  errorCode?: string | null;
}

// --- calls
/* eslint-disable @typescript-eslint/no-unused-vars -- skeleton: the next commit fills it */

/** Days a period covers, both ends included. */
export function periodDays(_from: string, _to: string): number {
  return -1;
}

export interface DashboardQuery {
  from?: string;
  to?: string;
  pointId?: string;
  dataset?: Dataset;
}

export interface ForecastQuery {
  bloodType?: AnalyticsBloodType;
  component?: AnalyticsComponent;
  dataset?: Dataset;
}

export interface ModelQuery {
  dataset?: Dataset;
  page?: number;
  size?: number;
}

export interface ReportQuery {
  format: ReportFormat;
  from: string;
  to: string;
  dataset?: Dataset;
}

const BASE = '/api/v1/analytics';

export function getDashboard(api: ApiClient, _query: DashboardQuery = {}, _signal?: AbortSignal): Promise<ApiResponse<Dashboard>> {
  return api.request(BASE);
}

export function getExpiryRisk(api: ApiClient, _dataset?: Dataset, _signal?: AbortSignal): Promise<ApiResponse<ExpiryRisk>> {
  return api.request(BASE);
}

export function listForecasts(api: ApiClient, _query: ForecastQuery = {}, _signal?: AbortSignal): Promise<ApiResponse<ForecastList>> {
  return api.request(BASE);
}

export function listModels(api: ApiClient, _query: ModelQuery = {}, _signal?: AbortSignal): Promise<ApiResponse<ModelPage>> {
  return api.request(BASE);
}

export function getTrainingRun(api: ApiClient, _id: string, _signal?: AbortSignal): Promise<ApiResponse<TrainingRun>> {
  return api.request(BASE);
}

export function trainModels(api: ApiClient, _dataset: Dataset, _key: string): Promise<ApiResponse<TrainingRun>> {
  return api.request(BASE);
}

export function downloadReport(api: ApiClient, _query: ReportQuery): Promise<ApiFile> {
  return api.download(BASE, { fallbackFileName: 'x' });
}
