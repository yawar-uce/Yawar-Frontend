import { valueAxis } from '@yawar/shared/analyticsSeries';
import { countText, weekShortText } from '@yawar/shared/analyticsView';
import { linearScale } from './chartMath';

/**
 * The geometry of a chart of weeks (donations, demand, a forecast), as pure functions: WeekChart.tsx only draws what
 * `buildWeekChart` returns. The values start at zero; a week without data breaks the line and is never drawn as a zero; the weeks
 * of a forecast get their own path, joined to the last real week when it is the one before, and their interval is a band.
 */
export interface WeekChartPoint {
  /** The Monday of the week, YYYY-MM-DD. */
  weekStart: string;
  /** null: a week without data, which is not a zero. */
  value: number | null;
  /** The interval of a forecast. */
  low?: number;
  high?: number;
  /** A week that has not happened: drawn with its own stroke. */
  forecast?: boolean;
}

export interface WeekMark {
  index: number;
  weekStart: string;
  value: number | null;
  x: number;
  /** A week without data sits on the baseline: only the crosshair uses it. */
  y: number;
  forecast: boolean;
}

export interface WeekChartModel {
  width: number;
  height: number;
  plot: { left: number; right: number; top: number; bottom: number };
  yTicks: Array<{ value: number; y: number; label: string }>;
  xTicks: Array<{ index: number; x: number; label: string }>;
  /** The real weeks, one path per stretch without a gap. */
  solid: string[];
  /** The forecast. */
  dashed: string[];
  /** The interval of the forecast, closed. */
  band: string | null;
  /** Weeks with a value and no neighbour to draw a line to. */
  lone: WeekMark[];
  marks: WeekMark[];
}

export const WEEK_MARGIN = { left: 44, right: 16, top: 12, bottom: 28 } as const;
/** The room a label of the week axis needs, in px («28 dic»). */
const LABEL_ROOM = 56;

const round = (value: number) => Math.round(value * 10) / 10;
const path = (dots: ReadonlyArray<{ x: number; y: number }>) => dots.map(({ x, y }, index) => `${index === 0 ? 'M' : 'L'}${x} ${y}`).join(' ');

/** The stretches of consecutive marks that pass `wanted`. */
function runs(marks: readonly WeekMark[], wanted: (mark: WeekMark) => boolean): WeekMark[][] {
  const found: WeekMark[][] = [];
  for (const mark of marks) {
    if (!wanted(mark)) continue;
    const last = found[found.length - 1];
    if (last && last[last.length - 1].index === mark.index - 1) last.push(mark);
    else found.push([mark]);
  }
  return found;
}

export function buildWeekChart({ points, width, height }: { points: readonly WeekChartPoint[]; width: number; height: number }): WeekChartModel {
  const left = WEEK_MARGIN.left;
  const top = WEEK_MARGIN.top;
  const plot = { left, right: Math.max(left, width - WEEK_MARGIN.right), top, bottom: Math.max(top, height - WEEK_MARGIN.bottom) };
  const axis = valueAxis(points.flatMap(({ value, high }) => [value, high ?? null]));
  const toY = linearScale([0, axis.max], [plot.bottom, plot.top]);
  const toX = linearScale([0, Math.max(points.length - 1, 0)], [plot.left, plot.right]);
  const y = (value: number) => round(toY(value));

  const marks = points.map(({ weekStart, value, forecast = false }, index): WeekMark => ({ index, weekStart, value, x: round(toX(index)), y: value === null ? plot.bottom : y(value), forecast }));
  const real = runs(marks, (mark) => mark.value !== null && !mark.forecast);
  // The forecast starts at the last real week when that is the week before: otherwise the history ended earlier, and nothing joins them.
  const ahead = runs(marks, (mark) => mark.value !== null && mark.forecast).map((run) => {
    const before = marks[run[0].index - 1];
    return before && before.value !== null && !before.forecast ? [before, ...run] : run;
  });
  const banded = points.flatMap(({ low, high, forecast }, index) => (forecast && low !== undefined && high !== undefined ? [{ x: marks[index].x, low: y(low), high: y(high) }] : []));

  const step = Math.ceil(points.length / Math.max(1, Math.floor((plot.right - plot.left) / LABEL_ROOM)));
  return {
    width,
    height,
    plot,
    yTicks: axis.ticks.map((value) => ({ value, y: y(value), label: countText(value) })),
    xTicks: marks.filter(({ index }) => index % step === 0).map(({ index, x, weekStart }) => ({ index, x, label: weekShortText(weekStart) })),
    solid: real.filter((run) => run.length > 1).map(path),
    dashed: ahead.filter((run) => run.length > 1).map(path),
    band: banded.length > 1 ? `${path(banded.map(({ x, low }) => ({ x, y: low })))} ${path([...banded].reverse().map(({ x, high }) => ({ x, y: high }))).replace('M', 'L')} Z` : null,
    lone: [...real, ...ahead].filter((run) => run.length === 1).map(([mark]) => mark),
    marks,
  };
}

/** The index of the week closest to the horizontal position `x`; -1 without weeks. */
export function nearestWeek(marks: ReadonlyArray<Pick<WeekMark, 'x'>>, x: number): number {
  let best = -1;
  marks.forEach((mark, index) => {
    if (best < 0 || Math.abs(mark.x - x) < Math.abs(marks[best].x - x)) best = index;
  });
  return best;
}
