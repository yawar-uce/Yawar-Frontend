import {
  appointmentFailure,
  ecuadorDayKey,
  formatEcuadorDay,
  formatEcuadorHour,
  type AppointmentPageResponse,
  type AppointmentResponse,
} from '@yawar/shared';
import { capitalizeFirst } from './pointsView';

/** Appointments per page asked of the API (its default; the maximum is 50). */
export const APPOINTMENTS_PAGE_SIZE = 20;

/**
 * The key of the donor's appointments in the query cache. Whoever changes an appointment (book, move, cancel) invalidates
 * it, so "Mis citas" reads the list again the next time it is on screen.
 */
export const APPOINTMENTS_QUERY_KEY = ['appointments', 'me'] as const;

/** A fresh list is kept for 15 s: going back and forth between screens does not hit the gateway on every visit. */
export const APPOINTMENTS_STALE_TIME_MS = 15_000;

/** The appointments of every page loaded so far, without repeats (one that moved between pages is listed once). */
export function appointmentsOf(pages: readonly Pick<AppointmentPageResponse, 'items'>[]): AppointmentResponse[] {
  const seen = new Set<string>();
  return pages
    .flatMap((page) => page.items)
    .filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
}

/** True while the appointment can still be moved or cancelled: it is BOOKED and its slot has not started. */
export function isUpcoming(item: Pick<AppointmentResponse, 'status' | 'startsAt'>, now: number): boolean {
  return item.status === 'BOOKED' && Date.parse(item.startsAt) > now;
}

export interface AppointmentGroups {
  /** BOOKED and in the future, the soonest first. */
  upcoming: AppointmentResponse[];
  /** Everything else, in the order the API gave (newest first). */
  history: AppointmentResponse[];
}

/** Splits the list in what is coming and what is past. `now` is a timestamp in milliseconds. */
export function groupAppointments(items: readonly AppointmentResponse[], now: number): AppointmentGroups {
  return {
    upcoming: items.filter((item) => isUpcoming(item, now)).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)),
    history: items.filter((item) => !isUpcoming(item, now)),
  };
}

/** The status in words (never colour alone), neutral for an appointment the donor did not keep. */
export function statusLabel(item: Pick<AppointmentResponse, 'status' | 'startsAt' | 'cancelReason'>, now: number): string {
  switch (item.status) {
    case 'BOOKED':
      return Date.parse(item.startsAt) > now ? 'Reservada' : 'Reservada, la hora ya pasó';
    case 'CANCELLED':
      switch (item.cancelReason) {
        case 'DONOR':
          return 'Cancelada por ti';
        case 'POINT_CLOSED':
          return 'Cancelada porque el punto cerró';
        case 'RESCHEDULED':
          return 'Cancelada por reprogramación';
        default:
          return 'Cancelada';
      }
    case 'COMPLETED':
      return 'Completada';
    case 'NO_SHOW':
      return 'No asististe';
    default:
      // A status this client does not know: say so plainly instead of showing the raw value.
      return 'Estado desconocido';
  }
}

/** "Lunes 14 de diciembre de 2026 a las 08:00", the Ecuador day and hour of the slot whatever the zone of the device. */
export function whenLabel(startsAt: string): string {
  const year = ecuadorDayKey(startsAt).slice(0, 4);
  return `${capitalizeFirst(formatEcuadorDay(startsAt))} de ${year} a las ${formatEcuadorHour(startsAt)}`;
}

/** Spanish text for a failed read of the appointments. Branches on the kind of failure, never on the text of the service. */
export function appointmentsErrorMessage(error: unknown): string {
  switch (appointmentFailure(error).kind) {
    case 'session-expired':
      return 'Tu sesión expiró. Vuelve a ingresar.';
    case 'forbidden':
      return 'Tu cuenta no tiene acceso al portal del donante.';
    case 'too-many-requests':
      return 'Hiciste demasiadas solicitudes. Espera un minuto e inténtalo de nuevo.';
    case 'busy':
      return 'El servicio está ocupado. Inténtalo de nuevo en unos segundos.';
    default:
      return 'No pudimos cargar tus citas. El servicio no está disponible en este momento.';
  }
}

/** Said after "Cargar más" when the page held no appointment that was not already on the screen. */
export const NO_NEW_APPOINTMENTS = 'Ya ves todas tus citas.';

/** Spanish text for a failed "Cargar más": the appointments already shown stay. */
export const LOAD_MORE_APPOINTMENTS_ERROR =
  'No pudimos cargar más citas. Las que ya ves siguen disponibles; pulsa «Cargar más» para intentarlo de nuevo.';
