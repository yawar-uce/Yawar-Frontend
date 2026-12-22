import type {
  CreatePointRequest,
  FreeSlot,
  PointPageResponse,
  PointResponse,
  Problem,
  UpdatePointRequest,
} from '../points';

/**
 * Canonical payloads of ms-appointments, in one place. The simulated API of the end-to-end tests (web/e2e-mock) and the
 * unit tests serve these same objects, so a change of the contract is made in one place. Test data only: not part of the app bundle (see the "./testing" export).
 *
 * Day references: 2026-12-14 is a Monday. Ecuador is UTC-5 with no DST, so a slot at 00:00Z is 19:00 of the day before there.
 */

const slot = (id: string, startsAt: string, capacity: number, free: number): FreeSlot => ({ id, startsAt, capacity, free });

/** A fixed point whose Friday evening window crosses midnight UTC: its last slots are on the next UTC day. */
export const POINT_FIXED: PointResponse = {
  id: '3f1b6a52-8c1e-4d6f-9a57-0b6f6c1d2e01',
  name: 'Cruz Roja Quito',
  address: 'Av. Colombia y Elia Liut, Quito',
  lat: -0.2102,
  lon: -78.5043,
  type: 'FIXED',
  validFrom: null,
  validTo: null,
  status: 'ACTIVE',
  schedules: [
    { dayOfWeek: 'MONDAY', opens: '08:00:00', closes: '12:00:00', slotMinutes: 30, capacity: 4 },
    { dayOfWeek: 'TUESDAY', opens: '08:00:00', closes: '12:00:00', slotMinutes: 30, capacity: 4 },
    { dayOfWeek: 'WEDNESDAY', opens: '08:00:00', closes: '12:00:00', slotMinutes: 30, capacity: 4 },
    { dayOfWeek: 'THURSDAY', opens: '08:00:00', closes: '12:00:00', slotMinutes: 30, capacity: 4 },
    { dayOfWeek: 'FRIDAY', opens: '08:00:00', closes: '12:00:00', slotMinutes: 30, capacity: 4 },
    { dayOfWeek: 'FRIDAY', opens: '14:00:00', closes: '20:00:00', slotMinutes: 30, capacity: 4 },
    { dayOfWeek: 'SATURDAY', opens: '09:00:00', closes: '13:00:00', slotMinutes: 60, capacity: 6 },
  ],
  freeSlots: [
    // Monday 14 December 2026, 08:00 and 08:30 in Ecuador.
    slot('a1000000-0000-4000-8000-000000000001', '2026-12-14T13:00:00Z', 4, 3),
    slot('a1000000-0000-4000-8000-000000000002', '2026-12-14T13:30:00Z', 4, 1),
    // Friday 18 December: 18:30 local is 23:30Z; 19:00 and 19:30 local are already the 19th in UTC, still Friday in Ecuador.
    slot('a1000000-0000-4000-8000-000000000003', '2026-12-18T23:30:00Z', 4, 2),
    slot('a1000000-0000-4000-8000-000000000004', '2026-12-19T00:00:00Z', 4, 4),
    slot('a1000000-0000-4000-8000-000000000005', '2026-12-19T00:30:00Z', 4, 1),
  ],
};

/** A temporary drive with validity dates and a single weekly window. */
export const POINT_TEMPORARY: PointResponse = {
  id: '3f1b6a52-8c1e-4d6f-9a57-0b6f6c1d2e02',
  name: 'Jornada Universidad Central',
  address: 'Av. América y Universitaria, Quito',
  lat: -0.2009,
  lon: -78.5036,
  type: 'TEMPORARY',
  status: 'ACTIVE',
  validFrom: '2026-12-14',
  validTo: '2026-12-18',
  schedules: [
    { dayOfWeek: 'MONDAY', opens: '09:00:00', closes: '15:00:00', slotMinutes: 30, capacity: 5 },
    { dayOfWeek: 'WEDNESDAY', opens: '09:00:00', closes: '15:00:00', slotMinutes: 30, capacity: 5 },
  ],
  freeSlots: [slot('a2000000-0000-4000-8000-000000000001', '2026-12-16T14:00:00Z', 5, 5)],
};

/** An open point whose slots are all taken. */
export const POINT_NO_SLOTS: PointResponse = {
  id: '3f1b6a52-8c1e-4d6f-9a57-0b6f6c1d2e03',
  name: 'Hospital Eugenio Espejo',
  address: 'Av. Gran Colombia y Yaguachi, Quito',
  lat: -0.2137,
  lon: -78.4986,
  type: 'FIXED',
  validFrom: null,
  validTo: null,
  status: 'ACTIVE',
  schedules: [{ dayOfWeek: 'THURSDAY', opens: '10:00:00', closes: '14:00:00', slotMinutes: 60, capacity: 2 }],
  freeSlots: [],
};

/** A point of the second page. */
export const POINT_SECOND_PAGE: PointResponse = {
  id: '3f1b6a52-8c1e-4d6f-9a57-0b6f6c1d2e04',
  name: 'Punto Sur Quitumbe',
  address: 'Av. Cuitahua y Quitumbe Ñan, Quito',
  lat: -0.2872,
  lon: -78.5421,
  type: 'FIXED',
  validFrom: null,
  validTo: null,
  status: 'ACTIVE',
  schedules: [{ dayOfWeek: 'SATURDAY', opens: '08:00:00', closes: '12:00:00', slotMinutes: 30, capacity: 3 }],
  freeSlots: [slot('a4000000-0000-4000-8000-000000000001', '2026-12-19T13:00:00Z', 3, 1)],
};

/** First page: three points, and another page follows. */
export const POINTS_PAGE_FIRST: PointPageResponse = {
  page: 0,
  size: 20,
  hasNext: true,
  items: [POINT_FIXED, POINT_TEMPORARY, POINT_NO_SLOTS],
};

/** Last page. */
export const POINTS_PAGE_LAST: PointPageResponse = {
  page: 1,
  size: 20,
  hasNext: false,
  items: [POINT_SECOND_PAGE],
};

/** Everything fits in one page. */
export const POINTS_PAGE_ONLY: PointPageResponse = {
  page: 0,
  size: 20,
  hasNext: false,
  items: [POINT_FIXED, POINT_TEMPORARY, POINT_NO_SLOTS],
};

/** No open points. */
export const POINTS_PAGE_EMPTY: PointPageResponse = { page: 0, size: 20, hasNext: false, items: [] };

export const PROBLEM_INVALID_REQUEST: Problem = {
  type: 'https://yawar.ec/problems/invalid-request',
  title: 'Datos no válidos',
  status: 400,
  detail: 'Revisa los datos enviados.',
  instance: '/api/v1/donation-points',
  fields: ['size'],
};

export const PROBLEM_POINT_NOT_FOUND: Problem = {
  type: 'https://yawar.ec/problems/point-not-found',
  title: 'Punto no encontrado',
  status: 404,
  detail: 'No existe un punto de donación con ese id.',
  instance: '/api/v1/donation-points/3f1b6a52-8c1e-4d6f-9a57-0b6f6c1d2eff',
};

/** A point staff closed: it keeps its data and its schedule, and offers no slots. */
export const POINT_CLOSED: PointResponse = {
  id: '3f1b6a52-8c1e-4d6f-9a57-0b6f6c1d2e05',
  name: 'Jornada Mercado Central',
  address: 'Av. Pichincha y Esmeraldas, Guayaquil',
  lat: -2.1894,
  lon: -79.8891,
  type: 'TEMPORARY',
  status: 'CLOSED',
  validFrom: '2026-12-01',
  validTo: '2026-12-05',
  schedules: [{ dayOfWeek: 'TUESDAY', opens: '08:00:00', closes: '12:00:00', slotMinutes: 30, capacity: 3 }],
  freeSlots: [],
};

/** Body of POST /api/v1/donation-points for a fixed point (times as HH:mm, which the API accepts). */
export const POINT_CREATE_FIXED: CreatePointRequest = {
  name: 'Cruz Roja Cuenca',
  address: 'Av. Loja y Remigio Crespo, Cuenca',
  lat: -2.9001,
  lon: -79.0059,
  type: 'FIXED',
  schedules: [
    { dayOfWeek: 'MONDAY', opens: '08:00', closes: '12:00', slotMinutes: 30, capacity: 4 },
    { dayOfWeek: 'MONDAY', opens: '14:00', closes: '18:00', slotMinutes: 30, capacity: 4 },
  ],
};

/** Body of POST /api/v1/donation-points for a drive with validity dates. */
export const POINT_CREATE_TEMPORARY: CreatePointRequest = {
  name: 'Jornada Colegio Mejía',
  address: 'Av. Mariana de Jesús, Quito',
  lat: -0.1807,
  lon: -78.4941,
  type: 'TEMPORARY',
  validFrom: '2026-12-14',
  validTo: '2026-12-18',
  schedules: [{ dayOfWeek: 'WEDNESDAY', opens: '09:00:00', closes: '13:00:00', slotMinutes: 60, capacity: 6 }],
};

/** Body of PUT /api/v1/donation-points/{id}: the whole editable data; the type is not part of it. */
export const POINT_UPDATE: UpdatePointRequest = {
  name: 'Cruz Roja Quito Norte',
  address: 'Av. Colombia y Elia Liut, Quito',
  lat: -0.2102,
  lon: -78.5043,
  status: 'ACTIVE',
  schedules: [{ dayOfWeek: 'MONDAY', opens: '08:00:00', closes: '12:00:00', slotMinutes: 30, capacity: 4 }],
};

/** Body of the PUT that closes the temporary drive POINT_TEMPORARY. */
export const POINT_CLOSE_TEMPORARY: UpdatePointRequest = {
  name: POINT_TEMPORARY.name,
  address: POINT_TEMPORARY.address,
  lat: POINT_TEMPORARY.lat,
  lon: POINT_TEMPORARY.lon,
  status: 'CLOSED',
  validFrom: '2026-12-14',
  validTo: '2026-12-18',
  schedules: POINT_TEMPORARY.schedules,
};

/** 400 of POST and PUT: the names of the invalid fields, sorted. */
export const PROBLEM_INVALID_POINT_REQUEST: Problem = {
  type: 'https://yawar.ec/problems/invalid-request',
  title: 'Datos no válidos',
  status: 400,
  detail: 'Revisa los datos enviados.',
  instance: '/api/v1/donation-points',
  fields: ['lat', 'name'],
};

/** 422 of POST and PUT: a business rule; `reason` is English text for logs, `detail` is for the user. */
export const PROBLEM_INVALID_POINT: Problem = {
  type: 'https://yawar.ec/problems/invalid-point',
  title: 'Datos del punto no válidos',
  status: 422,
  detail: 'Los datos del punto no cumplen las reglas de negocio.',
  instance: '/api/v1/donation-points',
  reason: 'validTo is before today',
};

/** 422 of PUT: a closed point cannot be edited. */
export const PROBLEM_POINT_CLOSED: Problem = {
  type: 'https://yawar.ec/problems/point-closed',
  title: 'Punto cerrado',
  status: 422,
  detail: 'El punto está cerrado: no se puede modificar ni ofrecer para citas.',
  instance: '/api/v1/donation-points/3f1b6a52-8c1e-4d6f-9a57-0b6f6c1d2e05',
};

/** 409 of PUT: the point was being changed at the same time; nothing was saved. */
export const PROBLEM_CONCURRENT_CHANGE: Problem = {
  type: 'https://yawar.ec/problems/concurrent-change',
  title: 'Cambio simultáneo',
  status: 409,
  detail: 'Los datos cambiaban al mismo tiempo y no se guardó nada. Repite la operación.',
  instance: '/api/v1/donation-points/3f1b6a52-8c1e-4d6f-9a57-0b6f6c1d2e01',
};

/** 412 of PUT: If-Match is not the current version. */
export const PROBLEM_STALE_POINT: Problem = {
  type: 'https://yawar.ec/problems/stale-point',
  title: 'El punto cambió',
  status: 412,
  detail: 'El punto cambió mientras lo editabas. Vuelve a cargarlo y repite el cambio.',
  instance: '/api/v1/donation-points/3f1b6a52-8c1e-4d6f-9a57-0b6f6c1d2e01',
};

/** 428 of PUT: If-Match is missing. */
export const PROBLEM_IF_MATCH_REQUIRED: Problem = {
  type: 'https://yawar.ec/problems/if-match-required',
  title: 'Falta If-Match',
  status: 428,
  detail: 'Envía en If-Match la versión que estás editando.',
  instance: '/api/v1/donation-points/3f1b6a52-8c1e-4d6f-9a57-0b6f6c1d2e01',
};

export const PROBLEM_BUSY: Problem = {
  type: 'https://yawar.ec/problems/busy-try-again',
  title: 'Servicio ocupado',
  status: 503,
  detail: 'El recurso está ocupado. Repite la solicitud en un momento.',
  instance: '/api/v1/donation-points',
};
