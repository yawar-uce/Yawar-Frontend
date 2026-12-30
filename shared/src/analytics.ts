import type { ApiClient, ApiFile, ApiResponse } from './api';
import { isIdempotencyKey } from './idempotencyKey';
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
/** The most weeks of history a forecast brings. */
export const HISTORY_WEEKS_MAX = 26;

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

/** Errors of the moving average (the baseline) over the backtest weeks of a series. */
export interface BaselineErrors {
  wape: number | null;
  /** Null when every week was skipped. */
  mape: number | null;
  mapeSkippedWeeks: number;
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
  /** What really happened in the last weeks the model was trained with, the oldest first. Absent in an older service: no history is drawn. */
  history?: WeekUnits[];
  /** To compare with `mape` and `wape`. Null when the method IS the moving average or there is no backtest; absent in an older service. */
  baseline?: BaselineErrors | null;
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

const LOCAL_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

/** The instant of a local date at 00:00Z (only to count days); NaN when it is not a real yyyy-mm-dd date. */
function dayOf(date: string): number {
  if (!LOCAL_DATE.test(date)) return Number.NaN;
  const time = Date.parse(`${date}T00:00:00Z`);
  // 2026-02-30 parses as 2 March in some engines: a date that does not say itself back is not one.
  return Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== date ? Number.NaN : time;
}

/** Days a period covers, both ends included; 0 when `to` is before `from`, NaN when either is not a date. */
export function periodDays(from: string, to: string): number {
  const days = (dayOf(to) - dayOf(from)) / DAY_MS + 1;
  return Number.isNaN(days) ? Number.NaN : Math.max(0, days);
}

export interface DashboardQuery {
  /** First local date, included. Absent: 29 days before `to`. */
  from?: string;
  /** Last local date, included. Absent: today. */
  to?: string;
  /** Only this donation point. */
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

/** `path` with the parameters that are set, in the order given; an empty one is not sent. */
function withQuery(path: string, values: Record<string, string | number | undefined>): `/${string}` {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(values)) if (value !== undefined && value !== '') query.set(name, String(value));
  const text = query.toString();
  return `${BASE}${path}${text && `?${text}`}`;
}

/** The dates the service would refuse are refused here: nothing leaves the device for them. */
function checkPeriod(from: string | undefined, to: string | undefined): void {
  for (const date of [from, to]) if (date !== undefined && Number.isNaN(dayOf(date))) throw new RangeError('A date must be yyyy-mm-dd');
  if (from === undefined || to === undefined) return;
  const days = periodDays(from, to);
  if (days < 1 || days > ANALYTICS_DAYS_MAX) throw new RangeError(`A period covers 1 to ${ANALYTICS_DAYS_MAX} days`);
}

/** The indicators of a period: without dates, the last 30 days; without a point, the whole network. */
export function getDashboard(api: ApiClient, { from, to, pointId, dataset }: DashboardQuery = {}, signal?: AbortSignal): Promise<ApiResponse<Dashboard>> {
  checkPeriod(from, to);
  return api.request(withQuery('/dashboard', { from, to, pointId, dataset }), { signal });
}

/** The units that will probably expire before they are used. Not for recruitment (`EXPIRY_RISK_ROLES`). */
export function getExpiryRisk(api: ApiClient, dataset?: Dataset, signal?: AbortSignal): Promise<ApiResponse<ExpiryRisk>> {
  return api.request(withQuery('/expiry-risk', { dataset }), { signal });
}

/** The forecast of the weekly demand: one item per blood type and component. */
export function listForecasts(api: ApiClient, { bloodType, component, dataset }: ForecastQuery = {}, signal?: AbortSignal): Promise<ApiResponse<ForecastList>> {
  return api.request(withQuery('/forecasts', { bloodType, component, dataset }), { signal });
}

/** The versions of the model, the newest first. */
export function listModels(api: ApiClient, { dataset, page = 0, size = MODEL_PAGE_SIZE }: ModelQuery = {}, signal?: AbortSignal): Promise<ApiResponse<ModelPage>> {
  if (!Number.isInteger(page) || page < 0 || page > MODEL_PAGE_MAX) throw new RangeError(`The page must be an integer from 0 to ${MODEL_PAGE_MAX}`);
  if (!Number.isInteger(size) || size < 1 || size > MODEL_PAGE_SIZE_MAX) throw new RangeError(`The size must be an integer from 1 to ${MODEL_PAGE_SIZE_MAX}`);
  return api.request(withQuery('/models', { dataset, page, size }), { signal });
}

/** One training run: read it again until it is SUCCEEDED or FAILED. Administrator only. */
export function getTrainingRun(api: ApiClient, id: string, signal?: AbortSignal): Promise<ApiResponse<TrainingRun>> {
  if (id === '') throw new RangeError('A run is required');
  return api.request(`${BASE}/models/runs/${encodeURIComponent(id)}`, { signal });
}

/** Asks to train the forecast again (202, QUEUED). `key`: one per intent, the same on every retry of it. Administrator only. */
export function trainModels(api: ApiClient, dataset: Dataset, key: string): Promise<ApiResponse<TrainingRun>> {
  if (!isIdempotencyKey(key)) throw new RangeError('The Idempotency-Key is not valid');
  return api.request(`${BASE}/models/train`, { method: 'POST', body: { dataset }, headers: { 'Idempotency-Key': key } });
}

/** The figures of the dashboard of a period as a CSV or a PDF file. */
export function downloadReport(api: ApiClient, { format, from, to, dataset }: ReportQuery): Promise<ApiFile> {
  if (!(REPORT_FORMATS as readonly string[]).includes(format)) throw new RangeError('The format must be csv or pdf');
  if (!from || !to) throw new RangeError('A report needs both dates');
  checkPeriod(from, to);
  return api.download(withQuery('/reports', { format, from, to, dataset }), { fallbackFileName: `yawar-indicadores-${from}-${to}.${format}` });
}
