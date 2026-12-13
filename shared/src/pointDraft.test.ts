import { describe, expect, it, vi } from 'vitest';
import {
  draftToCreateRequest,
  draftToUpdateRequest,
  isLocalDate,
  isPointValid,
  parseClockTime,
  parseDecimal,
  parseWholeNumber,
  POINT_LIMITS,
  toApiTime,
  validatePoint,
  validateSchedules,
  validateWindow,
  type PointDraft,
  type ScheduleWindowDraft,
} from './pointDraft';

const TODAY = '2026-12-11';

const window = (changes: Partial<ScheduleWindowDraft> = {}): ScheduleWindowDraft => ({
  dayOfWeek: 'MONDAY',
  opens: '08:00',
  closes: '12:00',
  slotMinutes: 30,
  capacity: 4,
  ...changes,
});

const draft = (changes: Partial<PointDraft> = {}): PointDraft => ({
  name: 'Cruz Roja Quito',
  address: 'Av. Colombia y Elia Liut, Quito',
  lat: -0.2102,
  lon: -78.5043,
  type: 'FIXED',
  validFrom: '',
  validTo: '',
  schedules: [window()],
  ...changes,
});

describe('parseClockTime', () => {
  it.each([
    ['00:00', 0],
    ['08:30', 8 * 3600 + 30 * 60],
    ['23:59:59', 86399],
    [' 09:15 ', 9 * 3600 + 15 * 60],
    ['8:00', 8 * 3600],
  ])('reads %s', (text, seconds) => {
    expect(parseClockTime(text)).toBe(seconds);
  });

  it.each(['', '008:00', '24:00', '12:60', '12:00:60', '12-00', 'noon', '12:00 PM'])('rejects %j', (text) => {
    expect(parseClockTime(text)).toBeUndefined();
  });
});

describe('isLocalDate', () => {
  it.each(['2026-12-14', '2028-02-29'])('accepts %s', (text) => expect(isLocalDate(text)).toBe(true));
  it.each(['', '2026-02-30', '2026-13-01', '14/12/2026', '2026-1-1', '2027-02-29'])('rejects %j', (text) =>
    expect(isLocalDate(text)).toBe(false),
  );
});

describe('validateWindow', () => {
  it('accepts a window that is a whole number of slots', () => {
    expect(validateWindow(window())).toEqual([]);
    expect(validateWindow(window({ opens: '08:00:00', closes: '08:05:00', slotMinutes: 5 }))).toEqual([]);
  });

  it('requires opens and closes to be times of the day', () => {
    expect(validateWindow(window({ opens: '' }))).toEqual(['opens-invalid']);
    expect(validateWindow(window({ closes: '25:00' }))).toEqual(['closes-invalid']);
  });

  it('requires closing after opening, not at the same time and not before', () => {
    expect(validateWindow(window({ opens: '12:00', closes: '12:00' }))).toEqual(['closes-not-after-opens']);
    expect(validateWindow(window({ opens: '12:00', closes: '08:00' }))).toEqual(['closes-not-after-opens']);
  });

  it('requires the window to be a multiple of the slot', () => {
    expect(validateWindow(window({ opens: '08:00', closes: '12:10' }))).toEqual(['window-not-multiple-of-slot']);
    expect(validateWindow(window({ closes: '08:30:30' }))).toEqual(['window-not-multiple-of-slot']);
    expect(validateWindow(window({ closes: '10:00', slotMinutes: 45 }))).toEqual(['window-not-multiple-of-slot']);
  });

  it('keeps the slot minutes between 5 and 240 and a whole number', () => {
    expect(validateWindow(window({ slotMinutes: 4 }))).toEqual(['slot-minutes-out-of-range']);
    expect(validateWindow(window({ slotMinutes: 241 }))).toEqual(['slot-minutes-out-of-range']);
    expect(validateWindow(window({ slotMinutes: 7.5 }))).toEqual(['slot-minutes-out-of-range']);
    expect(validateWindow(window({ slotMinutes: undefined }))).toEqual(['slot-minutes-out-of-range']);
    expect(validateWindow(window({ opens: '08:00', closes: '12:00', slotMinutes: 240 }))).toEqual([]);
    expect(validateWindow(window({ opens: '08:00', closes: '08:05', slotMinutes: 5 }))).toEqual([]);
  });

  it('keeps the capacity between 1 and 500 and a whole number', () => {
    expect(validateWindow(window({ capacity: 0 }))).toEqual(['capacity-out-of-range']);
    expect(validateWindow(window({ capacity: 501 }))).toEqual(['capacity-out-of-range']);
    expect(validateWindow(window({ capacity: 2.5 }))).toEqual(['capacity-out-of-range']);
    expect(validateWindow(window({ capacity: undefined }))).toEqual(['capacity-out-of-range']);
    expect(validateWindow(window({ capacity: Number.NaN }))).toEqual(['capacity-out-of-range']);
    expect(validateWindow(window({ capacity: 1 }))).toEqual([]);
    expect(validateWindow(window({ capacity: 500 }))).toEqual([]);
  });

  it('does not report a multiple when the times or the slot are already wrong', () => {
    expect(validateWindow(window({ closes: '', slotMinutes: 7 }))).toEqual(['closes-invalid']);
    expect(validateWindow(window({ opens: '12:00', closes: '08:00', slotMinutes: 7 }))).toEqual(['closes-not-after-opens']);
  });

  it('lists every issue of a row at once', () => {
    expect(validateWindow(window({ opens: '', closes: '', slotMinutes: 1, capacity: 0 }))).toEqual([
      'opens-invalid',
      'closes-invalid',
      'slot-minutes-out-of-range',
      'capacity-out-of-range',
    ]);
  });
});

describe('validateSchedules', () => {
  it('reports a point without windows as no-windows, and accepts several windows on one day that do not overlap', () => {
    expect(validateSchedules([])).toMatchObject({ windows: [], noWindows: true, tooMany: false });
    const result = validateSchedules([
      window({ opens: '08:00', closes: '12:00' }),
      window({ opens: '14:00', closes: '18:00' }),
    ]);

    expect(result.windows).toEqual([[], []]);
    expect(result.tooMany).toBe(false);
    expect(result.noWindows).toBe(false);
  });

  it('lets two windows of a day touch, and the same hours on different days', () => {
    const touching = validateSchedules([window({ closes: '12:00' }), window({ opens: '12:00', closes: '16:00' })]);
    const otherDay = validateSchedules([window(), window({ dayOfWeek: 'TUESDAY' })]);

    expect(touching.windows).toEqual([[], []]);
    expect(otherDay.windows).toEqual([[], []]);
  });

  it('flags both windows of an overlap, with the other one named', () => {
    const result = validateSchedules([
      window({ opens: '08:00', closes: '12:00' }),
      window({ dayOfWeek: 'FRIDAY' }),
      window({ opens: '11:00', closes: '15:00' }),
    ]);

    expect(result.windows[0]).toEqual(['overlaps-another-window']);
    expect(result.windows[1]).toEqual([]);
    expect(result.windows[2]).toEqual(['overlaps-another-window']);
    expect(result.overlapsWith).toEqual([2, undefined, 0]);
  });

  it('finds a window inside another one', () => {
    const result = validateSchedules([window({ opens: '08:00', closes: '16:00' }), window({ opens: '09:00', closes: '10:00' })]);

    expect(result.overlapsWith).toEqual([1, 0]);
  });

  it('keeps the first overlap when a window overlaps several, and reports it once', () => {
    const result = validateSchedules([
      window({ opens: '08:00', closes: '16:00' }),
      window({ opens: '09:00', closes: '10:00' }),
      window({ opens: '10:00', closes: '12:00' }),
    ]);

    expect(result.overlapsWith).toEqual([1, 0, 0]);
    expect(result.windows[0]).toEqual(['overlaps-another-window']);
  });

  it('does not compare a window whose times are not usable', () => {
    const result = validateSchedules([window({ opens: '' }), window()]);

    expect(result.windows).toEqual([['opens-invalid'], []]);
    expect(result.overlapsWith).toEqual([undefined, undefined]);
  });

  it('allows 28 windows and flags 29', () => {
    const many = (count: number) =>
      Array.from({ length: count }, (_, index) =>
        window({ opens: `${String(Math.floor(index / 2) + 6).padStart(2, '0')}:${index % 2 === 0 ? '00' : '30'}`, closes: `${String(Math.floor(index / 2) + 6).padStart(2, '0')}:${index % 2 === 0 ? '30' : '59'}`, slotMinutes: 5 }),
      );

    expect(POINT_LIMITS.maxWindows).toBe(28);
    expect(validateSchedules(many(28)).tooMany).toBe(false);
    expect(validateSchedules(many(29)).tooMany).toBe(true);
  });
});

describe('validatePoint', () => {
  it('accepts a complete fixed point', () => {
    const result = validatePoint(draft(), TODAY);

    expect(isPointValid(result)).toBe(true);
    expect(Object.keys(result)).toEqual(['schedules']);
  });

  it('refuses a point without any window: the service rejects it (no-windows)', () => {
    const result = validatePoint(draft({ schedules: [] }), TODAY);

    expect(result.schedules.noWindows).toBe(true);
    expect(isPointValid(result)).toBe(false);
  });

  it('keeps slotMinutes and capacity required in every window', () => {
    expect(validateWindow(window({ slotMinutes: undefined, capacity: undefined }))).toEqual([
      'slot-minutes-out-of-range',
      'capacity-out-of-range',
    ]);
  });

  it('requires a name and an address, trimmed, of at most 120 and 250 characters', () => {
    expect(validatePoint(draft({ name: '   ', address: '' }), TODAY)).toMatchObject({ name: 'required', address: 'required' });
    expect(validatePoint(draft({ name: 'a'.repeat(120), address: 'b'.repeat(250) }), TODAY)).toEqual({ schedules: expect.anything() });
    expect(validatePoint(draft({ name: 'a'.repeat(121), address: 'b'.repeat(251) }), TODAY)).toMatchObject({
      name: 'too-long',
      address: 'too-long',
    });
    // Spaces around the text are not sent, so they do not count.
    expect(validatePoint(draft({ name: ` ${'a'.repeat(120)} ` }), TODAY).name).toBeUndefined();
  });

  it('requires latitude and longitude to be numbers inside their ranges', () => {
    expect(validatePoint(draft({ lat: Number.NaN, lon: Number.NaN }), TODAY)).toMatchObject({ lat: 'not-a-number', lon: 'not-a-number' });
    expect(validatePoint(draft({ lat: Number.POSITIVE_INFINITY }), TODAY).lat).toBe('not-a-number');
    expect(validatePoint(draft({ lat: 90.1, lon: -180.1 }), TODAY)).toMatchObject({ lat: 'out-of-range', lon: 'out-of-range' });
    expect(validatePoint(draft({ lat: -90, lon: 180 }), TODAY)).toEqual({ schedules: expect.anything() });
    expect(validatePoint(draft({ lat: -91, lon: 181 }), TODAY)).toMatchObject({ lat: 'out-of-range', lon: 'out-of-range' });
  });

  it('ignores the validity dates of a fixed point', () => {
    expect(validatePoint(draft({ validFrom: 'garbage', validTo: '2001-01-01' }), TODAY)).toEqual({ schedules: expect.anything() });
  });

  describe('a temporary point', () => {
    const temporary = (changes: Partial<PointDraft> = {}) =>
      draft({ type: 'TEMPORARY', validFrom: '2026-12-14', validTo: '2026-12-18', ...changes });

    it('accepts dates in order, from today on, also the same day', () => {
      expect(isPointValid(validatePoint(temporary(), TODAY))).toBe(true);
      expect(isPointValid(validatePoint(temporary({ validFrom: '2026-12-14', validTo: '2026-12-14' }), TODAY))).toBe(true);
      expect(isPointValid(validatePoint(temporary({ validFrom: TODAY, validTo: TODAY }), TODAY))).toBe(true);
    });

    it('requires both dates', () => {
      expect(validatePoint(temporary({ validFrom: '', validTo: ' ' }), TODAY)).toMatchObject({ validFrom: 'required', validTo: 'required' });
    });

    it('requires real dates', () => {
      expect(validatePoint(temporary({ validFrom: '2026-02-30', validTo: '18/12/2026' }), TODAY)).toMatchObject({
        validFrom: 'invalid-date',
        validTo: 'invalid-date',
      });
    });

    it('requires validTo not before validFrom', () => {
      expect(validatePoint(temporary({ validFrom: '2026-12-18', validTo: '2026-12-14' }), TODAY).validTo).toBe('valid-to-before-valid-from');
    });

    it('requires validTo not before today in Ecuador', () => {
      expect(validatePoint(temporary({ validFrom: '2026-12-01', validTo: '2026-12-10' }), TODAY).validTo).toBe('valid-to-in-the-past');
      expect(validatePoint(temporary({ validFrom: '2026-12-01', validTo: TODAY }), TODAY).validTo).toBeUndefined();
    });

    it('lets validFrom be in the past, as a drive that already started', () => {
      expect(validatePoint(temporary({ validFrom: '2026-12-01', validTo: '2026-12-18' }), TODAY).validFrom).toBeUndefined();
    });

    it('takes "today" from the Ecuador clock when none is given', () => {
      // 2026-12-11T03:00Z is still the 10th in Ecuador (UTC-5): a drive ending on the 10th is not in the past yet.
      vi.useFakeTimers({ now: new Date('2026-12-11T03:00:00Z') });
      try {
        expect(validatePoint(temporary({ validFrom: '2026-12-01', validTo: '2026-12-10' })).validTo).toBeUndefined();
        expect(validatePoint(temporary({ validFrom: '2026-12-01', validTo: '2026-12-09' })).validTo).toBe('valid-to-in-the-past');
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it('counts a window with an issue, or too many windows, as invalid', () => {
    expect(isPointValid(validatePoint(draft({ schedules: [window({ capacity: 0 })] }), TODAY))).toBe(false);
    expect(isPointValid(validatePoint(draft({ name: '' }), TODAY))).toBe(false);
    const tooMany = Array.from({ length: 29 }, () => window({ dayOfWeek: 'MONDAY', opens: '08:00', closes: '08:05', slotMinutes: 5 }));
    expect(validatePoint(draft({ schedules: tooMany }), TODAY).schedules.tooMany).toBe(true);
    expect(isPointValid(validatePoint(draft({ schedules: tooMany }), TODAY))).toBe(false);
  });
});

describe('parseWholeNumber and parseDecimal', () => {
  it.each([['12', 12], [' 7 ', 7], ['007', 7], ['0', 0]])('reads the integer %j', (text, value) => {
    expect(parseWholeNumber(text)).toBe(value);
  });

  it.each(['', ' ', '0x1E', '1e1', '1.5', '-3', '+3', '3,0', 'Infinity', '12abc'])('does not read %j as an integer', (text) => {
    expect(parseWholeNumber(text)).toBeUndefined();
  });

  it.each([['-0.2102', -0.2102], ['-0,2102', -0.2102], [' 78.5 ', 78.5], ['12', 12], ['0,5', 0.5]])('reads the decimal %j', (text, value) => {
    expect(parseDecimal(text)).toBe(value);
  });

  it.each(['', ' ', '0x1E', '1e1', '1E5', '.5', '5.', '+1', '1,2,3', '1.2.3', 'Infinity', 'NaN', '--1'])('does not read %j as a decimal', (text) => {
    expect(parseDecimal(text)).toBeNaN();
  });
});

describe('toApiTime', () => {
  it('adds the seconds the API returns and keeps a time that has them', () => {
    expect(toApiTime('08:00')).toBe('08:00:00');
    expect(toApiTime(' 08:00 ')).toBe('08:00:00');
    expect(toApiTime('08:00:30')).toBe('08:00:30');
    expect(toApiTime('8:05')).toBe('08:05:00');
  });
});

describe('the request bodies', () => {
  it('builds the POST body of a fixed point: trimmed text, no validity, times with seconds, local time untouched', () => {
    const request = draftToCreateRequest(draft({ name: '  Cruz Roja Quito ', validFrom: '2026-12-14', validTo: '2026-12-18' }));

    expect(request).toEqual({
      name: 'Cruz Roja Quito',
      address: 'Av. Colombia y Elia Liut, Quito',
      lat: -0.2102,
      lon: -78.5043,
      type: 'FIXED',
      schedules: [{ dayOfWeek: 'MONDAY', opens: '08:00:00', closes: '12:00:00', slotMinutes: 30, capacity: 4 }],
    });
  });

  it('builds the POST body of a temporary point with its dates', () => {
    expect(draftToCreateRequest(draft({ type: 'TEMPORARY', validFrom: '2026-12-14', validTo: '2026-12-18' }))).toMatchObject({
      type: 'TEMPORARY',
      validFrom: '2026-12-14',
      validTo: '2026-12-18',
    });
  });

  it('builds the PUT body without the type, ACTIVE, with the dates of a temporary point only', () => {
    const fixed = draftToUpdateRequest(draft());
    const temporary = draftToUpdateRequest(draft({ type: 'TEMPORARY', validFrom: '2026-12-14', validTo: '2026-12-18' }));

    expect(Object.keys(fixed)).not.toContain('type');
    expect(Object.keys(fixed)).not.toContain('validFrom');
    expect(fixed).toMatchObject({ status: 'ACTIVE', name: 'Cruz Roja Quito' });
    expect(Object.keys(temporary)).not.toContain('type');
    expect(temporary).toMatchObject({ validFrom: '2026-12-14', validTo: '2026-12-18', status: 'ACTIVE' });
  });
});
