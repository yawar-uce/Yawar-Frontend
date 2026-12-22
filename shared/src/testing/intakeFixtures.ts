import type { DonationResponse, IntakeAppointmentResponse, IntakePageResponse } from '../intake';
import type { Problem } from '../points';
import { POINT_FIXED } from './appointmentsFixtures';

/**
 * Canonical payloads of the intake operations of ms-appointments (the list of a point and day, the recording of a donation), next
 * to the points and appointments of the other fixture files. The unit tests and the simulated API serve these objects, and
 * intake.contract.test.ts validates them against the OpenAPI snapshot. Test data only: not part of the app bundle (subpath
 * "./testing/intake"). They carry no names: the API does not send any.
 *
 * Day reference: INTAKE_DAY is Monday 14 December 2026; Ecuador is UTC-5, so 13:00Z is 08:00 there.
 */

export const INTAKE_POINT_ID = POINT_FIXED.id;
/** The local day of the fixtures. */
export const INTAKE_DAY = '2026-12-14';
/** An instant of INTAKE_DAY in Ecuador (10:00), for a fixed clock. */
export const INTAKE_NOW = '2026-12-14T15:00:00Z';

const line = (n: number, startsAt: string, more: Partial<IntakeAppointmentResponse> = {}): IntakeAppointmentResponse => ({
  appointmentId: `b2000000-0000-4000-8000-00000000000${n}`,
  donorId: `d1000000-0000-4000-8000-00000000000${n}`,
  startsAt,
  status: 'BOOKED',
  profileComplete: true,
  eligibleToday: true,
  ...more,
});

/** Booked at 08:00, profile complete, eligible: the donation can be recorded. */
export const INTAKE_BOOKED = line(1, '2026-12-14T13:00:00Z');
/** Booked at 08:30, the donor profile is incomplete (HU-03 scenario 3). */
export const INTAKE_BOOKED_INCOMPLETE = line(2, '2026-12-14T13:30:00Z', { profileComplete: false });
/** Booked at 09:00, complete profile, not eligible today. */
export const INTAKE_BOOKED_NOT_ELIGIBLE = line(3, '2026-12-14T14:00:00Z', { eligibleToday: false });
/** Completed at 09:30, with its donation. */
export const INTAKE_COMPLETED = line(4, '2026-12-14T14:30:00Z', { status: 'COMPLETED', donationId: 'e1000000-0000-4000-8000-000000000004' });
/** The donor did not come. */
export const INTAKE_NO_SHOW = line(5, '2026-12-14T15:00:00Z', { status: 'NO_SHOW' });

/** First page: two lines and another page follows. */
export const INTAKE_PAGE_FIRST: IntakePageResponse = { page: 0, size: 20, hasNext: true, items: [INTAKE_BOOKED, INTAKE_BOOKED_INCOMPLETE] };
/** Last page. */
export const INTAKE_PAGE_LAST: IntakePageResponse = { page: 1, size: 20, hasNext: false, items: [INTAKE_BOOKED_NOT_ELIGIBLE, INTAKE_COMPLETED, INTAKE_NO_SHOW] };
/** The whole day in one page, with every status and every flag. */
export const INTAKE_PAGE_ONLY: IntakePageResponse = {
  page: 0,
  size: 20,
  hasNext: false,
  items: [INTAKE_BOOKED, INTAKE_BOOKED_INCOMPLETE, INTAKE_BOOKED_NOT_ELIGIBLE, INTAKE_COMPLETED, INTAKE_NO_SHOW],
};
/** No appointments on that day. */
export const INTAKE_PAGE_EMPTY: IntakePageResponse = { page: 0, size: 20, hasNext: false, items: [] };

/** 201 of the recording for INTAKE_BOOKED; the ETag of the appointment after the change is INTAKE_DONATION_ETAG. */
export const INTAKE_DONATION: DonationResponse = {
  donationId: 'e1000000-0000-4000-8000-000000000001',
  appointmentId: INTAKE_BOOKED.appointmentId,
  donorId: INTAKE_BOOKED.donorId,
  pointId: INTAKE_POINT_ID,
  donatedAt: '2026-12-14T15:12:00Z',
};
export const INTAKE_DONATION_ETAG = '"1"';

const LIST = '/api/v1/appointments';
const DONATION = `${LIST}/${INTAKE_BOOKED.appointmentId}/donation`;
const problem = (code: string, status: number, title: string, detail: string, instance: string, more: Partial<Problem> = {}): Problem => ({
  type: `https://yawar.ec/problems/${code}`,
  title,
  status,
  detail,
  instance,
  ...more,
});

/** 400 of the list: the date is more than one day from today by the database clock. */
export const PROBLEM_INTAKE_INVALID_DATE = problem('invalid-request', 400, 'Datos no válidos', 'Revisa los datos enviados.', LIST, { fields: ['date'] });
/** 400 of the recording: the id is not a UUID. */
export const PROBLEM_INTAKE_INVALID_REQUEST = problem('invalid-request', 400, 'Datos no válidos', 'Revisa los datos enviados.', DONATION, { fields: ['id'] });
/** 404 of the list. */
export const PROBLEM_INTAKE_POINT_NOT_FOUND = problem('point-not-found', 404, 'Punto no encontrado', 'No existe un punto de donación con ese id.', LIST);
/** 409 of the recording: COMPLETED already, by another request or the same key of another staff member. */
export const PROBLEM_DONATION_ALREADY_RECORDED = problem('donation-already-recorded', 409, 'Donación ya registrada', 'La donación de esta cita ya fue registrada.', DONATION);
/** 422 of the recording: the appointment is dated another local day. */
export const PROBLEM_APPOINTMENT_NOT_TODAY = problem('appointment-not-today', 422, 'La cita no es de hoy', 'Solo se puede registrar la donación de una cita del día de hoy.', DONATION);
/** 422 of the recording: mandatory donor data is missing. */
export const PROBLEM_PROFILE_INCOMPLETE = problem('profile-incomplete', 422, 'Perfil incompleto', 'Faltan datos obligatorios del donante. Complétalos antes de registrar la donación.', DONATION);
/** 422 of the recording: not eligible, with the first day the donor can donate. */
export const PROBLEM_DONATION_NOT_ELIGIBLE = problem('not-eligible', 422, 'No puedes donar aún', 'Podrá donar o reservar a partir de la fecha indicada en nextEligibleDate.', DONATION, {
  nextEligibleDate: '2027-03-04',
});
/** 422 of the recording: not eligible and the date is not known. */
export const PROBLEM_DONATION_NOT_ELIGIBLE_NO_DATE = problem('not-eligible', 422, 'No puedes donar aún', 'No cumples los requisitos para donar en esa fecha.', DONATION);
