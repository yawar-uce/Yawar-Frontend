import { addDays } from '@yawar/shared/analyticsSeries';
import { weekShortText } from '@yawar/shared/analyticsView';
import { describe, expect, it } from 'vitest';
import { buildWeekChart, nearestWeek, type WeekChartPoint } from './weekChartMath';

// 344 × 228 px leaves a plot of 284 × 188 px: from x 44 to 328 and from y 12 (top) to 200 (zero).
const SIZE = { width: 344, height: 228 };
const FIRST = '2026-12-07';
const weeks = (values: ReadonlyArray<number | null>): WeekChartPoint[] => values.map((value, index) => ({ weekStart: addDays(FIRST, 7 * index), value }));
const build = (points: readonly WeekChartPoint[], size = SIZE) => buildWeekChart({ points, ...size });

describe('buildWeekChart', () => {
  it('spreads the weeks over the width and the values from zero up to a round top', () => {
    const model = build(weeks([0, 5, 10, null, 20]));

    expect(model.plot).toEqual({ left: 44, right: 328, top: 12, bottom: 200 });
    expect(model.marks.map(({ x }) => x)).toEqual([44, 115, 186, 257, 328]);
    expect(model.marks.map(({ y }) => y)).toEqual([200, 153, 106, 200, 12]);
    expect(model.yTicks).toEqual([
      { value: 0, y: 200, label: '0' },
      { value: 5, y: 153, label: '5' },
      { value: 10, y: 106, label: '10' },
      { value: 15, y: 59, label: '15' },
      { value: 20, y: 12, label: '20' },
    ]);
  });

  it('breaks the line at a week without data and draws a week alone as a dot: a gap is never a zero', () => {
    const model = build(weeks([0, 5, 10, null, 20]));

    expect(model.solid).toEqual(['M44 200 L115 153 L186 106']);
    expect(model.lone.map(({ index }) => index)).toEqual([4]);
    expect(model.marks.map(({ value }) => value)).toEqual([0, 5, 10, null, 20]);
    expect(model.dashed).toEqual([]);
    expect(model.band).toBeNull();
  });

  it('puts a single week in the middle, as a dot', () => {
    const model = build(weeks([7]));

    expect(model.marks.map(({ x }) => x)).toEqual([186]);
    expect(model.lone.map(({ index }) => index)).toEqual([0]);
    expect(model.solid).toEqual([]);
  });

  it('keeps an axis when there is nothing to draw, and when everything is zero', () => {
    const none = build([]);
    const zeros = build(weeks([0, 0, 0]));

    expect([none.marks, none.solid, none.xTicks]).toEqual([[], [], []]);
    expect(none.yTicks.map(({ value, y }) => [value, y])).toEqual([[0, 200], [1, 12]]);
    expect(zeros.yTicks.map(({ value }) => value)).toEqual([0, 1]);
    expect(zeros.solid).toEqual(['M44 200 L186 200 L328 200']);
  });

  it('draws the forecast as its own stroke from the last real week, with its interval as a band', () => {
    const model = build([
      { weekStart: '2026-12-07', value: 10 },
      { weekStart: '2026-12-14', value: 20 },
      { weekStart: '2026-12-21', value: 20, low: 10, high: 30, forecast: true },
      { weekStart: '2026-12-28', value: 30, low: 20, high: 40, forecast: true },
    ]);

    // The top of the axis covers the interval, not only the values.
    expect(model.yTicks.map(({ value }) => value)).toEqual([0, 10, 20, 30, 40]);
    expect(model.solid).toEqual(['M44 153 L138.7 106']);
    expect(model.dashed).toEqual(['M138.7 106 L233.3 106 L328 59']);
    expect(model.band).toBe('M233.3 153 L328 106 L328 12 L233.3 59 Z');
    expect(model.marks.map(({ forecast }) => forecast)).toEqual([false, false, true, true]);
  });

  it('does not join the forecast to a history that ends before it', () => {
    const model = build([
      { weekStart: '2026-12-07', value: 10 },
      { weekStart: '2026-12-14', value: null },
      { weekStart: '2026-12-21', value: 20, low: 10, high: 30, forecast: true },
      { weekStart: '2026-12-28', value: 30, low: 20, high: 40, forecast: true },
    ]);

    expect(model.solid).toEqual([]);
    expect(model.lone.map(({ index }) => index)).toEqual([0]);
    expect(model.dashed).toEqual(['M233.3 106 L328 59']);
  });

  it('labels as many weeks as fit, always the first', () => {
    const few = build(weeks([1, 2, 3, 4, 5]));
    const many = build(weeks(Array.from({ length: 26 }, (_, index) => index)));

    expect(few.xTicks).toEqual([0, 1, 2, 3, 4].map((index) => ({ index, x: 44 + 71 * index, label: weekShortText(addDays(FIRST, 7 * index)) })));
    expect(many.xTicks.map(({ index }) => index)).toEqual([0, 6, 12, 18, 24]);
    expect(build(weeks([1, 2, 3, 4, 5]), { width: 200, height: 228 }).xTicks.map(({ index }) => index)).toEqual([0, 3]);
  });

  it('never draws outside a container that is too narrow', () => {
    const model = build(weeks([1, 2]), { width: 0, height: 0 });

    expect(model.marks.map(({ x }) => x)).toEqual([44, 44]);
    expect(model.marks.every(({ y }) => Number.isFinite(y))).toBe(true);
  });
});

describe('nearestWeek', () => {
  it('finds the week under the pointer, a week without data too', () => {
    const { marks } = build(weeks([0, 5, 10, null, 20]));

    expect([0, 79, 80, 250, 999].map((x) => nearestWeek(marks, x))).toEqual([0, 0, 1, 3, 4]);
    expect(nearestWeek([], 10)).toBe(-1);
  });
});
