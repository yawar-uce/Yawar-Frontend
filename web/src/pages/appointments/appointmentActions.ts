import type { AppointmentFailure, AppointmentResponse } from '@yawar/shared';
import { eligibleFromText, slotWhen } from '../booking/bookingMessages';

/** The appointments the donor may still change: BOOKED and not started. Past or started ones offer neither action. */
export function canChange(item: Pick<AppointmentResponse, 'status' | 'startsAt'>, now: number): boolean {
  return item.status === 'BOOKED' && Date.parse(item.startsAt) > now;
}

/** Moving needs the version of the appointment (If-Match): a list item without it can only be cancelled. */
export function canReschedule(item: Pick<AppointmentResponse, 'status' | 'startsAt' | 'etag'>, now: number): boolean {
  return canChange(item, now) && typeof item.etag === 'string' && item.etag !== '';
}

/** The way on that a failed cancel or reschedule offers. */
export type ChangeAction =
  /** Repeat the same request. */
  | 'retry'
  /** Close the dialog: the page reads the appointments again and says why. */
  | 'refresh'
  /** Reschedule only: back to the choice of slot, with the slots read again. */
  | 'pick'
  /** Reschedule only: the appointment changed elsewhere (412); read it again and ask again. */
  | 'reload'
  | 'sign-in'
  | 'close';

export interface ChangeFailureView {
  text: string;
  action: ChangeAction;
}

const NO_REPLY =
  'No recibimos respuesta, así que no sabemos si ya se aplicó. Puedes reintentar: la solicitud se puede repetir sin riesgo.';

/** Failures both operations share. Branches on the kind (the code of the problem), never on its text. */
function sharedFailure(failure: AppointmentFailure): ChangeFailureView | null {
  switch (failure.kind) {
    case 'appointment-not-found':
      return { text: 'No encontramos esta cita. Actualizamos tu lista.', action: 'refresh' };
    case 'busy':
      return { text: 'El servicio está ocupado y tu cita no cambió. Inténtalo de nuevo.', action: 'retry' };
    case 'unreachable':
    case 'unavailable':
      return { text: NO_REPLY, action: 'retry' };
    case 'too-many-requests':
      return { text: 'Hiciste demasiadas solicitudes. Espera un minuto e inténtalo de nuevo.', action: 'retry' };
    case 'session-expired':
      return { text: 'Tu sesión expiró. Vuelve a ingresar.', action: 'sign-in' };
    case 'forbidden':
      return { text: 'Tu cuenta no puede cambiar citas.', action: 'close' };
    default:
      return null;
  }
}

/** DELETE: 409 not-bookable-state, 422 slot-in-the-past, 404, 503. */
export function cancelFailureView(failure: AppointmentFailure): ChangeFailureView {
  switch (failure.kind) {
    case 'appointment-not-bookable-state':
      return { text: 'Esta cita ya no se puede cancelar porque ya no está reservada. Actualizamos tu lista.', action: 'refresh' };
    case 'slot-in-the-past':
      return { text: 'Esta cita ya empezó, por eso no se puede cancelar. Actualizamos tu lista.', action: 'refresh' };
    default:
      return sharedFailure(failure) ?? { text: 'No pudimos cancelar tu cita. Inténtalo de nuevo más tarde.', action: 'close' };
  }
}

/** PUT: 409 slot-full, already-booked, not-bookable-state; 412; 422 not-eligible, point-closed, slot-in-the-past; 428; 404; 503. */
export function rescheduleFailureView(failure: AppointmentFailure): ChangeFailureView {
  switch (failure.kind) {
    case 'slot-full':
      return { text: 'Ese cupo ya no está disponible. Elige otro horario.', action: 'pick' };
    case 'already-booked':
      return { text: 'Ya tienes una cita para ese día. Elige otro horario.', action: 'pick' };
    case 'point-closed':
      return { text: 'Ese punto ya no recibe citas. Elige otro.', action: 'pick' };
    case 'slot-in-the-past':
    case 'slot-not-found':
      return { text: 'Ese horario ya no está disponible. Elige otro.', action: 'pick' };
    case 'not-eligible':
      return {
        text:
          failure.nextEligibleDate === undefined
            ? 'Todavía no puedes donar en esa fecha porque no se cumple el intervalo entre donaciones. Elige una fecha posterior.'
            : eligibleFromText(failure.nextEligibleDate),
        action: 'close',
      };
    case 'stale-appointment':
      return { text: 'Tu cita cambió desde otro dispositivo. La actualizamos: revisa los datos y confirma de nuevo.', action: 'reload' };
    case 'appointment-not-bookable-state':
      return { text: 'Esta cita ya no se puede reprogramar porque ya no está reservada. Actualizamos tu lista.', action: 'refresh' };
    default:
      return sharedFailure(failure) ?? { text: 'No pudimos reprogramar tu cita. Inténtalo de nuevo más tarde.', action: 'close' };
  }
}

/** What the page announces after a cancel: the appointment is named by its Ecuador day and hour. */
export function cancelledText(item: Pick<AppointmentResponse, 'pointName' | 'startsAt'>): string {
  return `Cancelaste tu cita en ${item.pointName} ${slotWhen(item.startsAt)} (hora de Ecuador). El cupo quedó libre.`;
}

/** What the dialog and the page say after a reschedule: the new day and hour. */
export function rescheduledText(pointName: string, startsAt: string): string {
  return `Tu cita se cambió a ${pointName} ${slotWhen(startsAt)} (hora de Ecuador).`;
}

/** The notice of the page when a dialog closed because the list on screen was out of date. */
export const REFRESHED_TEXT = 'Actualizamos tu lista de citas.';
