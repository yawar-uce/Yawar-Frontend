import type { BloodRequest, BloodRequestPage, RequestHistoryPage, RequestStatusChange } from '../distribution';
import { BANK_QUITO, INVENTORY_NOW, STAFF_ACTOR } from './inventoryFixtures';

/**
 * Canonical payloads of ms-distribution, written from contracts/ms-distribution.openapi.yaml: the unit tests and the simulated
 * service (distributionBackend.ts) serve these objects and distribution.contract.test.ts validates them against the snapshot.
 * Test data only (subpath "./testing/distribution"). The server clock is the one of the inventory fixtures: 14 December 2026,
 * 10:00 in Ecuador.
 */
export const DISTRIBUTION_NOW = INVENTORY_NOW;

export const HOSPITAL_QUITO = 'quito-hcam';
export const HOSPITAL_GUAYAQUIL = 'guayaquil-htmc';

const request = (id: string, fields: Partial<BloodRequest>): BloodRequest => ({
  // The first eight characters differ: the screens name a request by them («Solicitud a1000001»).
  id: `a10000${id}-0000-4000-8000-0000000000${id}`,
  hospitalCode: HOSPITAL_QUITO,
  bloodType: 'O_NEG',
  component: 'RBC',
  quantity: 1,
  priority: 'ROUTINE',
  status: 'PENDING',
  statusReason: null,
  pendingStep: null,
  attempts: 0,
  reservationId: null,
  reservedUntil: null,
  reservationExpiringSoon: false,
  units: [],
  createdAt: '2026-12-14T14:00:00Z',
  updatedAt: '2026-12-14T14:00:00Z',
  version: 0,
  ...fields,
});

const RESERVATION_ID = '5f8e2c0a-91a4-4f7e-8f0b-6a4f1f2d3c55';
const UNIT = { unitId: 'c1000002-0000-4000-8000-000000000002', bankId: BANK_QUITO, expiresAt: '2026-12-18T15:00:00Z' };

/** Waits its turn: nothing has been asked to ms-inventory yet. */
export const REQUEST_PENDING = request('01', { quantity: 2, priority: 'URGENT', createdAt: '2026-12-14T14:50:00Z', updatedAt: '2026-12-14T14:50:00Z' });

export const REQUEST_RESERVED = request('02', {
  bloodType: 'A_POS',
  component: 'PLASMA',
  priority: 'URGENT',
  status: 'RESERVED',
  attempts: 1,
  reservationId: RESERVATION_ID,
  reservedUntil: '2026-12-14T15:25:00Z',
  units: [UNIT],
  createdAt: '2026-12-14T14:40:00Z',
  version: 2,
});

/** The reservation of another hospital that is about to run out: logistics should dispatch it first. */
export const REQUEST_EXPIRING = request('03', {
  hospitalCode: HOSPITAL_GUAYAQUIL,
  priority: 'EMERGENCY',
  status: 'RESERVED',
  attempts: 1,
  reservationId: RESERVATION_ID,
  reservedUntil: '2026-12-14T15:03:00Z',
  reservationExpiringSoon: true,
  units: [UNIT],
  createdAt: '2026-12-14T14:33:00Z',
  version: 2,
});

export const REQUEST_DISPATCHED = request('04', {
  bloodType: 'B_POS',
  component: 'PLATELETS',
  status: 'DISPATCHED',
  attempts: 1,
  reservationId: RESERVATION_ID,
  units: [UNIT],
  createdAt: '2026-12-14T13:00:00Z',
  version: 4,
});

export const REQUEST_DELIVERED = request('05', {
  status: 'DELIVERED',
  attempts: 1,
  reservationId: RESERVATION_ID,
  units: [UNIT],
  createdAt: '2026-12-13T13:00:00Z',
  version: 6,
});

export const REQUEST_REJECTED = request('06', {
  bloodType: 'AB_NEG',
  quantity: 10,
  status: 'REJECTED',
  statusReason: 'INSUFFICIENT_STOCK',
  attempts: 1,
  createdAt: '2026-12-13T12:00:00Z',
  version: 2,
});

/** Nobody dispatched it and its reservations ran out several times in a row. */
export const REQUEST_ABANDONED = request('07', {
  bloodType: 'A_NEG',
  status: 'FAILED',
  statusReason: 'RESERVATION_ABANDONED',
  createdAt: '2026-12-13T11:00:00Z',
  version: 9,
});

export const REQUEST_CANCELLED = request('08', {
  status: 'CANCELLED',
  statusReason: 'CANCELLED_BY_HOSPITAL',
  createdAt: '2026-12-13T10:00:00Z',
  version: 1,
});

export const DISTRIBUTION_REQUESTS: readonly BloodRequest[] = [
  REQUEST_PENDING,
  REQUEST_RESERVED,
  REQUEST_EXPIRING,
  REQUEST_DISPATCHED,
  REQUEST_DELIVERED,
  REQUEST_REJECTED,
  REQUEST_ABANDONED,
  REQUEST_CANCELLED,
];

const URGENCY = ['EMERGENCY', 'URGENT', 'ROUTINE'];

/** The work queue of the staff: by priority, then the oldest first, then id. */
export const byQueue = (requests: readonly BloodRequest[]): BloodRequest[] =>
  [...requests].sort((a, b) => URGENCY.indexOf(a.priority) - URGENCY.indexOf(b.priority) || Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id));

/** What a hospital gets: the newest first. */
export const byNewest = (requests: readonly BloodRequest[]): BloodRequest[] =>
  [...requests].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || a.id.localeCompare(b.id));

const pageOf = <Item>(items: readonly Item[], page: number, size: number) => ({
  items: items.slice(page * size, (page + 1) * size),
  page,
  size,
  totalItems: items.length,
  totalPages: Math.ceil(items.length / size),
});

export const requestPageOf = (requests: readonly BloodRequest[], page = 0, size = 20): BloodRequestPage => pageOf(requests, page, size);

export const requestHistoryPageOf = (requestId: string, changes: readonly RequestStatusChange[], page = 0, size = 50): RequestHistoryPage => ({
  requestId,
  ...pageOf(changes, page, size),
});

/** One entry of a history; the service itself is the actor unless said otherwise. */
export const requestChange = (to: RequestStatusChange['to'], at: string, fields: Partial<RequestStatusChange> = {}): RequestStatusChange => ({
  from: null,
  to,
  reason: null,
  actor: 'system',
  at,
  ...fields,
});

/** The history the service would hold for a fixture request, oldest first: registered by a person, then the steps to its status. */
export function requestHistoryOf(request: BloodRequest): RequestStatusChange[] {
  const at = (minutes: number) => new Date(Date.parse(request.createdAt) + minutes * 60_000).toISOString().replace('.000Z', 'Z');
  const changes = [requestChange('PENDING', request.createdAt, { actor: STAFF_ACTOR })];
  const reason = request.statusReason ?? null;
  if (request.status === 'PENDING') return changes;
  if (request.status === 'REJECTED') return [...changes, requestChange('REJECTED', at(1), { from: 'PENDING', reason })];
  if (request.status === 'CANCELLED') return [...changes, requestChange('CANCELLED', at(1), { from: 'PENDING', reason, actor: STAFF_ACTOR })];
  changes.push(requestChange('RESERVED', at(1), { from: 'PENDING' }));
  if (request.status === 'FAILED') return [...changes, requestChange('FAILED', at(31), { from: 'RESERVED', reason })];
  if (request.status !== 'RESERVED') changes.push(requestChange('DISPATCHED', at(10), { from: 'RESERVED' }));
  if (request.status === 'DELIVERED') changes.push(requestChange('DELIVERED', at(60), { from: 'DISPATCHED' }));
  return changes;
}

const problem = (status: number, code: string, title: string, detail: string, extra: Record<string, unknown> = {}) => ({
  type: `https://yawar.ec/problems/${code}`,
  title,
  status,
  detail,
  instance: '/api/v1/requests',
  ...extra,
});

/** One problem of each code of the contract, with the texts the service fixes (or a plausible one where the snapshot has no example). */
export const DISTRIBUTION_PROBLEMS = {
  invalidRequest: problem(400, 'invalid-request', 'Datos no válidos', 'Revisa los datos enviados.', { fields: ['quantity'] }),
  unknownHospital: problem(400, 'invalid-request', 'Datos no válidos', 'Ese hospital no está registrado. Revisa el código.', { fields: ['hospitalCode'], code: 'unknown-hospital' }),
  keyRequired: problem(400, 'idempotency-key-required', 'Falta Idempotency-Key', 'Envía en Idempotency-Key una clave única para esta solicitud.'),
  keyInvalid: problem(400, 'idempotency-key-invalid', 'Idempotency-Key no válida', 'La clave debe tener de 8 a 64 letras, dígitos o los signos . _ : -'),
  siteMissing: problem(403, 'hospital-site-missing', 'Cuenta sin hospital asignado', 'Tu cuenta no tiene un hospital asignado. Pide al administrador que registre tu sede.'),
  siteInvalid: problem(403, 'hospital-site-invalid', 'Hospital no válido', 'La sede de tu cuenta no tiene un formato válido. Pide al administrador que la corrija.'),
  notAllowed: problem(403, 'hospital-not-allowed', 'Hospital no permitido', 'Solo puedes registrar solicitudes de tu propio hospital.'),
  notFound: problem(404, 'request-not-found', 'Solicitud no encontrada', 'No existe una solicitud con ese id.'),
  transition: problem(409, 'invalid-request-transition', 'Cambio de estado no permitido', 'La solicitud no puede pasar a ese estado desde su estado actual.', { from: 'DISPATCHED', to: 'CANCELLED' }),
  inProgress: problem(409, 'saga-step-in-progress', 'Operación en curso', 'La solicitud espera la respuesta del inventario. Inténtalo en unos segundos.', { pendingStep: 'DISPATCH' }),
  concurrent: problem(409, 'concurrent-change', 'Cambio simultáneo', 'Los datos cambiaban al mismo tiempo y no se guardó nada. Repite la operación.'),
  stale: problem(412, 'stale-request', 'La solicitud cambió', 'La solicitud cambió desde que la leíste. Vuelve a cargarla y repite la operación.'),
  keyReused: problem(422, 'idempotency-key-reused', 'Clave de idempotencia ya usada', 'Esa clave ya se usó para una solicitud con otros datos.'),
  ifMatchRequired: problem(428, 'if-match-required', 'Falta If-Match', 'Envía en If-Match la versión que estás editando.'),
} as const;
