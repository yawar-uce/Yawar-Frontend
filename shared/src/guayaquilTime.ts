import { DAYS_OF_WEEK, type DayOfWeek, type PointSchedule } from './points';

/**
 * Time of a donation point. The API sends slot starts as UTC instants, while points open, close and count their days in
 * Ecuador (UTC-5, no daylight saving). Everything here formats with an explicit time zone, so the result never depends on
 * the device: a donor travelling, or a laptop set to another zone, still sees the hours of the point.
 */
export const POINT_TIME_ZONE = 'America/Guayaquil';
const LOCALE = 'es-EC';

const dayKeyFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: POINT_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const dayLabelFormat = new Intl.DateTimeFormat(LOCALE, {
  timeZone: POINT_TIME_ZONE,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});
const hourFormat = new Intl.DateTimeFormat(LOCALE, {
  timeZone: POINT_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const localDateFormat = new Intl.DateTimeFormat(LOCALE, { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });

/** The Ecuador calendar day of an instant, as yyyy-mm-dd. */
export function ecuadorDayKey(instant: string | Date): string {
  // Built from the parts, not from the text of a locale, so it is yyyy-mm-dd whatever the ICU data says.
  const parts = dayKeyFormat.formatToParts(new Date(instant));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((entry) => entry.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** "lunes 14 de diciembre", for the Ecuador day of an instant. */
export function formatEcuadorDay(instant: string | Date): string {
  // Some ICU versions put a comma after the weekday ("lunes, 14 de diciembre"); the label reads the same without it.
  return dayLabelFormat.format(new Date(instant)).replace(',', '');
}

/** "08:30", the Ecuador hour of an instant, 24-hour clock. */
export function formatEcuadorHour(instant: string | Date): string {
  return hourFormat.format(new Date(instant));
}

/** "23 de diciembre de 2026, 10:04": the Ecuador day and hour of an instant. */
export const formatEcuadorDateTime = (instant: string): string => `${formatLocalDate(ecuadorDayKey(instant))}, ${formatEcuadorHour(instant)}`;

/** "Actualizado hace 12 s", "hace 3 min" or "hace 1 h": how old the data on screen is. */
export function updatedAgoText(ageSeconds: number): string {
  const age = Math.max(0, Math.floor(ageSeconds));
  if (age < 60) return `Actualizado hace ${age} s`;
  if (age < 3600) return `Actualizado hace ${Math.floor(age / 60)} min`;
  return `Actualizado hace ${Math.floor(age / 3600)} h`;
}

/** A local date (yyyy-mm-dd, as validFrom and validTo) as "14 de diciembre de 2026"; the date never shifts a day. */
export function formatLocalDate(date: string): string {
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? date : localDateFormat.format(parsed);
}

export interface SlotDay<T> {
  /** yyyy-mm-dd, the Ecuador day. */
  key: string;
  /** "lunes 14 de diciembre". */
  label: string;
  /** The slots of that day, by start. */
  slots: T[];
}

/** Groups slots by the Ecuador day of their start, days and slots in chronological order. */
export function groupSlotsByDay<T extends { startsAt: string }>(slots: readonly T[]): SlotDay<T>[] {
  const days = new Map<string, SlotDay<T>>();
  const sorted = [...slots].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  for (const slot of sorted) {
    const key = ecuadorDayKey(slot.startsAt);
    const day = days.get(key) ?? { key, label: formatEcuadorDay(slot.startsAt), slots: [] };
    day.slots.push(slot);
    days.set(key, day);
  }
  return [...days.values()];
}

/** "08:00:00" or "08:00" as "08:00". */
export function scheduleTime(time: string): string {
  const match = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(time);
  return match ? `${match[1]}:${match[2]}` : time;
}

const WEEK: readonly DayOfWeek[] = DAYS_OF_WEEK;

const DAY_NAMES: Readonly<Record<DayOfWeek, string>> = {
  MONDAY: 'lunes',
  TUESDAY: 'martes',
  WEDNESDAY: 'miércoles',
  THURSDAY: 'jueves',
  FRIDAY: 'viernes',
  SATURDAY: 'sábado',
  SUNDAY: 'domingo',
};

/** Spanish name of a weekday (lower case); an unknown value is returned as it came. */
export function weekdayName(day: DayOfWeek): string {
  return DAY_NAMES[day] ?? day;
}

export interface ScheduleLine {
  /** "lunes a jueves", "viernes", "sábado y domingo". */
  days: string;
  /** One entry per window, by opening: "08:00 a 12:00". */
  windows: string[];
}

function dayRunLabel(run: DayOfWeek[]): string {
  if (run.length === 1) return weekdayName(run[0]);
  if (run.length === 2) return `${weekdayName(run[0])} y ${weekdayName(run[1])}`;
  return `${weekdayName(run[0])} a ${weekdayName(run[run.length - 1])}`;
}

/**
 * The weekly schedule in as few lines as it reads well: days with the same windows are joined, and consecutive days become a
 * range ("lunes a viernes"). Lines follow the week, starting on Monday. Windows of a day are sorted by opening time.
 */
export function summarizeSchedule(schedules: readonly PointSchedule[]): ScheduleLine[] {
  const perDay = new Map<DayOfWeek, string[]>();
  for (const day of WEEK) {
    const windows = schedules
      .filter((schedule) => schedule.dayOfWeek === day)
      .sort((a, b) => scheduleTime(a.opens).localeCompare(scheduleTime(b.opens)))
      .map((schedule) => `${scheduleTime(schedule.opens)} a ${scheduleTime(schedule.closes)}`);
    if (windows.length > 0) perDay.set(day, windows);
  }

  // Days that share exactly the same windows, in week order.
  const bySameWindows = new Map<string, DayOfWeek[]>();
  for (const [day, windows] of perDay) {
    const key = windows.join('|');
    bySameWindows.set(key, [...(bySameWindows.get(key) ?? []), day]);
  }

  const lines: { first: number; line: ScheduleLine }[] = [];
  for (const [key, days] of bySameWindows) {
    // Split into runs of consecutive weekdays.
    const runs: DayOfWeek[][] = [];
    for (const day of days) {
      const last = runs[runs.length - 1];
      if (last && WEEK.indexOf(last[last.length - 1]) + 1 === WEEK.indexOf(day)) last.push(day);
      else runs.push([day]);
    }
    for (const run of runs) lines.push({ first: WEEK.indexOf(run[0]), line: { days: dayRunLabel(run), windows: key.split('|') } });
  }
  return lines.sort((a, b) => a.first - b.first).map(({ line }) => line);
}
