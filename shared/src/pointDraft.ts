import { ecuadorDayKey } from './guayaquilTime';
import type { CreatePointRequest, DayOfWeek, PointSchedule, PointType, UpdatePointRequest } from './points';

/**
 * What staff type when they create or edit a donation point, and the rules the API enforces on it (CreatePointRequest,
 * UpdatePointRequest and PointSchedule of contracts/ms-appointments.openapi.yaml). The functions are pure so the web form,
 * the desktop and mobile apps, and the tests of the simulated API all apply the same rules. They return codes, never text:
 * each client words them in its own copy. The server is the authority: these checks only save a round trip.
 *
 * Import it from `@yawar/shared/pointDraft`, not from the barrel: only the staff forms need it, and keeping it out of
 * `@yawar/shared` keeps it out of the entry chunk every visitor downloads.
 */
export const POINT_LIMITS = {
  nameMaxLength: 120,
  addressMaxLength: 250,
  slotMinutes: { min: 5, max: 240 },
  capacity: { min: 1, max: 500 },
  /** Windows per point (the whole week). */
  maxWindows: 28,
  lat: { min: -90, max: 90 },
  lon: { min: -180, max: 180 },
} as const;

/** One weekly window as typed. Times are local Ecuador time ("HH:mm" or "HH:mm:ss"); a number left empty is NaN or undefined. */
export interface ScheduleWindowDraft {
  dayOfWeek: DayOfWeek;
  opens: string;
  closes: string;
  slotMinutes: number | undefined;
  capacity: number | undefined;
}

/** A point as typed. `lat` and `lon` are NaN while empty or not a number; the validity dates are '' for a FIXED point. */
export interface PointDraft {
  name: string;
  address: string;
  lat: number;
  lon: number;
  type: PointType;
  /** yyyy-mm-dd or ''. Only read for a TEMPORARY point. */
  validFrom: string;
  validTo: string;
  schedules: ScheduleWindowDraft[];
}

export type WindowIssue =
  | 'opens-invalid'
  | 'closes-invalid'
  | 'closes-not-after-opens'
  | 'slot-minutes-out-of-range'
  | 'window-not-multiple-of-slot'
  | 'capacity-out-of-range'
  | 'overlaps-another-window';

export type FieldIssue =
  | 'required'
  | 'too-long'
  | 'not-a-number'
  | 'out-of-range'
  | 'invalid-date'
  | 'valid-to-before-valid-from'
  | 'valid-to-in-the-past';

export interface ScheduleValidation {
  /** The issues of each window, in the order given; empty for a window that is fine. */
  windows: WindowIssue[][];
  /** For each window that overlaps another one of its day: the index of the first one it overlaps. */
  overlapsWith: (number | undefined)[];
  /** More than POINT_LIMITS.maxWindows windows. */
  tooMany: boolean;
  /** No window at all: the issue `no-windows`. The service rejects a point without schedules (see contracts/README.md). */
  noWindows: boolean;
}

export interface PointValidation {
  name?: FieldIssue;
  address?: FieldIssue;
  lat?: FieldIssue;
  lon?: FieldIssue;
  validFrom?: FieldIssue;
  validTo?: FieldIssue;
  schedules: ScheduleValidation;
}

/** Seconds since midnight of "HH:mm", "H:mm" or "HH:mm:ss"; undefined when it is not a time of the day. */
export function parseClockTime(text: string): number | undefined {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(text.trim());
  if (!match) return undefined;
  const [hours, minutes, seconds] = [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)];
  if (hours > 23 || minutes > 59 || seconds > 59) return undefined;
  return hours * 3600 + minutes * 60 + seconds;
}

/** True for a real calendar date written yyyy-mm-dd. */
export function isLocalDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const parsed = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === text;
}

const inRange = (value: number | undefined, { min, max }: { min: number; max: number }) =>
  value !== undefined && Number.isInteger(value) && value >= min && value <= max;

/** The issues of one window on its own (the overlap with the others is found by validateSchedules). */
export function validateWindow(window: ScheduleWindowDraft): WindowIssue[] {
  const issues: WindowIssue[] = [];
  const opens = parseClockTime(window.opens);
  const closes = parseClockTime(window.closes);
  if (opens === undefined) issues.push('opens-invalid');
  if (closes === undefined) issues.push('closes-invalid');
  const ordered = opens !== undefined && closes !== undefined;
  if (ordered && closes <= opens) issues.push('closes-not-after-opens');

  const slotOk = inRange(window.slotMinutes, POINT_LIMITS.slotMinutes);
  if (!slotOk) issues.push('slot-minutes-out-of-range');
  if (ordered && closes > opens && slotOk && (closes - opens) % ((window.slotMinutes as number) * 60) !== 0) {
    issues.push('window-not-multiple-of-slot');
  }
  if (!inRange(window.capacity, POINT_LIMITS.capacity)) issues.push('capacity-out-of-range');
  return issues;
}

/** The windows of a point: each one on its own, the overlaps between windows of the same day, and the count. */
export function validateSchedules(windows: readonly ScheduleWindowDraft[]): ScheduleValidation {
  const issues = windows.map(validateWindow);
  const overlapsWith: (number | undefined)[] = windows.map(() => undefined);

  const span = (window: ScheduleWindowDraft) => {
    const start = parseClockTime(window.opens);
    const end = parseClockTime(window.closes);
    return start !== undefined && end !== undefined && end > start ? { start, end } : undefined;
  };
  windows.forEach((first, i) => {
    windows.forEach((second, j) => {
      if (j <= i || first.dayOfWeek !== second.dayOfWeek) return;
      const a = span(first);
      const b = span(second);
      // Windows that only touch (one closes when the next opens) do not overlap.
      if (!a || !b || a.start >= b.end || b.start >= a.end) return;
      for (const [index, other] of [[i, j], [j, i]] as const) {
        overlapsWith[index] ??= other;
        if (!issues[index].includes('overlaps-another-window')) issues[index].push('overlaps-another-window');
      }
    });
  });

  return { windows: issues, overlapsWith, tooMany: windows.length > POINT_LIMITS.maxWindows, noWindows: windows.length === 0 };
}

function textIssue(value: string, maxLength: number): FieldIssue | undefined {
  const trimmed = value.trim();
  if (trimmed === '') return 'required';
  return trimmed.length > maxLength ? 'too-long' : undefined;
}

function coordinateIssue(value: number, range: { min: number; max: number }): FieldIssue | undefined {
  if (!Number.isFinite(value)) return 'not-a-number';
  return value < range.min || value > range.max ? 'out-of-range' : undefined;
}

/**
 * Every rule of the form. `today` is the Ecuador day (yyyy-mm-dd) a TEMPORARY point may not end before; it defaults to the
 * current one and is a parameter so the tests do not depend on the clock.
 */
export function validatePoint(draft: PointDraft, today: string = ecuadorDayKey(new Date())): PointValidation {
  const result: PointValidation = { schedules: validateSchedules(draft.schedules) };

  const name = textIssue(draft.name, POINT_LIMITS.nameMaxLength);
  const address = textIssue(draft.address, POINT_LIMITS.addressMaxLength);
  const lat = coordinateIssue(draft.lat, POINT_LIMITS.lat);
  const lon = coordinateIssue(draft.lon, POINT_LIMITS.lon);
  if (name) result.name = name;
  if (address) result.address = address;
  if (lat) result.lat = lat;
  if (lon) result.lon = lon;

  if (draft.type === 'TEMPORARY') {
    const from = draft.validFrom.trim();
    const to = draft.validTo.trim();
    if (from === '') result.validFrom = 'required';
    else if (!isLocalDate(from)) result.validFrom = 'invalid-date';
    if (to === '') result.validTo = 'required';
    else if (!isLocalDate(to)) result.validTo = 'invalid-date';
    else if (!result.validFrom && from > to) result.validTo = 'valid-to-before-valid-from';
    else if (to < today) result.validTo = 'valid-to-in-the-past';
  }
  return result;
}

/** True when nothing in the validation needs fixing. */
export function isPointValid(validation: PointValidation): boolean {
  const { schedules, ...fields } = validation;
  return (
    Object.values(fields).every((issue) => issue === undefined) &&
    !schedules.tooMany &&
    !schedules.noWindows &&
    schedules.windows.every((issues) => issues.length === 0)
  );
}

/**
 * "08:00" and "8:00" as "08:00:00"; a time that already has seconds keeps them ("08:00:30" stays). The time is local Ecuador
 * time and is never converted.
 */
export function toApiTime(time: string): string {
  const trimmed = time.trim();
  const match = /^(\d{1,2}):(\d{2})(:\d{2})?$/.exec(trimmed);
  return match ? `${match[1].padStart(2, '0')}:${match[2]}${match[3] ?? ':00'}` : trimmed;
}

/** A whole number typed as digits only ("12"); undefined for anything else ("", "1e1", "0x1E", "1.5", "-3", " "). */
export function parseWholeNumber(text: string): number | undefined {
  const trimmed = text.trim();
  return /^\d+$/.test(trimmed) ? Number(trimmed) : undefined;
}

/**
 * A decimal typed as digits with an optional sign and a point or a comma as separator ("-0.2102", "-0,2102"; es-EC uses the
 * comma). NaN for anything else ("", "0x1E", "1e1", "Infinity", "1,2,3"): free text never goes through Number().
 */
export function parseDecimal(text: string): number {
  const trimmed = text.trim();
  return /^-?\d+([.,]\d+)?$/.test(trimmed) ? Number(trimmed.replace(',', '.')) : Number.NaN;
}

function scheduleOf(window: ScheduleWindowDraft): PointSchedule {
  return {
    dayOfWeek: window.dayOfWeek,
    opens: toApiTime(window.opens),
    closes: toApiTime(window.closes),
    slotMinutes: window.slotMinutes,
    capacity: window.capacity,
  };
}

/** The POST body of a valid draft: text trimmed, validity dates only for a TEMPORARY point. */
export function draftToCreateRequest(draft: PointDraft): CreatePointRequest {
  const request: CreatePointRequest = {
    name: draft.name.trim(),
    address: draft.address.trim(),
    lat: draft.lat,
    lon: draft.lon,
    type: draft.type,
    schedules: draft.schedules.map(scheduleOf),
  };
  if (draft.type === 'TEMPORARY') {
    request.validFrom = draft.validFrom.trim();
    request.validTo = draft.validTo.trim();
  }
  return request;
}

/** The PUT body of a valid draft: the editable data, and no type. The status stays ACTIVE (closing is its own action). */
export function draftToUpdateRequest(draft: PointDraft): UpdatePointRequest {
  const created = draftToCreateRequest(draft);
  const request: UpdatePointRequest = {
    name: created.name,
    address: created.address,
    lat: created.lat,
    lon: created.lon,
    status: 'ACTIVE',
    schedules: created.schedules,
  };
  if (created.validFrom !== undefined) request.validFrom = created.validFrom;
  if (created.validTo !== undefined) request.validTo = created.validTo;
  return request;
}
