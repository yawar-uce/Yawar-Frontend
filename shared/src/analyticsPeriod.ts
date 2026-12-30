import { ANALYTICS_DAYS_MAX, periodDays, type Period } from './analytics';
import { addDays } from './analyticsSeries';
import { ecuadorDayKey, formatLocalDate } from './guayaquilTime';

/**
 * The period a dashboard or a report is asked for: its default, why one cannot be asked, and how it is written. Apart from
 * `analyticsView` because the forecast has no period. Staff code: import it from `@yawar/shared/analyticsPeriod`.
 */

/** The period a dashboard opens with: the last 30 days of Ecuador, today included. */
export function defaultPeriod(now: string | Date): Period {
  const to = ecuadorDayKey(now);
  return { from: addDays(to, -29), to };
}

export type PeriodError = 'missing' | 'invalid' | 'inverted' | 'future' | 'too-long';

/** Why a period cannot be asked for; null when it can. `today`: the local date of Ecuador. */
export function periodError({ from, to }: Period, today: string): PeriodError | null {
  if (from === '' || to === '') return 'missing';
  const days = periodDays(from, to);
  if (Number.isNaN(days)) return 'invalid';
  if (days === 0) return 'inverted';
  if (to > today) return 'future';
  return days > ANALYTICS_DAYS_MAX ? 'too-long' : null;
}

const PERIOD_ERROR_TEXT: Readonly<Record<PeriodError, string>> = {
  missing: 'Elige las dos fechas.',
  invalid: 'Escribe las fechas completas.',
  inverted: 'La fecha inicial no puede ser posterior a la final.',
  future: 'El período no puede incluir días que todavía no llegan.',
  'too-long': `El período no puede pasar de ${ANALYTICS_DAYS_MAX} días.`,
};
export const periodErrorText = (error: PeriodError): string => PERIOD_ERROR_TEXT[error];

export const periodText = ({ from, to }: Period): string => (from === to ? `El ${formatLocalDate(from)}` : `Del ${formatLocalDate(from)} al ${formatLocalDate(to)}`);
