import { describe, expect, it } from 'vitest';
import { addDays, mondayOf, summarize, valueAxis, weekOfInstant, weekSeries, weeksOfPeriod } from './analyticsSeries';
import { DASHBOARD, DASHBOARD_EMPTY } from './testing/analyticsFixtures';

describe('the weeks of Ecuador', () => {
  it.each([
    ['2027-01-11', '2027-01-11'],
    ['2027-01-12', '2027-01-11'],
    ['2027-01-17', '2027-01-11'],
    ['2027-01-18', '2027-01-18'],
    // Across a month and a year.
    ['2027-01-01', '2026-12-28'],
    ['2028-03-01', '2028-02-28'],
  ])('%s belongs to the week of Monday %s', (date, monday) => {
    expect(mondayOf(date)).toBe(monday);
  });

  it('gives nothing for what is not a date', () => {
    expect(mondayOf('2027-02-30')).toBe('');
    expect(mondayOf('lunes')).toBe('');
    expect(addDays('nada', 1)).toBe('');
  });

  it('moves a date by days without leaving the calendar', () => {
    expect(addDays('2027-01-11', 6)).toBe('2027-01-17');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(addDays('2028-02-28', 2)).toBe('2028-03-01');
  });

  it('puts an instant in the week it has in America/Guayaquil, not in UTC', () => {
    // Monday 03:00Z is still Sunday 22:00 in Ecuador: the week before.
    expect(weekOfInstant('2027-01-11T03:00:00Z')).toBe('2027-01-04');
    expect(weekOfInstant('2027-01-11T05:00:00Z')).toBe('2027-01-11');
    expect(weekOfInstant(new Date('2027-01-18T04:59:59Z'))).toBe('2027-01-11');
  });

  it('lists every week that touches a period, the oldest first', () => {
    expect(weeksOfPeriod({ from: '2026-12-13', to: '2027-01-11' })).toEqual(['2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28', '2027-01-04', '2027-01-11']);
    expect(weeksOfPeriod({ from: '2027-01-13', to: '2027-01-13' })).toEqual(['2027-01-11']);
    expect(weeksOfPeriod({ from: '2027-01-13', to: '2027-01-12' })).toEqual([]);
    expect(weeksOfPeriod({ from: 'x', to: '2027-01-12' })).toEqual([]);
  });
});

describe('weekSeries', () => {
  const rows = (...values: Array<[string, number]>) => values.map(([weekStart, value]) => ({ weekStart, value }));

  it('keeps the weeks as they come when none is missing', () => {
    expect(weekSeries(DASHBOARD.donations.byWeek.map(({ weekStart, count }) => ({ weekStart, value: count })))).toEqual([
      { weekStart: '2026-12-07', value: 4 }, { weekStart: '2026-12-14', value: 8 }, { weekStart: '2026-12-21', value: 0 }, { weekStart: '2026-12-28', value: 7 },
      { weekStart: '2027-01-04', value: 9 }, { weekStart: '2027-01-11', value: 9 },
    ]);
  });

  it('leaves a gap where a week is missing: unknown, never zero', () => {
    expect(weekSeries(rows(['2026-12-07', 4], ['2026-12-28', 7]))).toEqual([
      { weekStart: '2026-12-07', value: 4 }, { weekStart: '2026-12-14', value: null }, { weekStart: '2026-12-21', value: null }, { weekStart: '2026-12-28', value: 7 },
    ]);
  });

  it('covers the weeks of a period, with gaps before the first and after the last row', () => {
    expect(weekSeries(rows(['2026-12-21', 3]), { from: '2026-12-13', to: '2026-12-29' })).toEqual([
      { weekStart: '2026-12-07', value: null }, { weekStart: '2026-12-14', value: null }, { weekStart: '2026-12-21', value: 3 }, { weekStart: '2026-12-28', value: null },
    ]);
  });

  it('sorts, keeps the last of a repeated week and drops what is not a week or not a count', () => {
    const untidy = [
      ...rows(['2027-01-04', 9], ['2026-12-28', 7], ['2027-01-04', 2], ['nada', 5], ['2027-01-11', Number.NaN], ['2027-01-11', -1], ['2027-01-11', Number.POSITIVE_INFINITY]),
      { weekStart: '2026-12-21', value: null as unknown as number },
    ];
    const before = JSON.stringify(untidy);

    expect(weekSeries(untidy)).toEqual([{ weekStart: '2026-12-28', value: 7 }, { weekStart: '2027-01-04', value: 2 }]);
    // Never mutates its argument.
    expect(JSON.stringify(untidy)).toBe(before);
  });

  it('files a row that is not a Monday under the Monday of its week', () => {
    expect(weekSeries(rows(['2027-01-06', 5]))).toEqual([{ weekStart: '2027-01-04', value: 5 }]);
  });

  it('is empty without rows and without a period, and all gaps with a period only', () => {
    expect(weekSeries([])).toEqual([]);
    expect(weekSeries([], { from: '2027-01-04', to: '2027-01-12' })).toEqual([{ weekStart: '2027-01-04', value: null }, { weekStart: '2027-01-11', value: null }]);
  });

  it('keeps one point as one point', () => {
    expect(weekSeries(rows(['2027-01-04', 9]))).toEqual([{ weekStart: '2027-01-04', value: 9 }]);
  });

  it('keeps the zeros of a period where nothing happened', () => {
    const series = weekSeries(DASHBOARD_EMPTY.donations.byWeek.map(({ weekStart, count }) => ({ weekStart, value: count })));

    expect(series).toHaveLength(6);
    expect(series.every(({ value }) => value === 0)).toBe(true);
  });
});

describe('valueAxis', () => {
  it.each([
    [[4, 8, 0, 7, 9, 9], 10, [0, 5, 10]],
    [[6, 10, 0, 9, 13, 10], 15, [0, 5, 10, 15]],
    [[52, 63, 58, 61, 70, 67], 80, [0, 20, 40, 60, 80]],
    [[3], 4, [0, 1, 2, 3, 4]],
    [[1], 1, [0, 1]],
    [[0.5, 2.2], 3, [0, 1, 2, 3]],
    [[412], 500, [0, 100, 200, 300, 400, 500]],
  ])('for %j the axis goes from 0 to %i with the ticks %j', (values, max, ticks) => {
    expect(valueAxis(values)).toEqual({ max, ticks });
  });

  it('always starts at zero and reaches the highest value', () => {
    for (const values of [[7], [99], [100], [101], [0.2], [1234]]) {
      const { max, ticks } = valueAxis(values);
      expect(ticks[0]).toBe(0);
      expect(ticks[ticks.length - 1]).toBe(max);
      expect(max).toBeGreaterThanOrEqual(values[0]);
      expect(ticks.length).toBeLessThanOrEqual(6);
    }
  });

  it.each([[[]], [[0, 0, 0]], [[null, null]], [[null, 0]]])('for %j, with nothing above zero, it still has room: 0 to 1', (values) => {
    expect(valueAxis(values)).toEqual({ max: 1, ticks: [0, 1] });
  });

  it('skips the gaps and whatever is not a finite count', () => {
    expect(valueAxis([null, 9, Number.NaN, null, 4, Number.POSITIVE_INFINITY, -3])).toEqual({ max: 10, ticks: [0, 5, 10] });
  });
});

describe('summarize', () => {
  it('adds up the known weeks and finds the highest, the lowest and the last', () => {
    expect(summarize(weekSeries(DASHBOARD.demand.byWeek.map(({ weekStart, units }) => ({ weekStart, value: units }))))).toEqual({
      weeks: 6, known: 6, total: 48,
      max: { weekStart: '2027-01-04', value: 13 }, min: { weekStart: '2026-12-21', value: 0 }, last: { weekStart: '2027-01-11', value: 10 },
    });
  });

  it('counts the gaps apart: they add nothing and are never the lowest', () => {
    expect(summarize([{ weekStart: '2026-12-07', value: 4 }, { weekStart: '2026-12-14', value: null }, { weekStart: '2026-12-21', value: 7 }, { weekStart: '2026-12-28', value: null }])).toEqual({
      weeks: 4, known: 2, total: 11, max: { weekStart: '2026-12-21', value: 7 }, min: { weekStart: '2026-12-07', value: 4 }, last: { weekStart: '2026-12-21', value: 7 },
    });
  });

  it('takes the first of the weeks that tie', () => {
    const summary = summarize([{ weekStart: '2027-01-04', value: 9 }, { weekStart: '2027-01-11', value: 9 }]);

    expect(summary?.max?.weekStart).toBe('2027-01-04');
    expect(summary?.min?.weekStart).toBe('2027-01-04');
  });

  it('summarizes one point, and a period of zeros', () => {
    expect(summarize([{ weekStart: '2027-01-04', value: 9 }])).toMatchObject({ weeks: 1, known: 1, total: 9, max: { value: 9 }, min: { value: 9 } });
    expect(summarize([{ weekStart: '2027-01-04', value: 0 }, { weekStart: '2027-01-11', value: 0 }])).toMatchObject({ weeks: 2, known: 2, total: 0, max: { value: 0 } });
  });

  it('has nothing to say without a known week', () => {
    expect(summarize([])).toEqual({ weeks: 0, known: 0, total: 0, max: null, min: null, last: null });
    expect(summarize([{ weekStart: '2027-01-04', value: null }])).toEqual({ weeks: 1, known: 0, total: 0, max: null, min: null, last: null });
  });
});
