import { ecuadorDayKey } from './guayaquilTime';

/** The days the intake list can show: the API accepts today (database clock) and one day either side. */
export const INTAKE_DAYS = ['yesterday', 'today', 'tomorrow'] as const;
export type IntakeDayKey = (typeof INTAKE_DAYS)[number];

export interface IntakeDay {
  key: IntakeDayKey;
  /** The Ecuador calendar day, yyyy-mm-dd. */
  date: string;
}

/** A local date (yyyy-mm-dd) moved by whole calendar days; month, year and leap days carry over, and no time zone is involved. */
export function shiftLocalDate(date: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) throw new RangeError('The date must be yyyy-mm-dd');
  const moved = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
  return moved.toISOString().slice(0, 10);
}

/**
 * Yesterday, today and tomorrow of Ecuador (America/Guayaquil) at `now`, whatever the time zone of the device: a laptop set to
 * Tokyo still gets the day of the point. It reads the device clock, while the API reads the database clock, so near midnight the
 * two can differ by a day; the server stays the authority and answers 400 for a day it does not accept.
 */
export function intakeDays(now: string | Date = new Date()): IntakeDay[] {
  const today = ecuadorDayKey(now);
  return [
    { key: 'yesterday', date: shiftLocalDate(today, -1) },
    { key: 'today', date: today },
    { key: 'tomorrow', date: shiftLocalDate(today, 1) },
  ];
}
