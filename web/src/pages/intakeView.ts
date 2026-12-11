import { formatEcuadorHour, formatLocalDate, parseProblem, type PointResponse } from '@yawar/shared';
import type { IntakeAppointmentResponse, IntakePageResponse, IntakeStatus } from '@yawar/shared/intake';
import { INTAKE_DAYS, type IntakeDayKey } from '@yawar/shared/intakeDays';
import type { IntakeFailure } from '@yawar/shared/intakeFailure';
import { pointsErrorMessage } from './pointsView';

/** Where the intake screen of recruitment lives (HU-11). */
export const STAFF_INTAKE_PATH = '/staff/intake';

/** Prefix of every intake query: a change of the day (a donation recorded) invalidates them all with one key. */
export const INTAKE_QUERY_KEY = ['intake'] as const;

/** A colleague may record a donation at any time, so the list is read again when it is older than this. Never polled. */
export const INTAKE_STALE_TIME_MS = 10_000;

export const DAY_LABEL: Readonly<Record<IntakeDayKey, string>> = {
  yesterday: 'Ayer',
  today: 'Hoy',
  tomorrow: 'Mañana',
};

export const DAY_KEYS: readonly IntakeDayKey[] = INTAKE_DAYS;

export const STATUS_LABEL: Readonly<Record<IntakeStatus, string>> = {
  BOOKED: 'Reservada',
  COMPLETED: 'Donación registrada',
  NO_SHOW: 'No asistió',
};

/** The flags of a line that is still waiting for the donor. Text always, with an icon: never colour alone. */
export const FLAG_LABEL = {
  'profile-incomplete': 'Perfil incompleto',
  'not-eligible-today': 'No puede donar hoy',
} as const;

export type IntakeFlag = keyof typeof FLAG_LABEL;

/**
 * The flags of a line. Only a BOOKED line has any: once the donation is recorded the donor is, by the rule of the interval, not
 * eligible any more, and saying "No puede donar hoy" about a donation just made would be wrong. A COMPLETED or NO_SHOW line is
 * closed, so nothing about it is a warning.
 */
export function flagsOf(line: Pick<IntakeAppointmentResponse, 'status' | 'profileComplete' | 'eligibleToday'>): IntakeFlag[] {
  if (line.status !== 'BOOKED') return [];
  const flags: IntakeFlag[] = [];
  if (!line.profileComplete) flags.push('profile-incomplete');
  if (!line.eligibleToday) flags.push('not-eligible-today');
  return flags;
}

/** "08:30", the Ecuador hour of the slot, whatever the time zone of the device. */
export function hourLabel(line: Pick<IntakeAppointmentResponse, 'startsAt'>): string {
  return formatEcuadorHour(line.startsAt);
}

/** The lines of every page loaded so far, without repeats (a line that moved between pages is listed once), in the order read. */
export function intakeLinesOf(pages: readonly Pick<IntakePageResponse, 'items'>[]): IntakeAppointmentResponse[] {
  const seen = new Set<string>();
  return pages
    .flatMap((page) => page.items)
    .filter((line) => {
      if (seen.has(line.appointmentId)) return false;
      seen.add(line.appointmentId);
      return true;
    });
}

/** "Citas del 14 de diciembre de 2026 (hora de Ecuador)", the title of the list. */
export function dayHeading(date: string): string {
  return `Citas del ${formatLocalDate(date)}`;
}

/** What the live region says once a list is on the screen: how many lines, so a change of the day is heard. */
export function resultSummary(count: number, day: IntakeDayKey, hasMore = false): string {
  const when = DAY_LABEL[day].toLowerCase();
  if (count === 0) return `No hay citas para ${when}.`;
  const shown = count === 1 ? `1 cita para ${when}` : `${count} citas para ${when}`;
  return hasMore ? `${shown}; hay más por cargar.` : `${shown}.`;
}

/** The label of a point in the choice: its name, and its address only when another point has the same name. */
export function pointOptionLabel(point: Pick<PointResponse, 'id' | 'name' | 'address'>, all: readonly Pick<PointResponse, 'id' | 'name'>[]): string {
  const homonyms = all.filter((other) => other.name === point.name && other.id !== point.id);
  return homonyms.length > 0 ? `${point.name} (${point.address})` : point.name;
}

/**
 * How a person at the door is matched with a line: the list has no names, so the donor reads the code of their appointment
 * («Mis citas», the booking confirmation) and staff verifies the document. The hour alone never identifies a donor.
 */
export const IDENTIFY_IN_PERSON =
  'La lista no muestra nombres ni datos de contacto. Pide al donante el código de su cita y verifica su documento.';

export const NO_APPOINTMENTS = 'No hay citas para este día';

export const NO_APPOINTMENTS_DETAIL = 'Las citas canceladas no aparecen en la lista.';

export const CHOOSE_POINT = 'Elige un punto para ver sus citas.';

export const LOAD_MORE_INTAKE_ERROR =
  'No pudimos cargar más citas. Las que ya ves siguen disponibles; pulsa «Cargar más» para intentarlo de nuevo.';

/** A later page of the points failed: the choice shows only the points read so far. */
export const POINTS_PAGE_ERROR =
  'No pudimos cargar todos los puntos: ves solo una parte de la lista. Reintenta para ver los demás.';

/** Spanish text for a failed read of the points of the selector. Branches on the status, never on the text of the service. */
export function intakePointsErrorMessage(error: unknown): string {
  if (parseProblem(error).status === 403) return 'Tu cuenta no tiene permiso para ver los puntos de donación.';
  return pointsErrorMessage(error);
}

/** Spanish text for a failed read of the list. Branches on the kind of failure, never on the text of the service. */
export function intakeListErrorMessage(failure: IntakeFailure): string {
  switch (failure.kind) {
    case 'session-expired':
      return 'Tu sesión expiró. Vuelve a ingresar.';
    case 'forbidden':
      return 'Tu cuenta no tiene permiso para ver las citas del día: solo lo hace el personal de reclutamiento.';
    case 'point-not-found':
      return 'Ese punto ya no existe o no está disponible. Elige otro punto.';
    case 'invalid-date':
      return 'Esa fecha ya no se puede consultar: solo están ayer, hoy y mañana. Actualiza los días e inténtalo de nuevo.';
    case 'too-many-requests':
      return 'Hiciste demasiadas solicitudes. Espera un minuto e inténtalo de nuevo.';
    case 'busy':
      return 'El servicio está ocupado. Inténtalo de nuevo en unos segundos.';
    default:
      return 'No pudimos cargar las citas. El servicio no está disponible en este momento.';
  }
}

/** True when asking again may help. A 401, 403, 404 or a date outside the window never passes by repeating. */
export function canRetryList(failure: IntakeFailure): boolean {
  return ['busy', 'too-many-requests', 'unreachable', 'unavailable', 'invalid-date'].includes(failure.kind);
}
