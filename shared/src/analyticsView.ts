/* eslint-disable @typescript-eslint/no-unused-vars -- skeleton: the next commit fills it */
import type { Forecast, Period, TrainingRun } from './analytics';
import type { WeekPoint } from './analyticsSeries';

/**
 * How the screens WRITE what ms-analytics answers, in Spanish. Presentation only: the service computes every figure. What is
 * not known is «Sin datos», never 0. Staff code: import it from `@yawar/shared/analyticsView`.
 */
export const NO_DATA = '';

export type PeriodError = 'missing' | 'invalid' | 'inverted' | 'future' | 'too-long';
export interface RunText {
  tone: 'info' | 'success' | 'warning' | 'danger';
  title: string;
  detail: string;
}

export const countText = (_value: number | null | undefined): string => '';
export const unitsNumberText = (_value: number): string => '';
export const percentText = (_fraction: number | null | undefined): string => '';
export const hoursText = (_hours: number | null | undefined): string => '';
export const campaignSumText = (_value: number, _masked: boolean): string => '';
export const datasetText = (_dataset: string): string => '';
export const seriesName = (_bloodType: string, _component: string): string => '';
export const dataSinceText = (_dataSince: string | null): string => '';
export const updatedAtText = (_updatedAt: string | null): string => '';
export const periodText = (_period: Period): string => '';
export const weekText = (_weekStart: string): string => '';
export const weekShortText = (_weekStart: string): string => '';
export const defaultPeriod = (_now: string | Date): Period => ({ from: '', to: '' });
export const periodError = (_period: Period, _today: string): PeriodError | null => 'missing';
export const periodErrorText = (_error: PeriodError): string => '';
export const seriesSummaryText = (_points: readonly WeekPoint[], _noun: { one: string; many: string }): string => '';
export const methodText = (_method: string | null): string => '';
export const METRIC_HELP = { mape: '', wape: '' };
export const mapeText = (_forecast: Pick<Forecast, 'mape' | 'mapeSkippedWeeks'>): { value: string; reason?: string } => ({ value: '' });
export const forecastNote = (_forecast: Pick<Forecast, 'status' | 'shortHistory' | 'weeksUsed'>): { kind: 'short' | 'insufficient'; text: string } | undefined => ({ kind: 'short', text: '' });
export const modelStatusText = (_status: string): string => '';
export const runText = (_run: TrainingRun): RunText => ({ tone: 'info', title: '', detail: '?' });
export const isRunOver = (_run: Pick<TrainingRun, 'status'>): boolean => false;
export const runPollDelayMs = (_attempt: number): number => 0;
