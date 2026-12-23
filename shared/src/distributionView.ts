import type { BloodRequest, RequestPriority, RequestStatus, StatusReason } from './distribution';
import type { StatusTone } from './inventoryView';

/**
 * How the screens WRITE a blood request, in Spanish. Presentation only: the order, the transitions and the reservation that is
 * about to run out are the server's. Blood types, components and dates use `inventoryView`. Import it from
 * `@yawar/shared/distributionView`.
 */
const STATUS: Readonly<Record<RequestStatus, readonly [string, StatusTone]>> = {
  PENDING: ['Pendiente', 'warning'],
  RESERVED: ['Reservada', 'info'],
  DISPATCHED: ['Despachada', 'info'],
  DELIVERED: ['Entregada', 'success'],
  REJECTED: ['Rechazada', 'danger'],
  CANCELLED: ['Cancelada', 'neutral'],
  FAILED: ['Fallida', 'danger'],
};

const PRIORITY: Readonly<Record<RequestPriority, string>> = { ROUTINE: 'Rutina', URGENT: 'Urgente', EMERGENCY: 'Emergencia' };

const REASON: Readonly<Record<StatusReason, string>> = {
  INSUFFICIENT_STOCK: 'No hay unidades suficientes en el inventario.',
  SAGA_TIMEOUT: 'El inventario no respondió a tiempo.',
  CANCELLED_BY_HOSPITAL: 'La canceló el hospital.',
  UNIT_BLOCKED: 'Una de las unidades reservadas quedó bloqueada.',
  UNIT_DISCARDED: 'Una de las unidades reservadas se descartó.',
  RESERVATION_EXPIRED: 'La reserva venció antes del despacho.',
  RESERVATION_ABANDONED: 'La reserva venció varias veces sin que nadie la despachara. Las unidades volvieron al inventario.',
  UNIT_NOT_ELIGIBLE: 'Una de las unidades ya no se puede usar.',
  RESERVATION_NOT_FOUND: 'El inventario no encontró la reserva.',
  INVALID_RESERVATION_STATE: 'La reserva ya no admitía ese paso.',
  RELEASED_BEFORE_RESERVED: 'La reserva se liberó antes de completarse.',
  UNITS_ALREADY_LEFT: 'Se canceló cuando las unidades ya habían salido.',
};

const own = <Value>(table: Readonly<Record<string, Value>>, key: string): Value | undefined => (Object.hasOwn(table, key) ? table[key] : undefined);

/** An unknown status is shown as it came. */
export const requestStatusText = (status: string): string => own(STATUS, status)?.[0] ?? status;
export const requestStatusTone = (status: string): StatusTone => own(STATUS, status)?.[1] ?? 'neutral';
export const priorityText = (priority: string): string => own(PRIORITY, priority) ?? priority;

/** Why a request is in its status, as a sentence; the contract says new values may be added, so an unknown one has a default. */
export const requestReasonText = (reason: string): string => own(REASON, reason) ?? `Motivo no reconocido por esta versión de la aplicación (${reason}).`;

const STEP: Readonly<Record<string, string>> = {
  RESERVE: 'Se están reservando las unidades.',
  DISPATCH: 'Se está confirmando el despacho.',
  DELIVER: 'Se está confirmando la entrega.',
};

/** What a request waits for; undefined when nothing. PENDING without a step means it waits its turn. */
export function pendingText({ status, pendingStep }: Pick<BloodRequest, 'status' | 'pendingStep'>): string | undefined {
  if (pendingStep) return own(STEP, pendingStep) ?? 'Hay un paso en curso.';
  return status === 'PENDING' ? 'En espera de su turno para reservar unidades.' : undefined;
}

export type RequestAction = 'cancel' | 'dispatch' | 'deliver';

/** What the status of a request admits, as the contract describes it; the role is another matter and the server has the last word. */
export function requestActionsOf({ status, pendingStep }: Pick<BloodRequest, 'status' | 'pendingStep'>): Record<RequestAction, boolean> {
  const idle = !pendingStep;
  return {
    cancel: status === 'PENDING' || (status === 'RESERVED' && idle),
    dispatch: status === 'RESERVED' && idle,
    deliver: status === 'DISPATCHED' && idle,
  };
}
