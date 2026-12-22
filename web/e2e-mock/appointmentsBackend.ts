import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { BrowserContext, Page, Route } from '@playwright/test';
import type { PointResponse } from '@yawar/shared';
import { POINT_FIXED, POINT_NO_SLOTS, POINT_TEMPORARY } from '@yawar/shared/testing';
import { validateAgainstSchema, type OpenApiDocument } from '../../shared/src/testing/openapiSchema';
import { checkProblemText, reportViolation } from './contractGuard';

const { load } = createRequire(import.meta.url)('js-yaml') as { load: (text: string) => unknown };
const CONTRACT = load(readFileSync(new URL('../../contracts/ms-appointments.openapi.yaml', import.meta.url), 'utf8')) as OpenApiDocument;

/**
 * The instant both sides take as "now": the service decides what is in the past by it, and the tests fix the clock of the page
 * to it (`page.clock.setFixedTime`), so no scenario starts to fail the day after the slots of the fixtures. It is Saturday
 * 12 December 2026, 10:00 in Ecuador: the slots of Monday the 14th are in the future.
 */
export const APPOINTMENTS_NOW = '2026-12-12T15:00:00Z';

const ORIGIN = 'http://localhost:5173';
const KEY_PATTERN = /^[A-Za-z0-9._:-]{8,64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What the app asked of the simulated ms-appointments, for the assertions of a test. */
export interface AppointmentCall {
  method: string;
  path: string;
  idempotencyKey: string | undefined;
  ifMatch: string | undefined;
  body: unknown;
}

export interface StoredAppointment {
  id: string;
  pointId: string;
  pointName: string;
  pointAddress: string;
  slotId: string;
  startsAt: string;
  status: 'BOOKED' | 'CANCELLED' | 'COMPLETED' | 'NO_SHOW';
  cancelReason?: 'DONOR' | 'POINT_CLOSED';
  version: number;
}

export interface AppointmentsBackend {
  /** Serves the same service (one state) to another page too: the staff member and the donor of one scenario. Add it after mockBackend of that page. */
  attach(other: Page | BrowserContext): Promise<void>;
  calls: AppointmentCall[];
  /** Every appointment of the donor, any status, oldest created first. */
  appointments(): StoredAppointment[];
  /** The appointments of the donor that hold a place (status BOOKED). */
  active(): StoredAppointment[];
  /** Places left in a slot. */
  free(slotId: string): number;
  /** Another donor takes one place of the slot (the one the app is about to confirm, for a 409 slot-full). */
  takeElsewhere(slotId: string): void;
  /** The donor already booked this slot before the test started: takes a place and appears in "Mis citas". */
  seed(slotId: string): StoredAppointment;
  /** The next `times` bookings answer 409 donor-not-ready (the profile has not reached the service), then it is ready. */
  donorNotReady(times: number): void;
  /** Until cleared with null, booking and moving answer 422 not-eligible with this local date (yyyy-mm-dd). */
  notEligibleUntil(date: string | null, withDate?: boolean): void;
  /** The next `times` writes (POST, PUT or DELETE) answer 503 busy-try-again with Retry-After, and change nothing. */
  busy(times: number): void;
  /** The next POST is applied, but the connection drops before the app gets the answer. */
  loseNextPostAnswer(): void;
  /** The next POST waits this long before the server looks at it (the request is in flight meanwhile). */
  delayNextPost(milliseconds: number): void;
  /** Another device changed the appointment: its version moves on, so the ETag the app holds is stale. */
  editElsewhere(id: string): void;
  /** The same appointment as `GET /appointments/me` would serve it, with its ETag. */
  etagOf(id: string): string | undefined;
  /** Responses that did not match the OpenAPI snapshot: a bug of the mock or of the contract, so a test expects none. */
  violations(): string[];
  /** Moves the clock of the service (the database): the day the intake list and the recording call "today". */
  setNow(instant: string): void;
  /** The donations the service stored. */
  donations(): StoredDonation[];
  /** The Idempotency-Keys the service holds for recordings. */
  donationKeys(): string[];
  /** The profile of the donor lacks mandatory data (or has it again with false): the list says so, recording answers 422. */
  profileIncomplete(flag?: boolean): void;
  /** The donor may not donate today: the list says so, recording answers 422 not-eligible with the date when given. */
  notEligibleToday(nextEligibleDate?: string | null): void;
  /** The profile of the donor has not reached the service: recording answers 409 donor-not-ready until set back. */
  donorNotReadyToDonate(flag?: boolean): void;
  /** A job marked the appointment as no-show. */
  markNoShow(id: string): void;
  /** A colleague recorded the donation of the appointment before the app did. */
  recordElsewhere(id: string): void;
}

export interface StoredDonation {
  donationId: string;
  appointmentId: string;
  donatedAt: string;
  /** Subject of the token that recorded it. */
  staff: string;
}

interface Options {
  origin?: string;
  /** The points to serve; default: the three open canonical ones. Cloned: booking changes the copy. */
  points?: PointResponse[];
  now?: string;
}

/** The detail of a 422 not-eligible: it speaks of the date only when the answer carries one. */
const NOT_ELIGIBLE = (withDate: boolean) => (withDate ? 'Podrá donar o reservar a partir de la fecha indicada en nextEligibleDate.' : 'No cumples los requisitos para donar en esa fecha.');

const problemBody = (status: number, code: string, title: string, detail: string, path: string, extra: Record<string, unknown> = {}) => ({
  type: `https://yawar.ec/problems/${code}`,
  title,
  status,
  detail,
  instance: path,
  ...extra,
});

/**
 * A simulated ms-appointments behind the gateway of a test, with the state a booking needs: places per slot (a booking takes
 * one, a cancel gives it back), one active appointment per donor, versions as strong ETags, and the Idempotency-Key store. Add
 * it AFTER `mockBackend`: its routes take priority for /api/v1/appointments and /api/v1/donation-points, everything else is
 * handed on to the first one.
 *
 * The rules are written by hand from the descriptions of contracts/ms-appointments.openapi.yaml, not by calling the client
 * of the app; every body it serves is checked against that snapshot (`violations()`).
 */
export async function appointmentsBackend(page: Page | BrowserContext, { origin = ORIGIN, points = [POINT_FIXED, POINT_TEMPORARY, POINT_NO_SLOTS], now: startsAt = APPOINTMENTS_NOW }: Options = {}): Promise<AppointmentsBackend> {
  // The clock of the database: it can move on (`setNow`), because a donation is recorded on the day of the appointment.
  let now = startsAt;
  const CORS = {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'authorization,content-type,if-match,accept,idempotency-key',
    'Access-Control-Allow-Methods': 'GET,PUT,POST,DELETE,OPTIONS',
    'Access-Control-Expose-Headers': 'ETag,Location,X-Data-Age,Retry-After',
  };
  const store = points.map((point) => structuredClone(point));
  const calls: AppointmentCall[] = [];
  const records: StoredAppointment[] = [];
  const violations: string[] = [];
  /** Idempotency-Key -> the slot it was used for and the appointment it created. */
  const keys = new Map<string, { slotId: string; appointmentId: string }>();
  let notReady = 0;
  let ineligible: { date: string; withDate: boolean } | null = null;
  let busyLeft = 0;
  let loseAnswer = false;
  let postDelayMs = 0;
  let counter = 0;

  const findSlot = (slotId: string) => {
    for (const point of store) {
      const slot = point.freeSlots.find((entry) => entry.id === slotId);
      if (slot) return { point, slot };
    }
    return undefined;
  };
  const started = (startsAt: string) => Date.parse(startsAt) <= Date.parse(now);
  const etag = (record: StoredAppointment) => `"${record.version}"`;
  const bodyOf = (record: StoredAppointment) => ({
    id: record.id,
    pointId: record.pointId,
    pointName: record.pointName,
    pointAddress: record.pointAddress,
    slotId: record.slotId,
    startsAt: record.startsAt,
    status: record.status,
    // The snapshot lists the reasons without null: the field is left out unless the appointment was cancelled.
    cancelReason: record.cancelReason ?? null,
    etag: etag(record),
  });
  const create = (slotId: string): StoredAppointment => {
    const found = findSlot(slotId)!;
    found.slot.free -= 1;
    counter += 1;
    const record: StoredAppointment = {
      id: `b2000000-0000-4000-8000-${String(counter).padStart(12, '0')}`,
      pointId: found.point.id,
      pointName: found.point.name,
      pointAddress: found.point.address,
      slotId,
      startsAt: found.slot.startsAt,
      status: 'BOOKED',
      version: 0,
    };
    records.push(record);
    return record;
  };
  /** The donor of the appointments of the mock (the one that books), as the intake list names it: by id only. */
  const donations: StoredDonation[] = [];
  /** Idempotency-Key of a donation -> the appointment it was used for and the staff member (subject of the token) who sent it. */
  const donationKeys = new Map<string, { appointmentId: string; staff: string }>();
  let profileComplete = true;
  let eligibleToday = true;
  let nextEligible: string | null = null;
  let donorReady = true;
  let donationCounter = 0;
  /** The appointment is completed and its donation stored: the version moves on, like the service does. */
  const complete = (record: StoredAppointment, staff: string): StoredDonation => {
    donationCounter += 1;
    const donation: StoredDonation = {
      donationId: `e1000000-0000-4000-8000-${String(donationCounter).padStart(12, '0')}`,
      appointmentId: record.id,
      donatedAt: new Date(Date.parse(now)).toISOString().replace('.000Z', 'Z'),
      staff,
    };
    donations.push(donation);
    Object.assign(record, { status: 'COMPLETED', version: record.version + 1 });
    return donation;
  };
  const check = (schema: string, body: unknown, where: string) => {
    for (const problem of validateAgainstSchema(CONTRACT, schema, body)) {
      violations.push(`${where}: ${problem}`);
      reportViolation('ms-appointments', where, problem);
    }
  };

  /**
   * What the service does when a point is closed (RN-04, HU-10 scenario 2: the product owner decided it applies, see
   * contracts/README.md question 9): the point is no longer offered and every FUTURE appointment BOOKED at it is cancelled with
   * POINT_CLOSED. Nothing else changes: the places of its slots are not given back (the point is closed) and an appointment that
   * already started, was completed or belongs to another point is left as it is.
   */
  const closePoint = (id: string) => {
    const point = store.find((entry) => entry.id === id);
    if (!point || point.status !== 'ACTIVE') return;
    point.status = 'CLOSED';
    for (const record of records) {
      if (record.pointId === id && record.status === 'BOOKED' && !started(record.startsAt)) {
        Object.assign(record, { status: 'CANCELLED', cancelReason: 'POINT_CLOSED', version: record.version + 1 });
      }
    }
  };

  const handler = async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    // The staff member's PUT with status CLOSED is answered by mockBackend (its store of points); this service applies its own
    // side of the rule first. Only a PUT that carries If-Match closes (the real one answers 428 without it); a 412 is not simulated.
    const closing = method === 'PUT' ? /^\/api\/v1\/donation-points\/([^/]+)$/.exec(path)?.[1] : undefined;
    if (closing !== undefined) {
      const update = request.postDataJSON() as { status?: string } | null;
      if (update?.status === 'CLOSED' && request.headers()['if-match'] !== undefined) closePoint(decodeURIComponent(closing));
      return route.fallback();
    }
    const mine = path === '/api/v1/donation-points' || path === '/api/v1/appointments' || path.startsWith('/api/v1/appointments/');
    // Preflights and every other path (Keycloak, donors, staff points) belong to mockBackend.
    if (!mine || method === 'OPTIONS') return route.fallback();
    if (path === '/api/v1/donation-points' && method !== 'GET') return route.fallback();

    const headers = request.headers();
    const body = request.postDataJSON() as Record<string, unknown> | null;
    calls.push({ method, path, idempotencyKey: headers['idempotency-key'], ifMatch: headers['if-match'], body });

    const reply = (status: number, payload: unknown | undefined, extra: Record<string, string> = {}) =>
      route.fulfill({
        status,
        headers: { ...CORS, ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }), ...extra },
        body: payload === undefined ? undefined : JSON.stringify(payload),
      });
    const refuse = (status: number, code: string, title: string, detail: string, extra: Record<string, unknown> = {}, headersOut: Record<string, string> = {}) => {
      const payload = problemBody(status, code, title, detail, path, extra);
      check('Problem', payload, `${method} ${path} ${status}`);
      checkProblemText('ms-appointments', `${method} ${path}`, payload);
      return route.fulfill({
        status,
        headers: { ...CORS, 'Content-Type': 'application/problem+json', ...headersOut },
        body: JSON.stringify(payload),
      });
    };
    const ok = (status: number, record: StoredAppointment, extra: Record<string, string> = {}) => {
      const payload = bodyOf(record);
      check('AppointmentResponse', payload, `${method} ${path} ${status}`);
      return reply(status, payload, { ETag: etag(record), ...extra });
    };

    if (!headers.authorization?.startsWith('Bearer ')) return route.fulfill({ status: 401, headers: CORS });

    // --- GET /donation-points: the open points with the places that are left now.
    if (path === '/api/v1/donation-points') {
      const size = Number(url.searchParams.get('size') ?? 20);
      const requested = Number(url.searchParams.get('page') ?? 0);
      if (!Number.isInteger(size) || size < 1 || size > 50 || !Number.isInteger(requested) || requested < 0) {
        return refuse(400, 'invalid-request', 'Datos no válidos', 'Revisa los datos enviados.', { fields: ['size'] });
      }
      const open = store.filter((point) => point.status === 'ACTIVE').sort((a, b) => a.name.localeCompare(b.name, 'es'));
      const payload = { page: requested, size, hasNext: (requested + 1) * size < open.length, items: open.slice(requested * size, (requested + 1) * size) };
      check('PointPageResponse', payload, 'GET /donation-points');
      return reply(200, payload);
    }

    // --- GET /appointments/me
    if (path === '/api/v1/appointments/me' && method === 'GET') {
      const size = Number(url.searchParams.get('size') ?? 20);
      const requested = Number(url.searchParams.get('page') ?? 0);
      if (!Number.isInteger(size) || size < 1 || size > 50 || !Number.isInteger(requested) || requested < 0) {
        return refuse(400, 'invalid-request', 'Datos no válidos', 'Revisa los datos enviados.', { fields: ['size'] });
      }
      const newestFirst = [...records].sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));
      const payload = {
        page: requested,
        size,
        hasNext: (requested + 1) * size < newestFirst.length,
        items: newestFirst.slice(requested * size, (requested + 1) * size).map(bodyOf),
      };
      check('AppointmentPageResponse', payload, 'GET /appointments/me');
      return reply(200, payload);
    }

    // --- GET /appointments (intake list, role recruitment only: not even the administrator)
    if (path === '/api/v1/appointments' && method === 'GET') {
      if (!rolesOf(headers.authorization).includes('recruitment')) return route.fulfill({ status: 403, headers: CORS });
      const pointId = url.searchParams.get('pointId');
      const date = url.searchParams.get('date');
      const size = Number(url.searchParams.get('size') ?? 20);
      const requested = Number(url.searchParams.get('page') ?? 0);
      if (pointId === null || !UUID.test(pointId)) return refuse(400, 'invalid-request', 'Datos no válidos', 'Revisa los datos enviados.', { fields: ['pointId'] });
      if (date === null || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return refuse(400, 'invalid-request', 'Datos no válidos', 'Revisa los datos enviados.', { fields: ['date'] });
      if (!Number.isInteger(size) || size < 1 || size > 50 || !Number.isInteger(requested) || requested < 0) {
        return refuse(400, 'invalid-request', 'Datos no válidos', 'Revisa los datos enviados.', { fields: ['size'] });
      }
      // Today by the clock of the database, the day before or the day after: nothing else.
      const today = localDay(now);
      if (date !== shiftDay(today, -1) && date !== today && date !== shiftDay(today, 1)) {
        return refuse(400, 'invalid-request', 'Datos no válidos', 'Revisa los datos enviados.', { fields: ['date'] });
      }
      if (!store.some((point) => point.id === pointId)) return refuse(404, 'point-not-found', 'Punto no encontrado', 'No existe un punto de donación con ese id.');
      const lines = records
        .filter((record) => record.pointId === pointId && record.status !== 'CANCELLED' && localDay(record.startsAt) === date)
        .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
      const payload = {
        page: requested,
        size,
        hasNext: (requested + 1) * size < lines.length,
        items: lines.slice(requested * size, (requested + 1) * size).map((record) => {
          // Like the service: the field is left out until the donation exists, never sent as null.
          const donationId = donations.find((donation) => donation.appointmentId === record.id)?.donationId;
          return {
            appointmentId: record.id,
            donorId: DONOR_ID,
            startsAt: record.startsAt,
            status: record.status,
            profileComplete: profileComplete,
            eligibleToday: eligibleToday,
            ...(donationId === undefined ? {} : { donationId }),
          };
        }),
      };
      check('IntakePageResponse', payload, 'GET /appointments');
      return reply(200, payload);
    }

    // --- POST /appointments/{id}/donation (role recruitment only)
    const donationOf = /^\/api\/v1\/appointments\/([^/]+)\/donation$/.exec(path)?.[1];
    if (donationOf !== undefined && method === 'POST') {
      const staff = claimsOf(headers.authorization);
      if (!staff.roles.includes('recruitment')) return route.fulfill({ status: 403, headers: CORS });
      const key = headers['idempotency-key'];
      if (key === undefined || key.trim() === '') return refuse(400, 'idempotency-key-required', 'Falta Idempotency-Key', 'Envía en Idempotency-Key un valor único por reserva (por ejemplo un UUID).');
      if (!KEY_PATTERN.test(key)) return refuse(400, 'idempotency-key-invalid', 'Idempotency-Key no válido', 'Idempotency-Key debe tener de 8 a 64 caracteres: letras, dígitos y . _ : -');
      if (!UUID.test(donationOf)) return refuse(400, 'invalid-request', 'Datos no válidos', 'Revisa los datos enviados.', { fields: ['id'] });

      if (postDelayMs > 0) {
        const wait = postDelayMs;
        postDelayMs = 0;
        await new Promise((resolve) => setTimeout(resolve, wait));
      }
      const created = (donation: StoredDonation, record: StoredAppointment) => {
        const payload = { donationId: donation.donationId, appointmentId: donation.appointmentId, donorId: DONOR_ID, pointId: record.pointId, donatedAt: donation.donatedAt };
        check('DonationResponse', payload, `POST ${path} 201`);
        return reply(201, payload, { ETag: etag(record) });
      };
      const seen = donationKeys.get(key);
      if (seen) {
        // The same key: the same staff member gets the stored donation again; another one is told it is recorded already; another
        // appointment is a mistake.
        if (seen.appointmentId !== donationOf) return refuse(422, 'idempotency-key-reused', 'Idempotency-Key ya usado', 'Esa Idempotency-Key ya se usó para otra operación. Usa una nueva clave.');
        if (seen.staff !== staff.sub) return refuse(409, 'donation-already-recorded', 'Donación ya registrada', 'La donación de esta cita ya fue registrada.');
        return created(donations.find((donation) => donation.appointmentId === donationOf)!, records.find((record) => record.id === donationOf)!);
      }
      if (busyLeft > 0) {
        busyLeft -= 1;
        return refuse(503, 'busy-try-again', 'Servicio ocupado', 'El recurso está ocupado. Repite la solicitud en un momento.', {}, { 'Retry-After': '1' });
      }
      const record = records.find((entry) => entry.id === donationOf);
      if (!record) return refuse(404, 'appointment-not-found', 'Cita no encontrada', 'No existe una cita con ese id.');
      if (record.status === 'COMPLETED') return refuse(409, 'donation-already-recorded', 'Donación ya registrada', 'La donación de esta cita ya fue registrada.');
      if (record.status !== 'BOOKED') return refuse(409, 'appointment-not-bookable-state', 'La cita ya no se puede cambiar', 'Solo una cita reservada se puede cancelar, mover o completar con una donación.');
      if (!donorReady) return refuse(409, 'donor-not-ready', 'Perfil aún no disponible', 'El perfil todavía no está listo para esta operación. Intenta de nuevo en unos segundos.', {}, { 'Retry-After': '1' });
      if (localDay(record.startsAt) !== localDay(now)) return refuse(422, 'appointment-not-today', 'La cita no es de hoy', 'Solo se puede registrar la donación de una cita del día de hoy.');
      if (!profileComplete) return refuse(422, 'profile-incomplete', 'Perfil incompleto', 'Faltan datos obligatorios del donante. Complétalos antes de registrar la donación.');
      if (!eligibleToday) {
        return refuse(422, 'not-eligible', 'No puedes donar aún', NOT_ELIGIBLE(nextEligible !== null), nextEligible === null ? {} : { nextEligibleDate: nextEligible });
      }
      const donation = complete(record, staff.sub);
      donationKeys.set(key, { appointmentId: record.id, staff: staff.sub });
      if (loseAnswer) {
        loseAnswer = false;
        return route.abort('connectionreset');
      }
      return created(donation, record);
    }

    // --- POST /appointments
    if (path === '/api/v1/appointments' && method === 'POST') {
      const key = headers['idempotency-key'];
      if (key === undefined) return refuse(400, 'idempotency-key-required', 'Falta Idempotency-Key', 'Envía en Idempotency-Key un valor único por reserva (por ejemplo un UUID).');
      if (!KEY_PATTERN.test(key)) return refuse(400, 'idempotency-key-invalid', 'Idempotency-Key no válido', 'Idempotency-Key debe tener de 8 a 64 caracteres: letras, dígitos y . _ : -');
      const wrong = validateAgainstSchema(CONTRACT, 'AppointmentRequest', body);
      if (wrong.length > 0 || typeof body?.slotId !== 'string' || !UUID.test(body.slotId)) {
        return refuse(400, 'invalid-request', 'Datos no válidos', 'Revisa los datos enviados.', { fields: ['slotId'] });
      }
      const slotId = body.slotId;

      if (postDelayMs > 0) {
        const wait = postDelayMs;
        postDelayMs = 0;
        await new Promise((resolve) => setTimeout(resolve, wait));
      }
      // The same key: the same slot gives the stored answer again and takes no second place; another slot is a mistake.
      const seen = keys.get(key);
      if (seen) {
        if (seen.slotId !== slotId) return refuse(422, 'idempotency-key-reused', 'Idempotency-Key ya usado', 'Esa Idempotency-Key ya se usó para otra operación. Usa una nueva clave.');
        const stored = records.find((record) => record.id === seen.appointmentId)!;
        return ok(201, stored, { Location: `/api/v1/appointments/${stored.id}` });
      }
      if (busyLeft > 0) {
        busyLeft -= 1;
        return refuse(503, 'busy-try-again', 'Servicio ocupado', 'El recurso está ocupado. Repite la solicitud en un momento.', {}, { 'Retry-After': '1' });
      }
      const found = findSlot(slotId);
      if (!found) return refuse(404, 'slot-not-found', 'Horario no encontrado', 'No existe un horario con ese id.');
      if (notReady > 0) {
        notReady -= 1;
        // The contract says Retry-After: 5; the mock says 1 so that the scenarios do not wait.
        return refuse(409, 'donor-not-ready', 'Perfil aún no disponible', 'El perfil todavía no está listo para esta operación. Intenta de nuevo en unos segundos.', {}, { 'Retry-After': '1' });
      }
      if (started(found.slot.startsAt)) return refuse(422, 'slot-in-the-past', 'Horario ya iniciado', 'Ese horario ya comenzó.');
      if (found.point.status !== 'ACTIVE') return refuse(422, 'point-closed', 'Punto cerrado', 'El punto está cerrado: no se puede modificar ni ofrecer para citas.');
      if (ineligible) {
        return refuse(422, 'not-eligible', 'No puedes donar aún', NOT_ELIGIBLE(ineligible.withDate), ineligible.withDate ? { nextEligibleDate: ineligible.date } : {});
      }
      if (records.some((record) => record.status === 'BOOKED')) {
        return refuse(409, 'already-booked', 'Ya tienes una cita', 'Ya tienes una cita activa o una cita ese día.');
      }
      if (found.slot.free <= 0) {
        return refuse(409, 'slot-full', 'Horario completo', 'Ya no quedan lugares en ese horario.', {}, { 'Retry-After': '5' });
      }
      const record = create(slotId);
      keys.set(key, { slotId, appointmentId: record.id });
      if (loseAnswer) {
        loseAnswer = false;
        return route.abort('connectionreset');
      }
      return ok(201, record, { Location: `/api/v1/appointments/${record.id}` });
    }

    // --- /appointments/{id}
    const id = /^\/api\/v1\/appointments\/([^/]+)$/.exec(path)?.[1];
    if (id !== undefined) {
      if (!UUID.test(id)) return refuse(400, 'invalid-request', 'Datos no válidos', 'Revisa los datos enviados.', { fields: ['id'] });
      const record = records.find((entry) => entry.id === id);

      if (method === 'GET') {
        return record ? ok(200, record) : refuse(404, 'appointment-not-found', 'Cita no encontrada', 'No existe una cita con ese id.');
      }

      if (method === 'PUT') {
        const wrong = validateAgainstSchema(CONTRACT, 'AppointmentRequest', body);
        if (wrong.length > 0 || typeof body?.slotId !== 'string' || !UUID.test(body.slotId)) {
          return refuse(400, 'invalid-request', 'Datos no válidos', 'Revisa los datos enviados.', { fields: ['slotId'] });
        }
        if (headers['if-match'] === undefined) return refuse(428, 'if-match-required', 'Falta If-Match', 'Envía en If-Match la versión que estás editando.');
        if (!record) return refuse(404, 'appointment-not-found', 'Cita no encontrada', 'No existe una cita con ese id.');
        // Only the strong form "<version>" of the current version matches.
        if (headers['if-match'] !== etag(record)) return refuse(412, 'stale-appointment', 'La cita cambió', 'La cita cambió desde que la leíste. Vuelve a cargarla y repite el cambio.');
        if (busyLeft > 0) {
          busyLeft -= 1;
          return refuse(503, 'busy-try-again', 'Servicio ocupado', 'El recurso está ocupado. Repite la solicitud en un momento.', {}, { 'Retry-After': '1' });
        }
        if (record.status !== 'BOOKED') return refuse(409, 'appointment-not-bookable-state', 'La cita ya no se puede cambiar', 'Solo una cita reservada se puede cancelar, mover o completar con una donación.');
        const target = findSlot(body.slotId);
        if (!target) return refuse(404, 'slot-not-found', 'Horario no encontrado', 'No existe un horario con ese id.');
        if (target.slot.id === record.slotId) return ok(200, record);
        if (started(record.startsAt) || started(target.slot.startsAt)) return refuse(422, 'slot-in-the-past', 'Horario ya iniciado', 'Ese horario ya comenzó.');
        if (target.point.status !== 'ACTIVE') return refuse(422, 'point-closed', 'Punto cerrado', 'El punto está cerrado: no se puede modificar ni ofrecer para citas.');
        if (ineligible) {
          return refuse(422, 'not-eligible', 'No puedes donar aún', NOT_ELIGIBLE(ineligible.withDate), ineligible.withDate ? { nextEligibleDate: ineligible.date } : {});
        }
        if (target.slot.free <= 0) return refuse(409, 'slot-full', 'Horario completo', 'Ya no quedan lugares en ese horario.', {}, { 'Retry-After': '5' });
        // One transaction: the old place is freed and the new one taken.
        const old = findSlot(record.slotId);
        if (old) old.slot.free += 1;
        target.slot.free -= 1;
        Object.assign(record, {
          pointId: target.point.id,
          pointName: target.point.name,
          pointAddress: target.point.address,
          slotId: target.slot.id,
          startsAt: target.slot.startsAt,
          version: record.version + 1,
        });
        return ok(200, record);
      }

      if (method === 'DELETE') {
        if (!record) return refuse(404, 'appointment-not-found', 'Cita no encontrada', 'No existe una cita con ese id.');
        // Idempotent: cancelling a cancelled appointment answers 204 again.
        if (record.status === 'CANCELLED') return reply(204, undefined);
        if (busyLeft > 0) {
          busyLeft -= 1;
          return refuse(503, 'busy-try-again', 'Servicio ocupado', 'El recurso está ocupado. Repite la solicitud en un momento.', {}, { 'Retry-After': '1' });
        }
        if (record.status !== 'BOOKED') return refuse(409, 'appointment-not-bookable-state', 'La cita ya no se puede cambiar', 'Solo una cita reservada se puede cancelar, mover o completar con una donación.');
        if (started(record.startsAt)) return refuse(422, 'slot-in-the-past', 'Horario ya iniciado', 'Ese horario ya comenzó.');
        const held = findSlot(record.slotId);
        if (held) held.slot.free += 1;
        Object.assign(record, { status: 'CANCELLED', cancelReason: 'DONOR', version: record.version + 1 });
        return reply(204, undefined);
      }
    }

    return route.fallback();
  };
  await page.route('http://localhost:8000/**', handler);

  return {
    attach: (other) => other.route('http://localhost:8000/**', handler),
    calls,
    appointments: () => records,
    active: () => records.filter((record) => record.status === 'BOOKED'),
    free: (slotId) => findSlot(slotId)?.slot.free ?? 0,
    takeElsewhere: (slotId) => {
      const found = findSlot(slotId);
      if (!found) throw new Error(`No slot ${slotId} in the mock`);
      found.slot.free -= 1;
    },
    seed: (slotId) => {
      if (!findSlot(slotId)) throw new Error(`No slot ${slotId} in the mock`);
      return create(slotId);
    },
    donorNotReady: (times) => {
      notReady = times;
    },
    notEligibleUntil: (date, withDate = true) => {
      ineligible = date === null ? null : { date, withDate };
    },
    busy: (times) => {
      busyLeft = times;
    },
    loseNextPostAnswer: () => {
      loseAnswer = true;
    },
    delayNextPost: (milliseconds) => {
      postDelayMs = milliseconds;
    },
    editElsewhere: (id) => {
      const record = records.find((entry) => entry.id === id);
      if (!record) throw new Error(`No appointment ${id} in the mock`);
      record.version += 1;
    },
    etagOf: (id) => {
      const record = records.find((entry) => entry.id === id);
      return record ? etag(record) : undefined;
    },
    violations: () => violations,
    setNow: (instant) => {
      now = instant;
    },
    donations: () => donations,
    donationKeys: () => [...donationKeys.keys()],
    profileIncomplete: (flag = true) => {
      profileComplete = !flag;
    },
    notEligibleToday: (nextEligibleDate = null) => {
      eligibleToday = false;
      nextEligible = nextEligibleDate;
    },
    donorNotReadyToDonate: (flag = true) => {
      donorReady = !flag;
    },
    markNoShow: (id) => {
      const record = records.find((entry) => entry.id === id);
      if (!record) throw new Error(`No appointment ${id} in the mock`);
      Object.assign(record, { status: 'NO_SHOW', version: record.version + 1 });
    },
    recordElsewhere: (id) => {
      const record = records.find((entry) => entry.id === id);
      if (!record) throw new Error(`No appointment ${id} in the mock`);
      complete(record, 'another-staff-member');
    },
  };
}

/** The roles and the subject of the token, read the way a gateway does: the payload only, the signature is not the mock's business. */
function claimsOf(authorization: string | undefined): { roles: string[]; sub: string } {
  const payload = authorization?.slice('Bearer '.length).split('.')[1];
  if (!payload) return { roles: [], sub: '' };
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { realm_access?: { roles?: string[] }; sub?: string };
  return { roles: claims.realm_access?.roles ?? [], sub: claims.sub ?? '' };
}
const rolesOf = (authorization: string | undefined) => claimsOf(authorization).roles;

/** The local day (America/Guayaquil, UTC-5 all year) of an instant, yyyy-mm-dd. */
const localDay = (instant: string) => new Date(Date.parse(instant) - 5 * 3_600_000).toISOString().slice(0, 10);
const shiftDay = (day: string, days: number) => new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The donor that the appointments of the mock belong to, as the intake list gives it: an id and nothing else. */
const DONOR_ID = 'd1000000-0000-4000-8000-000000000001';
