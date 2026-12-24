/* eslint-disable @typescript-eslint/no-unused-vars -- skeleton: the next commit fills it */
/** The geometry of a chart of weeks, as pure functions. */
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
  y: number;
  forecast: boolean;
}

export interface WeekChartModel {
  width: number;
  height: number;
  plot: { left: number; right: number; top: number; bottom: number };
  yTicks: Array<{ value: number; y: number; label: string }>;
  xTicks: Array<{ index: number; x: number; label: string }>;
  solid: string[];
  dashed: string[];
  band: string | null;
  lone: WeekMark[];
  marks: WeekMark[];
}

export function buildWeekChart({ points: _points, width, height }: { points: readonly WeekChartPoint[]; width: number; height: number }): WeekChartModel {
  return { width, height, plot: { left: 0, right: 0, top: 0, bottom: 0 }, yTicks: [], xTicks: [{ index: -1, x: 0, label: '' }], solid: ['-'], dashed: ['-'], band: '-', lone: [], marks: [] };
}

export function nearestWeek(_marks: ReadonlyArray<Pick<WeekMark, 'x'>>, _x: number): number {
  return -2;
}
