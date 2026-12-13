import type { AppointmentFailure } from '@yawar/shared';
import { eligibleFromText } from './bookingMessages';

// What the booking dialog says when something goes wrong. Only the dialog needs these texts, and the dialog is a lazy chunk:
// keeping them out of bookingMessages.ts (which the points page imports) keeps them out of the route.

/** What the dialog says while it works. */
export const SENDING_TEXT = 'Reservando tu cupo…';
export const PREPARING_TEXT = 'Estamos preparando tu cuenta…';
export const BUSY_WAIT_TEXT = 'El servicio está ocupado. Volvemos a intentarlo en unos segundos…';

/** The way on that a failure offers. */
export type FailureAction =
  /** Repeat the same request with the same Idempotency-Key. */
  | 'retry'
  /** Close the dialog and read the points again. */
  | 'refresh'
  | 'my-appointments'
  | 'sign-in'
  | 'close';

export interface FailureView {
  text: string;
  action: FailureAction;
}

/** The text and the way on for each failure of a booking. Branches on the kind (the code of the problem), never on its text. */
export function failureView(failure: AppointmentFailure): FailureView {
  switch (failure.kind) {
    case 'slot-full':
      return { text: 'Ese cupo ya no está disponible. Actualizamos los horarios para que elijas otro.', action: 'refresh' };
    case 'already-booked':
      return { text: 'Ya tienes una cita activa, o una para ese día. Revísala en «Mis citas»: allí puedes reprogramarla o cancelarla.', action: 'my-appointments' };
    case 'not-eligible':
      return {
        text:
          failure.nextEligibleDate === undefined
            ? 'Todavía no puedes reservar porque no se cumple el intervalo entre donaciones. Inténtalo más adelante.'
            : eligibleFromText(failure.nextEligibleDate),
        action: 'close',
      };
    case 'donor-not-ready':
      return { text: 'Todavía estamos preparando tu cuenta. Espera unos segundos e inténtalo de nuevo.', action: 'retry' };
    case 'busy':
      return { text: 'El servicio está ocupado y todavía no se reservó nada. Inténtalo de nuevo.', action: 'retry' };
    case 'unreachable':
    case 'unavailable':
      return {
        text: 'No recibimos respuesta, así que no sabemos si tu cita quedó reservada. Si reintentas, usamos la misma solicitud: no se reservará dos veces.',
        action: 'retry',
      };
    case 'too-many-requests':
      return { text: 'Hiciste demasiadas solicitudes. Espera un minuto e inténtalo de nuevo.', action: 'retry' };
    case 'point-closed':
      return { text: 'Este punto ya no recibe citas. Actualizamos la lista de puntos.', action: 'refresh' };
    case 'slot-in-the-past':
      return { text: 'Ese horario ya empezó. Actualizamos los horarios para que elijas otro.', action: 'refresh' };
    case 'slot-not-found':
      return { text: 'Ese horario ya no existe. Actualizamos los horarios para que elijas otro.', action: 'refresh' };
    case 'idempotency-key-reused':
      return { text: 'No pudimos confirmar la reserva. Elige el horario de nuevo.', action: 'refresh' };
    case 'session-expired':
      return { text: 'Tu sesión expiró. Vuelve a ingresar.', action: 'sign-in' };
    case 'forbidden':
      return { text: 'Tu cuenta no puede reservar citas.', action: 'close' };
    default:
      return { text: 'No pudimos reservar tu cita. Inténtalo de nuevo más tarde.', action: 'close' };
  }
}

/** The text of the page notice that follows a dialog closed to read the points again. */
export function refreshNotice(failure: AppointmentFailure, pointName: string): string {
  switch (failure.kind) {
    case 'slot-full':
      return `Ese cupo ya no está disponible. Actualizamos los horarios de ${pointName}: elige otro.`;
    case 'point-closed':
      return `${pointName} ya no recibe citas. Actualizamos la lista de puntos.`;
    default:
      return `Actualizamos los horarios de ${pointName}: elige otro.`;
  }
}
