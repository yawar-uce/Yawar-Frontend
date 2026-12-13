import { formatLocalDate } from '@yawar/shared';
import type { IntakeFailure } from '@yawar/shared/intakeFailure';

// What the dialog that records a donation says when something goes wrong. Only the dialog needs these texts, and the dialog is a
// lazy chunk: they stay out of intakeView.ts, which the screen imports. Spanish, «tú» for the staff member, neutral third person
// about the donor.

/** What the dialog says while it works. */
export const SENDING_TEXT = 'Registrando la donación…';
export const PREPARING_TEXT = 'Los datos del donante todavía están llegando. Volvemos a intentarlo en unos segundos…';
export const BUSY_WAIT_TEXT = 'El servicio está ocupado. Volvemos a intentarlo en unos segundos…';

/** The way on that a failure offers. */
export type FailureAction =
  /** Repeat the same request with the same Idempotency-Key. */
  | 'retry'
  /** Close the dialog and read the list again: what is on screen is out of date. */
  | 'refresh'
  | 'sign-in'
  | 'close';

export interface FailureView {
  text: string;
  action: FailureAction;
  /** "info" is not an error: the donation exists (a colleague recorded it), so the dialog does not speak in the tone of a failure. */
  tone: 'danger' | 'info';
}

const danger = (text: string, action: FailureAction): FailureView => ({ text, action, tone: 'danger' });

/** "Puede donar desde el 4 de marzo de 2027." */
export function eligibleFromText(nextEligibleDate: string): string {
  return `Puede donar desde el ${formatLocalDate(nextEligibleDate)}.`;
}

/**
 * Said when the server refuses the day of an appointment the device believes is today: one of the two clocks is wrong, and it
 * is not the staff member's doing. (The screen only offers the button for a line of the device's today.)
 */
export const DEVICE_DATE_TEXT = 'La fecha de este dispositivo no coincide con la del servidor.';

/**
 * The text and the way on for each failure of a recording. Branches on the kind (the code of the problem), never on its text.
 * `deviceSaysToday` is true when, at the moment of the failure, the clock of the device still said the appointment is today.
 */
export function failureView(failure: IntakeFailure, deviceSaysToday = false): FailureView {
  switch (failure.kind) {
    case 'donation-already-recorded':
      return {
        text: 'La donación de esta cita ya estaba registrada, por otra persona del personal o por una solicitud anterior. No se registró dos veces: actualizamos la lista.',
        action: 'refresh',
        tone: 'info',
      };
    case 'appointment-not-bookable-state':
      return danger('Esta cita ya no está reservada (se canceló o se marcó como no asistida), así que no se puede registrar la donación. Actualizamos la lista.', 'refresh');
    case 'appointment-not-today':
      return danger(
        deviceSaysToday
          ? `${DEVICE_DATE_TEXT} Revisa la fecha y la hora del dispositivo. No se registró la donación: actualizamos la lista.`
          : 'La donación solo se registra el día de la cita y esta cita es de otro día. Actualizamos la lista.',
        'refresh',
      );
    case 'profile-incomplete':
      return danger(
        'Faltan datos obligatorios del perfil del donante. Pídele que los complete en Yawar («Mi perfil») y, cuando lo haya hecho, actualiza la lista y vuelve a registrar la donación. Mientras tanto no se registra nada.',
        'close',
      );
    case 'not-eligible':
      return danger(
        failure.nextEligibleDate === undefined
          ? 'El donante todavía no puede donar: no se cumple el intervalo entre donaciones. No se registró nada.'
          : `El donante todavía no puede donar. ${eligibleFromText(failure.nextEligibleDate)} No se registró nada.`,
        'close',
      );
    case 'donor-not-ready':
      return danger('Los datos del donante todavía no llegaron al sistema. Espera unos segundos e inténtalo de nuevo: no se registró nada.', 'retry');
    case 'busy':
      return danger('El servicio está ocupado y todavía no se registró nada. Inténtalo de nuevo.', 'retry');
    case 'unreachable':
    case 'unavailable':
      return danger(
        'No recibimos respuesta, así que no sabemos si la donación quedó registrada. Si reintentas, usamos la misma solicitud: no se registrará dos veces. Si cierras, actualizamos la lista para que lo veas.',
        'retry',
      );
    case 'too-many-requests':
      return danger('Hiciste demasiadas solicitudes. Espera un minuto e inténtalo de nuevo.', 'retry');
    case 'appointment-not-found':
      return danger('Esa cita ya no existe. Actualizamos la lista.', 'refresh');
    case 'idempotency-key-reused':
    case 'invalid-request':
    case 'invalid-date':
    case 'point-not-found':
      return danger('No pudimos registrar la donación por un error de la aplicación. Cierra este aviso y vuelve a intentarlo.', 'close');
    case 'session-expired':
      return danger('Tu sesión expiró. Vuelve a ingresar.', 'sign-in');
    case 'forbidden':
      return danger('Tu cuenta no puede registrar donaciones: solo lo hace el personal de reclutamiento.', 'close');
    default:
      return danger('No pudimos registrar la donación. Inténtalo de nuevo más tarde.', 'close');
  }
}

/** The text of the page notice that follows a dialog closed to read the list again. */
export function refreshNotice(failure: IntakeFailure, deviceSaysToday = false): string {
  switch (failure.kind) {
    case 'donation-already-recorded':
      return 'La donación de esta cita ya estaba registrada. Actualizamos la lista.';
    case 'appointment-not-today':
      return deviceSaysToday
        ? `${DEVICE_DATE_TEXT} No se registró la donación. Revisa la fecha y la hora del dispositivo; actualizamos la lista.`
        : 'La cita no es de hoy, así que no se registró la donación. Actualizamos la lista.';
    default:
      return 'La cita cambió desde que cargaste la lista, así que no se registró la donación. Actualizamos la lista.';
  }
}

/** The text of the page notice after a donation was recorded: the reference and the Ecuador hour of the appointment. */
export function recordedText(reference: string, hour: string): string {
  return `Donación registrada: código ${reference}, ${hour}. La cita quedó completada.`;
}
