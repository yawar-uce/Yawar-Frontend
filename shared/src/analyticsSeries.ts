import type { Period } from './analytics';
import { ecuadorDayKey } from './guayaquilTime';

/**
 * The weekly series of ms-analytics as pure functions: the weeks of Ecuador, a series with its gaps, the axis of its values and
 * its summary. No pixels here (the chart of the web has them) and no DOM. Staff code: `@yawar/shared/analyticsSeries`.
 *
 * The dates are local dates of America/Guayaquil (yyyy-mm-dd) as the service gives them: they are moved as calendar days, in
 * UTC arithmetic, so the time zone of the device never shifts one.
 */

/** One week of a series. `value` null is a gap: nothing is known of that week, which is not zero. */
export interface WeekPoint {
  /** Monday of the week (local date of Ecuador). */
  weekStart: string;
  value: number | null;
}

/** The axis of the values: from 0 to `max`, with a label at each of `ticks`. */
export interface ValueAxis {
  max: number;
  ticks: number[];
}

export interface SeriesSummary {
  /** Weeks of the series, the gaps included. */
  weeks: number;
  /** Weeks with a value. */
  known: number;
  total: number;
  /** The first of the highest weeks; null without a known week. */
  max: WeekPoint | null;
  min: WeekPoint | null;
  last: WeekPoint | null;
}

const DAY_MS = 86_400_000;
const WEEK_DAYS = 7;

/** The instant of a local date at 00:00Z; NaN when it is not a real yyyy-mm-dd date. */
function dayOf(date: string): number {
  const time = /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(`${date}T00:00:00Z`) : Number.NaN;
  return Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== date ? Number.NaN : time;
}
const dateOf = (time: number) => new Date(time).toISOString().slice(0, 10);

/** `date` moved by `days` calendar days; '' when it is not a date. */
export function addDays(date: string, days: number): string {
  const time = dayOf(date);
  return Number.isNaN(time) ? '' : dateOf(time + days * DAY_MS);
}

/** The Monday of the week of a local date (weeks go from Monday to Sunday); '' when it is not a date. */
export function mondayOf(date: string): string {
  const time = dayOf(date);
  return Number.isNaN(time) ? '' : dateOf(time - ((new Date(time).getUTCDay() + 6) % WEEK_DAYS) * DAY_MS);
}

/** The Monday of the week an instant has in America/Guayaquil. */
export const weekOfInstant = (instant: string | Date): string => mondayOf(ecuadorDayKey(instant));

/** The Monday of every week that touches a period, the oldest first; none when the period is not one. */
export function weeksOfPeriod({ from, to }: Period): string[] {
  const weeks: string[] = [];
  const last = dayOf(to);
  // A period that ends before it starts has no week, even when both dates are of the same one.
  if (!(dayOf(from) <= last)) return weeks;
  for (let week = dayOf(mondayOf(from)); week <= last; week += WEEK_DAYS * DAY_MS) weeks.push(dateOf(week));
  return weeks;
}

/**
 * The rows of the service as a series without holes in its calendar: sorted, one point per week from the first to the last row
 * (or over every week of `period`), and a GAP (`value` null) for a week that has no row. A row whose week is not a date, or whose
 * value is not a count, is dropped; a week that comes twice keeps its last row. Never mutates its argument.
 */
export function weekSeries(rows: ReadonlyArray<{ weekStart: string; value: number }>, period?: Period): WeekPoint[] {
  const known = new Map<string, number>();
  for (const { weekStart, value } of rows) {
    const week = mondayOf(weekStart);
    if (week !== '' && typeof value === 'number' && Number.isFinite(value) && value >= 0) known.set(week, value);
  }
  const sorted = [...known.keys()].sort();
  const weeks = period ? weeksOfPeriod(period) : sorted.length > 0 ? weeksOfPeriod({ from: sorted[0], to: sorted[sorted.length - 1] }) : [];
  return weeks.map((weekStart) => ({ weekStart, value: known.get(weekStart) ?? null }));
}

/** A step of 1, 2 or 5 times a power of ten that is at least `rough`, and never under 1: the values are counts. */
function niceStep(rough: number): number {
  const power = 10 ** Math.floor(Math.log10(Math.max(rough, 1)));
  return [1, 2, 5, 10].map((factor) => factor * power).find((step) => step >= rough) ?? 10 * power;
}

/**
 * The axis of a series: from zero (a bar or an area must start there) to a round number at or above the highest value, with
 * round ticks. With nothing above zero it still has room (0 to 1), so a period of zeros draws a flat line and not a division
 * by zero. Gaps and anything that is not a finite count are skipped.
 */
export function valueAxis(values: ReadonlyArray<number | null>): ValueAxis {
  const highest = Math.max(0, ...values.filter((value): value is number => typeof value === 'number' && Number.isFinite(value)));
  if (highest === 0) return { max: 1, ticks: [0, 1] };
  const step = niceStep(highest / 4);
  const count = Math.ceil(highest / step);
  return { max: count * step, ticks: Array.from({ length: count + 1 }, (_, index) => index * step) };
}

/** What a series says in numbers; the gaps add nothing and are never the lowest week. */
export function summarize(points: readonly WeekPoint[]): SeriesSummary {
  const known = points.filter((point) => point.value !== null);
  const pick = (better: (candidate: number, best: number) => boolean) => known.reduce<WeekPoint | null>((best, point) => (best === null || better(point.value!, best.value!) ? point : best), null);
  return {
    weeks: points.length,
    known: known.length,
    total: known.reduce((sum, point) => sum + point.value!, 0),
    max: pick((candidate, best) => candidate > best),
    min: pick((candidate, best) => candidate < best),
    last: known[known.length - 1] ?? null,
  };
}
