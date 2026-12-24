/* eslint-disable @typescript-eslint/no-unused-vars -- skeleton: the next commit fills it */
import type { WeekChartPoint } from './weekChartMath';

export interface WeekChartProps {
  /** What the chart shows: names the figure, the keyboard group and the table. */
  title: string;
  /** The series in words. */
  summary: string;
  points: readonly WeekChartPoint[];
  /** What a value counts. */
  noun: { one: string; many: string };
  /** Height in px; the width is the one of the container. */
  height?: number;
}

export const WEEK_KEYS_HELP = '';

export function weekPointText(_point: WeekChartPoint, _noun: { one: string; many: string }): string {
  return '';
}

export function WeekChart(_props: WeekChartProps) {
  return (
    <figure>
      <div role="group">
        <span className="chart__hit" />
      </div>
      <p data-testid="chart-readout">-</p>
      <table />
    </figure>
  );
}
