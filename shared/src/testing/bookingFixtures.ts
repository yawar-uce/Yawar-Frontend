import type { AppointmentPageResponse, AppointmentResponse } from '../appointments';
import type { Problem } from '../points';
import { POINT_FIXED, POINT_SECOND_PAGE } from './appointmentsFixtures';

/**
 * Canonical payloads of the appointments operations of ms-appointments (book, list, read, move, cancel), next to the points of
 * appointmentsFixtures.ts. The unit tests and the simulated API serve these objects, and appointmentOps.contract.test.ts
 * validates them against the OpenAPI snapshot. Test data only: not part of the app bundle (subpath "./testing/booking").
 *
 * `cancelReason` is null in an appointment that is not cancelled, as the service sends it: the member is required and
 * nullable in the snapshot.
 */

const FIRST_SLOT = POINT_FIXED.freeSlots[0];
const SECOND_SLOT = POINT_FIXED.freeSlots[1];

/** Booked at Cruz Roja Quito, Monday 14 December 2026, 08:00 in Ecuador. */
export const APPOINTMENT_BOOKED: AppointmentResponse = {
  id: 'b1000000-0000-4000-8000-000000000001',
  pointId: POINT_FIXED.id,
  pointName: POINT_FIXED.name,
  pointAddress: POINT_FIXED.address,
  slotId: FIRST_SLOT.id,
  startsAt: FIRST_SLOT.startsAt,
  status: 'BOOKED',
  cancelReason: null,
  etag: '"0"',
};

/** The same appointment after it was moved to the 08:30 slot: a new version. */
export const APPOINTMENT_MOVED: AppointmentResponse = {
  ...APPOINTMENT_BOOKED,
  slotId: SECOND_SLOT.id,
  startsAt: SECOND_SLOT.startsAt,
  etag: '"1"',
};

/** Booked at another point, Saturday 19 December, 08:00 in Ecuador. */
export const APPOINTMENT_BOOKED_SOUTH: AppointmentResponse = {
  id: 'b1000000-0000-4000-8000-000000000002',
  pointId: POINT_SECOND_PAGE.id,
  pointName: POINT_SECOND_PAGE.name,
  pointAddress: POINT_SECOND_PAGE.address,
  slotId: POINT_SECOND_PAGE.freeSlots[0].id,
  startsAt: POINT_SECOND_PAGE.freeSlots[0].startsAt,
  status: 'BOOKED',
  cancelReason: null,
  etag: '"0"',
};

/** Cancelled by the donor. */
export const APPOINTMENT_CANCELLED_BY_DONOR: AppointmentResponse = {
  id: 'b1000000-0000-4000-8000-000000000003',
  pointId: POINT_FIXED.id,
  pointName: POINT_FIXED.name,
  pointAddress: POINT_FIXED.address,
  slotId: 'a1000000-0000-4000-8000-0000000000f1',
  startsAt: '2026-11-30T13:00:00Z',
  status: 'CANCELLED',
  cancelReason: 'DONOR',
  etag: '"1"',
};

/** Cancelled because the point closed; its slot no longer exists. */
export const APPOINTMENT_CANCELLED_POINT_CLOSED: AppointmentResponse = {
  id: 'b1000000-0000-4000-8000-000000000004',
  pointId: '3f1b6a52-8c1e-4d6f-9a57-0b6f6c1d2e05',
  pointName: 'Jornada Mercado Central',
  pointAddress: 'Av. Pichincha y Esmeraldas, Guayaquil',
  slotId: null,
  startsAt: '2026-12-01T14:00:00Z',
  status: 'CANCELLED',
  cancelReason: 'POINT_CLOSED',
  etag: '"1"',
};

export const APPOINTMENT_COMPLETED: AppointmentResponse = {
  id: 'b1000000-0000-4000-8000-000000000006',
  pointId: POINT_FIXED.id,
  pointName: POINT_FIXED.name,
  pointAddress: POINT_FIXED.address,
  slotId: 'a1000000-0000-4000-8000-0000000000f3',
  startsAt: '2026-08-10T14:00:00Z',
  status: 'COMPLETED',
  cancelReason: null,
  etag: '"1"',
};

export const APPOINTMENT_NO_SHOW: AppointmentResponse = {
  id: 'b1000000-0000-4000-8000-000000000007',
  pointId: POINT_FIXED.id,
  pointName: POINT_FIXED.name,
  pointAddress: POINT_FIXED.address,
  slotId: 'a1000000-0000-4000-8000-0000000000f4',
  startsAt: '2026-05-04T13:00:00Z',
  status: 'NO_SHOW',
  cancelReason: null,
  etag: '"1"',
};

/** First page: an upcoming appointment, then the history, newest first; another page follows. */
export const APPOINTMENTS_PAGE_FIRST: AppointmentPageResponse = {
  page: 0,
  size: 20,
  hasNext: true,
  items: [APPOINTMENT_BOOKED, APPOINTMENT_CANCELLED_BY_DONOR, APPOINTMENT_CANCELLED_POINT_CLOSED],
};

/** Last page. */
export const APPOINTMENTS_PAGE_LAST: AppointmentPageResponse = {
  page: 1,
  size: 20,
  hasNext: false,
  items: [APPOINTMENT_COMPLETED, APPOINTMENT_NO_SHOW],
};

/** The whole history in one page. */
export const APPOINTMENTS_PAGE_ONLY: AppointmentPageResponse = {
  page: 0,
  size: 20,
  hasNext: false,
  items: [
    APPOINTMENT_BOOKED,
    APPOINTMENT_CANCELLED_BY_DONOR,
    APPOINTMENT_CANCELLED_POINT_CLOSED,
    APPOINTMENT_COMPLETED,
    APPOINTMENT_NO_SHOW,
  ],
};

/** No appointments, or a profile that has not reached the service yet. */
export const APPOINTMENTS_PAGE_EMPTY: AppointmentPageResponse = { page: 0, size: 20, hasNext: false, items: [] };

/** Body of POST /api/v1/appointments, and of the PUT that moves an appointment. */
export const APPOINTMENT_REQUEST = { slotId: FIRST_SLOT.id };
export const APPOINTMENT_REQUEST_OTHER_SLOT = { slotId: SECOND_SLOT.id };

/** The Idempotency-Key the fixtures book with. */
export const IDEMPOTENCY_KEY = '7c9e6679-7425-40de-944b-e07fc1f90ae7'; // gitleaks:allow (a fixed test Idempotency-Key, not a secret)

const BOOK = '/api/v1/appointments';
const ONE = `${BOOK}/${APPOINTMENT_BOOKED.id}`;
const problem = (code: string, status: number, title: string, detail: string, instance: string, more: Partial<Problem> = {}): Problem => ({
  type: `https://yawar.ec/problems/${code}`,
  title,
  status,
  detail,
  instance,
  ...more,
});

/** 409 of POST and PUT: no place left in the slot. */
export const PROBLEM_SLOT_FULL = problem('slot-full', 409, 'Horario completo', 'Ya no quedan lugares en ese horario.', BOOK);
/** 409 of POST and PUT: the donor has an active appointment, or one that day. */
export const PROBLEM_ALREADY_BOOKED = problem('already-booked', 409, 'Ya tienes una cita', 'Ya tienes una cita activa o una cita ese día.', BOOK);
/** 409 of POST (with Retry-After: 5): the donor profile has not reached the service. */
export const PROBLEM_DONOR_NOT_READY = problem('donor-not-ready', 409, 'Perfil aún no disponible', 'El perfil todavía no está listo para esta operación. Intenta de nuevo en unos segundos.', BOOK);
/** 422: the interval since the last donation is not over, with the first day the donor can book for. */
export const PROBLEM_NOT_ELIGIBLE = problem('not-eligible', 422, 'No puedes donar aún', 'Podrá donar o reservar a partir de la fecha indicada en nextEligibleDate.', BOOK, {
  nextEligibleDate: '2027-03-04',
});
/** 422: not eligible and the date is not known. */
export const PROBLEM_NOT_ELIGIBLE_NO_DATE = problem('not-eligible', 422, 'No puedes donar aún', 'No cumples los requisitos para donar en esa fecha.', BOOK);
/** 422 of POST and PUT: the point closed. */
export const PROBLEM_APPOINTMENT_POINT_CLOSED = problem('point-closed', 422, 'Punto cerrado', 'El punto está cerrado: no se puede modificar ni ofrecer para citas.', BOOK);
/** 422 of POST, PUT and DELETE: the slot has started. */
export const PROBLEM_SLOT_IN_THE_PAST = problem('slot-in-the-past', 422, 'Horario ya iniciado', 'Ese horario ya comenzó.', BOOK);
/** 422 of POST: the Idempotency-Key was used for another slot. */
export const PROBLEM_KEY_REUSED = problem('idempotency-key-reused', 422, 'Idempotency-Key ya usado', 'Esa Idempotency-Key ya se usó para otra operación. Usa una nueva clave.', BOOK);
/** 404 of POST and PUT. */
export const PROBLEM_SLOT_NOT_FOUND = problem('slot-not-found', 404, 'Horario no encontrado', 'No existe un horario con ese id.', BOOK);
/** 400 of POST: the header is missing. */
export const PROBLEM_KEY_REQUIRED = problem('idempotency-key-required', 400, 'Falta Idempotency-Key', 'Envía en Idempotency-Key un valor único por reserva (por ejemplo un UUID).', BOOK);
/** 400 of POST: the header is not 8 to 64 characters of the allowed set. */
export const PROBLEM_KEY_INVALID = problem('idempotency-key-invalid', 400, 'Idempotency-Key no válido', 'Idempotency-Key debe tener de 8 a 64 caracteres: letras, dígitos y . _ : -', BOOK);
/** 400: the body has no valid slotId, or the id is not a UUID. */
export const PROBLEM_INVALID_APPOINTMENT_REQUEST = problem('invalid-request', 400, 'Datos no válidos', 'Revisa los datos enviados.', BOOK, {
  fields: ['slotId'],
});
/** 404 of GET, PUT and DELETE. */
export const PROBLEM_APPOINTMENT_NOT_FOUND = problem('appointment-not-found', 404, 'Cita no encontrada', 'No existe una cita con ese id.', ONE);
/** 409 of PUT and DELETE: the appointment is no longer BOOKED. */
export const PROBLEM_NOT_BOOKABLE_STATE = problem('appointment-not-bookable-state', 409, 'La cita ya no se puede cambiar', 'Solo una cita reservada se puede cancelar, mover o completar con una donación.', ONE);
/** 412 of PUT: If-Match is not the current version. */
export const PROBLEM_STALE_APPOINTMENT = problem('stale-appointment', 412, 'La cita cambió', 'La cita cambió desde que la leíste. Vuelve a cargarla y repite el cambio.', ONE);
/** 428 of PUT: If-Match is missing. */
export const PROBLEM_APPOINTMENT_IF_MATCH_REQUIRED = problem('if-match-required', 428, 'Falta If-Match', 'Envía en If-Match la versión que estás editando.', ONE);
/** 503 of POST, PUT and DELETE: nothing changed; repeat after Retry-After. */
export const PROBLEM_APPOINTMENT_BUSY = problem('busy-try-again', 503, 'Servicio ocupado', 'El recurso está ocupado. Repite la solicitud en un momento.', BOOK);
