import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ecuadorDayKey,
  formatEcuadorDay,
  formatEcuadorHour,
  formatLocalDate,
  groupSlotsByDay,
  scheduleTime,
  summarizeSchedule,
  weekdayName,
} from './guayaquilTime';
import type { PointSchedule } from './points';
import { POINT_FIXED } from './testing/appointmentsFixtures';

// The helpers format with an explicit time zone, so they must give the same answer whatever the device uses. The suite is
// also run as `TZ=UTC` and `TZ=Asia/Tokyo vitest run shared`; here the zone of the process is switched to prove it too.
describe.each(['UTC', 'Asia/Tokyo', 'America/Los_Angeles', 'America/Guayaquil'])('with the device in %s', (zone) => {
  beforeAll(() => {
    vi.stubEnv('TZ', zone);
  });
  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it('uses the Ecuador day and hour of an instant', () => {
    // 2026-12-19T00:00:00Z is 19:00 of Friday the 18th in Ecuador.
    expect(ecuadorDayKey('2026-12-19T00:00:00Z')).toBe('2026-12-18');
    expect(formatEcuadorDay('2026-12-19T00:00:00Z')).toBe('viernes 18 de diciembre');
    expect(formatEcuadorHour('2026-12-19T00:00:00Z')).toBe('19:00');
  });

  it('changes day at 05:00Z, not at 00:00Z', () => {
    expect(ecuadorDayKey('2026-12-15T04:59:59Z')).toBe('2026-12-14');
    expect(ecuadorDayKey('2026-12-15T05:00:00Z')).toBe('2026-12-15');
    expect(formatEcuadorHour('2026-12-15T05:00:00Z')).toBe('00:00');
    expect(formatEcuadorHour('2026-12-15T04:59:00Z')).toBe('23:59');
  });

  it('formats a local date without shifting it a day', () => {
    expect(formatLocalDate('2026-12-14')).toBe('14 de diciembre de 2026');
    expect(formatLocalDate('2027-01-01')).toBe('1 de enero de 2027');
  });

  it('groups the free slots of the fixture by Ecuador day', () => {
    const days = groupSlotsByDay(POINT_FIXED.freeSlots);

    expect(days.map((day) => [day.key, day.label, day.slots.map((slot) => formatEcuadorHour(slot.startsAt))])).toEqual([
      ['2026-12-14', 'lunes 14 de diciembre', ['08:00', '08:30']],
      ['2026-12-18', 'viernes 18 de diciembre', ['18:30', '19:00', '19:30']],
    ]);
  });
});

describe('formatEcuadorHour and formatEcuadorDay', () => {
  it('accepts a Date and writes 24-hour times with two digits', () => {
    expect(formatEcuadorHour(new Date('2026-12-14T13:05:00Z'))).toBe('08:05');
    expect(formatEcuadorDay(new Date('2026-12-14T13:05:00Z'))).toBe('lunes 14 de diciembre');
  });
});

describe('groupSlotsByDay', () => {
  it('sorts days and slots, whatever order they arrive in', () => {
    const slots = [
      { startsAt: '2026-12-16T14:00:00Z', n: 3 },
      { startsAt: '2026-12-14T14:00:00Z', n: 2 },
      { startsAt: '2026-12-14T13:00:00Z', n: 1 },
    ];

    const days = groupSlotsByDay(slots);

    expect(days.map((day) => day.slots.map((slot) => slot.n))).toEqual([[1, 2], [3]]);
  });

  it('keeps a slot at 23:30 and one at 00:00 local on different days, though both are one UTC day', () => {
    const days = groupSlotsByDay([{ startsAt: '2026-12-15T04:30:00Z' }, { startsAt: '2026-12-15T05:00:00Z' }]);

    expect(days.map((day) => day.key)).toEqual(['2026-12-14', '2026-12-15']);
  });

  it('gives no days for no slots and does not change its input', () => {
    const input = [{ startsAt: '2026-12-16T14:00:00Z' }, { startsAt: '2026-12-14T14:00:00Z' }];
    const copy = structuredClone(input);

    expect(groupSlotsByDay([])).toEqual([]);
    groupSlotsByDay(input);
    expect(input).toEqual(copy);
  });
});

describe('scheduleTime and weekdayName', () => {
  it.each([
    ['08:00:00', '08:00'],
    ['08:30', '08:30'],
    ['17:45:30', '17:45'],
    ['late', 'late'],
  ])('writes %s as %s', (time, expected) => {
    expect(scheduleTime(time)).toBe(expected);
  });

  it('names the days in Spanish, lower case', () => {
    expect(
      (['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'] as const).map(weekdayName),
    ).toEqual(['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']);
  });
});

describe('summarizeSchedule', () => {
  const window = (dayOfWeek: PointSchedule['dayOfWeek'], opens: string, closes: string): PointSchedule => ({
    dayOfWeek,
    opens,
    closes,
  });

  it('joins consecutive days with the same hours into a range and keeps the week order', () => {
    expect(summarizeSchedule(POINT_FIXED.schedules)).toEqual([
      { days: 'lunes a jueves', windows: ['08:00 a 12:00'] },
      { days: 'viernes', windows: ['08:00 a 12:00', '14:00 a 20:00'] },
      { days: 'sábado', windows: ['09:00 a 13:00'] },
    ]);
  });

  it('writes two days with "y" and splits days that are not consecutive', () => {
    const lines = summarizeSchedule([
      window('SUNDAY', '08:00:00', '10:00:00'),
      window('SATURDAY', '08:00:00', '10:00:00'),
      window('MONDAY', '08:00:00', '10:00:00'),
      window('WEDNESDAY', '08:00:00', '10:00:00'),
    ]);

    expect(lines).toEqual([
      { days: 'lunes', windows: ['08:00 a 10:00'] },
      { days: 'miércoles', windows: ['08:00 a 10:00'] },
      { days: 'sábado y domingo', windows: ['08:00 a 10:00'] },
    ]);
  });

  it('sorts the windows of a day by opening and accepts HH:mm', () => {
    expect(summarizeSchedule([window('TUESDAY', '14:00', '16:00'), window('TUESDAY', '08:00', '09:30')])).toEqual([
      { days: 'martes', windows: ['08:00 a 09:30', '14:00 a 16:00'] },
    ]);
  });

  it('gives nothing for an empty schedule', () => {
    expect(summarizeSchedule([])).toEqual([]);
  });
});
