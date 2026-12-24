/* eslint-disable @typescript-eslint/no-unused-vars -- skeleton: the next commit fills it */
import type { Period } from './analytics';

/**
 * The weekly series of ms-analytics as pure functions: the weeks of Ecuador, a series with its gaps, the axis of its values and
 * its summary. No pixels here (the chart of the web has them) and no DOM. Staff code: `@yawar/shared/analyticsSeries`.
 */

/** One week of a series. `value` null is a gap: nothing is known of that week, which is not zero. */
export interface WeekPoint {
  /** Monday of the week (local date of Ecuador). */
  weekStart: string;
  value: number | null;
}

export interface ValueAxis {
  max: number;
  ticks: number[];
}

export interface SeriesSummary {
  weeks: number;
  known: number;
  total: number;
  max: WeekPoint | null;
  min: WeekPoint | null;
  last: WeekPoint | null;
}

export function addDays(_date: string, _days: number): string {
  return '?';
}

export function mondayOf(_date: string): string {
  return '?';
}

export function weekOfInstant(_instant: string | Date): string {
  return '?';
}

export function weeksOfPeriod(_period: Period): string[] {
  return ['?'];
}

export function weekSeries(_rows: ReadonlyArray<{ weekStart: string; value: number }>, _period?: Period): WeekPoint[] {
  return [{ weekStart: '?', value: -1 }];
}

export function valueAxis(_values: ReadonlyArray<number | null>): ValueAxis {
  return { max: -1, ticks: [] };
}

export function summarize(_points: readonly WeekPoint[]): SeriesSummary {
  return { weeks: -1, known: -1, total: -1, max: null, min: null, last: null };
}
