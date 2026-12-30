import type { DonorResponse, UpdateDonorRequest } from '../donors';
import { POINT_FIXED, POINT_TEMPORARY } from './appointmentsFixtures';

/**
 * Canonical payloads of the donor profile of ms-donors (HU-03, HU-04) that matter for the preferred donation point
 * (YAW-248): the profile the screens read and the bodies of the PUT they send. The unit tests and the simulated API serve
 * these objects, and donors.contract.test.ts validates them against the OpenAPI snapshot (contracts/ms-donors.openapi.yaml).
 * Test data only: not part of the app bundle (subpath "./testing/donors").
 */

/** A point the donor saved that the list of open points no longer has (closed, or a drive that ended). */
export const POINT_GONE_ID = 'f0000000-0000-4000-8000-0000000000f1';

const BASE: DonorResponse = {
  id: 'd1000000-0000-4000-8000-000000000001',
  birthDate: '1990-05-01',
  sex: 'FEMALE',
  weightKg: 60.5,
  phone: '+593990000000',
  telegramUsername: 'yawar_donor',
  preferredChannel: 'EMAIL',
  preferredPointId: null,
  bloodType: 'O+',
  bloodTypeConfirmed: false,
  profileComplete: true,
  missingFields: [],
  nextEligibleDate: null,
  consents: [{ purpose: 'DATA_PROCESSING', policyVersion: '2026-1', grantedAt: '2026-11-20T15:00:00Z' }],
};

/** No preferred point yet: `preferredPointId` is null. */
export const DONOR_NO_POINT: DonorResponse = BASE;
/** Prefers an open fixed point. */
export const DONOR_WITH_POINT: DonorResponse = { ...BASE, preferredPointId: POINT_FIXED.id };
/** Prefers an open temporary drive. */
export const DONOR_WITH_DRIVE: DonorResponse = { ...BASE, preferredPointId: POINT_TEMPORARY.id };
/** Prefers a point that is not listed any more. */
export const DONOR_WITH_GONE_POINT: DonorResponse = { ...BASE, preferredPointId: POINT_GONE_ID };
/** A Google sign-up that has not completed the profile: the point is not required for anything. */
export const DONOR_INCOMPLETE: DonorResponse = {
  ...BASE,
  birthDate: null,
  sex: null,
  weightKg: null,
  phone: null,
  telegramUsername: null,
  preferredChannel: null,
  bloodType: null,
  profileComplete: false,
  missingFields: ['birthDate', 'sex'],
  nextEligibleDate: null,
};

/**
 * The PUT replaces the whole profile ("a field left out or null is cleared"), so each body carries every editable member.
 * Choosing a point sends its id; clearing sends null.
 */
const SAVED: UpdateDonorRequest = {
  birthDate: '1990-05-01',
  sex: 'FEMALE',
  weightKg: 60.5,
  phone: '+593990000000',
  telegramUsername: 'yawar_donor',
  preferredChannel: 'EMAIL',
  bloodType: 'O+',
};
export const UPDATE_CHOOSE_POINT: UpdateDonorRequest = { ...SAVED, preferredPointId: POINT_FIXED.id };
export const UPDATE_CHOOSE_DRIVE: UpdateDonorRequest = { ...SAVED, preferredPointId: POINT_TEMPORARY.id };
export const UPDATE_CLEAR_POINT: UpdateDonorRequest = { ...SAVED, preferredPointId: null };

/**
 * The error bodies of the PUT. The schema of ms-donors (`ProblemDetail`) declares `type`, `title`, `status`, `detail`,
 * `instance` and a `properties` map, and says of the 400 that "the body names the fields". The invalid fields are therefore
 * under `properties.fields` here; whether the service flattens them to the top level (as the other services do) is an open
 * question (contracts/README.md), and the client reads both. The codes are the ones ms-donors sends (its
 * `ProblemExceptionHandler`); the OpenAPI names only some of them in its descriptions.
 */
export interface DonorProblem {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance: string;
  properties?: { fields?: string[] };
}

const problem = (status: number, code: string, title: string, detail: string, properties?: DonorProblem['properties']): DonorProblem => ({
  type: `https://yawar.ec/problems/${code}`,
  title,
  status,
  detail,
  // The schema says format uri, so a path alone (as ms-appointments sends) would not validate: an absolute URI here.
  instance: 'https://yawar.ec/api/v1/donors/me',
  ...(properties ? { properties } : {}),
});

export const PROBLEM_DONOR_INVALID_POINT = problem(400, 'invalid-profile', 'Datos no válidos', 'Revisa los datos del perfil.', { fields: ['preferredPointId'] });
export const PROBLEM_DONOR_INVALID_OTHER = problem(400, 'invalid-profile', 'Datos no válidos', 'Revisa los datos del perfil.', { fields: ['phone'] });
export const PROBLEM_DONOR_NOT_FOUND = problem(404, 'profile-not-found', 'Perfil no encontrado', 'Aún no tienes un perfil de donante: vuelve a iniciar sesión.');
export const PROBLEM_DONOR_CONCURRENT = problem(409, 'concurrent-change', 'Cambio simultáneo', 'Los datos cambiaban al mismo tiempo y no se guardó nada. Repite la operación.');
export const PROBLEM_DONOR_STALE = problem(412, 'stale-profile', 'El perfil cambió', 'Tu perfil cambió mientras lo editabas. Vuelve a cargarlo y repite el cambio.');
export const PROBLEM_DONOR_IF_MATCH_REQUIRED = problem(428, 'if-match-required', 'Falta If-Match', 'Envía en If-Match la versión que estás editando.');

/** The open correction requests of GET /donors/blood-type-corrections, oldest first (YAW-431). */
export const PENDING_CORRECTIONS = [
  { donorId: 'd1000000-0000-4000-8000-0000000000a1', requestedAt: '2026-12-13T15:00:00Z' },
  { donorId: 'd1000000-0000-4000-8000-0000000000b2', requestedAt: '2026-12-14T13:30:00Z' },
];
/** The errors of PUT /donors/{donorId}/blood-type, in the words of ms-donors. */
export const PROBLEM_CONFIRM_DONOR_NOT_FOUND = problem(404, 'profile-not-found', 'Perfil no encontrado', 'No existe un donante con ese id.');
export const PROBLEM_BLOOD_TYPE_CONFLICT = problem(409, 'blood-type-conflict', 'Cambio simultáneo', 'El perfil del donante cambió al mismo tiempo. Repite la confirmación.');
