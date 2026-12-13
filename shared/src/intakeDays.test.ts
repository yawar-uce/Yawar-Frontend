import { describe, expect, it } from 'vitest';
import { INTAKE_DAYS, intakeDays, shiftLocalDate } from './intakeDays';

const dates = (now: string) => intakeDays(now).map((day) => day.date);

describe('shiftLocalDate', () => {
  it.each([
    ['2026-12-14', 1, '2026-12-15'],
    ['2026-12-14', -1, '2026-12-13'],
    ['2026-12-31', 1, '2027-01-01'],
    ['2027-01-01', -1, '2026-12-31'],
    ['2028-02-28', 1, '2028-02-29'],
    ['2027-02-28', 1, '2027-03-01'],
    ['2026-12-14', 0, '2026-12-14'],
  ])('%s moved by %i is %s', (date, days, expected) => {
    expect(shiftLocalDate(date, days)).toBe(expected);
  });

  it('refuses text that is not a local date', () => {
    expect(() => shiftLocalDate('14/12/2026', 1)).toThrow(RangeError);
  });
});

describe('intakeDays', () => {
  it('gives yesterday, today and tomorrow in that order, with the keys the screen shows', () => {
    expect(intakeDays('2026-12-14T15:00:00Z')).toEqual([
      { key: 'yesterday', date: '2026-12-13' },
      { key: 'today', date: '2026-12-14' },
      { key: 'tomorrow', date: '2026-12-15' },
    ]);
    expect(intakeDays('2026-12-14T15:00:00Z').map((day) => day.key)).toEqual([...INTAKE_DAYS]);
  });

  it('counts the day in Ecuador (UTC-5), not in UTC: 03:30Z is still the evening of the day before', () => {
    expect(dates('2026-12-15T03:30:00Z')[1]).toBe('2026-12-14');
    expect(dates('2026-12-15T04:59:59Z')[1]).toBe('2026-12-14');
    expect(dates('2026-12-15T05:00:00Z')[1]).toBe('2026-12-15');
  });

  it('carries over the end of the year and of February', () => {
    expect(dates('2027-01-01T04:59:00Z')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01']);
    expect(dates('2028-02-29T12:00:00Z')).toEqual(['2028-02-28', '2028-02-29', '2028-03-01']);
  });

  it('accepts a Date and reads the clock when it is given nothing', () => {
    expect(dates('2026-12-14T15:00:00Z')).toEqual(intakeDays(new Date('2026-12-14T15:00:00Z')).map((day) => day.date));
    expect(intakeDays()).toHaveLength(3);
  });
});
