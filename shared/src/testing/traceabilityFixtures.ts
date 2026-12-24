import type { ProblemDetail } from '../api';
import type { IntegrityReport, LedgerEvent, Page, TimelineEvent, UnitChain, UnitSummary } from '../traceability';
import { HOSPITAL_QUITO } from './distributionFixtures';
import { BANK_QUITO, FRIDGE_ID, INVENTORY_NOW, UNIT_AVAILABLE } from './inventoryFixtures';

/**
 * Canonical payloads of ms-traceability, written from contracts/ms-traceability.openapi.yaml, as an auditor gets them
 * (`withoutDonor` gives what logistics gets). traceability.contract.test.ts validates them against the snapshot. Test data only
 * (subpath "./testing/traceability").
 */
export const TRACE_NOW = INVENTORY_NOW;

export const DONOR_ID = '5d2b8a10-7c1e-4b7e-a5a7-2f6f0a9c3e44';
export const DONATION_ID = '0a4e7b52-6a55-4a53-8f0e-0d1a4a3c9b21';
export const TRACE_REQUEST_ID = 'a7c1d0e4-3b1f-4f5e-9d55-0f5d8c6b2a10';
export const RELEASED_REQUEST_ID = 'b8c1d0e4-3b1f-4f5e-9d55-0f5d8c6b2a11';
const RESERVATION_ID = '5f8e2c0a-91a4-4f7e-8f0b-6a4f1f2d3c55';

const event = (position: number, eventType: string, occurredAt: string): TimelineEvent => ({
  position,
  eventId: `6f1f0b7e-0f4e-4d39-9a43-0a7f5e1c2${String(position).padStart(3, '0')}`,
  eventType,
  producer: { appointments: 'ms-appointments', inventory: 'ms-inventory', coldchain: 'ms-cold-chain' }[eventType.split('.')[0]] ?? 'ms-distribution',
  occurredAt,
});

/** A delivered unit whose first reservation was released: that hospital is not its destination. */
export const CHAIN_DELIVERED: UnitChain = {
  unitId: 'd1000001-0000-4000-8000-000000000001',
  component: 'RBC',
  bloodType: 'O_NEG',
  state: 'DELIVERED',
  stateReason: null,
  bankId: BANK_QUITO,
  fridgeId: FRIDGE_ID,
  collectedAt: '2026-12-10T14:10:00Z',
  expiresAt: '2027-01-14T14:10:00Z',
  complete: true,
  missingLinks: [],
  donation: { donationId: DONATION_ID, donorId: DONOR_ID, appointmentId: '1c9d3a77-0b0e-4a0b-9f59-7f0e8f6a5d01', pointId: BANK_QUITO, donatedAt: '2026-12-10T14:10:00Z' },
  excursions: [
    {
      excursionId: '44d0f7c2-1f3a-4c5e-8a7e-5f3b2a1c0d99',
      fridgeId: FRIDGE_ID,
      fridgeLabel: 'Refrigerador 1',
      startedAt: '2026-12-11T03:00:00Z',
      endedAt: '2026-12-11T03:04:00Z',
      exceededAllowedTime: false,
      minTemperature: 6.2,
      maxTemperature: 6.8,
      affectedUnit: false,
      demo: false,
    },
  ],
  reservations: [
    {
      reservationId: '6f8e2c0a-91a4-4f7e-8f0b-6a4f1f2d3c56',
      requestId: RELEASED_REQUEST_ID,
      hospitalCode: 'guayaquil-htmc',
      status: 'RELEASED',
      reservedAt: '2026-12-11T15:00:00Z',
      dispatchedAt: null,
      deliveredAt: null,
      releasedAt: '2026-12-11T15:30:00Z',
      releaseReason: 'EXPIRED',
    },
    {
      reservationId: RESERVATION_ID,
      requestId: TRACE_REQUEST_ID,
      hospitalCode: HOSPITAL_QUITO,
      status: 'DELIVERED',
      reservedAt: '2026-12-12T15:00:00Z',
      dispatchedAt: '2026-12-12T15:20:00Z',
      deliveredAt: '2026-12-12T18:05:00Z',
      releasedAt: null,
      releaseReason: null,
    },
  ],
  destination: { hospitalCode: HOSPITAL_QUITO, requestId: TRACE_REQUEST_ID, reservationId: RESERVATION_ID, dispatchedAt: '2026-12-12T15:20:00Z', deliveredAt: '2026-12-12T18:05:00Z' },
  timeline: [
    event(101, 'appointments.donation.recorded', '2026-12-10T14:10:00Z'),
    event(102, 'inventory.unit.registered', '2026-12-10T14:10:01Z'),
    event(110, 'inventory.unit.available', '2026-12-10T20:00:00Z'),
    event(120, 'inventory.units.reserved', '2026-12-11T15:00:00Z'),
    event(121, 'inventory.reservation.released', '2026-12-11T15:30:00Z'),
    event(130, 'inventory.units.reserved', '2026-12-12T15:00:00Z'),
    event(131, 'inventory.dispatch.confirmed', '2026-12-12T15:20:00Z'),
    event(132, 'inventory.units.delivered', '2026-12-12T18:05:00Z'),
  ],
};

/** The unit the inventory fixtures call UNIT_AVAILABLE, older than the ledger: nobody recorded its donation nor its entry. */
export const CHAIN_INCOMPLETE: UnitChain = {
  unitId: UNIT_AVAILABLE.id,
  component: 'RBC',
  bloodType: 'O_NEG',
  state: 'AVAILABLE',
  stateReason: null,
  bankId: null,
  fridgeId: null,
  collectedAt: null,
  expiresAt: null,
  complete: false,
  missingLinks: ['DONATION', 'REGISTRATION'],
  donation: null,
  excursions: [],
  reservations: [],
  destination: null,
  timeline: [event(140, 'inventory.unit.available', '2026-12-13T14:00:00Z')],
};

/** Another unit of the donor of CHAIN_DELIVERED, discarded. */
export const CHAIN_DISCARDED: UnitChain = {
  ...CHAIN_DELIVERED,
  unitId: 'd1000002-0000-4000-8000-000000000002',
  component: 'PLASMA',
  state: 'DISCARDED',
  stateReason: 'DAMAGED',
  excursions: [],
  reservations: [],
  destination: null,
  timeline: [
    event(101, 'appointments.donation.recorded', '2026-12-10T14:10:00Z'),
    event(103, 'inventory.unit.registered', '2026-12-10T14:10:02Z'),
    event(141, 'inventory.unit.discarded', '2026-12-13T15:00:00Z'),
  ],
};

export const TRACE_CHAINS: readonly UnitChain[] = [CHAIN_DISCARDED, CHAIN_INCOMPLETE, CHAIN_DELIVERED];

/** The entry of a unit in the list, from its chain. */
export function summaryOfChain(chain: UnitChain): UnitSummary {
  const { unitId, component, bloodType, state, stateReason, complete, missingLinks, donation, destination, timeline } = chain;
  return {
    unitId,
    donationId: donation?.donationId ?? null,
    donorId: donation?.donorId ?? null,
    component,
    bloodType,
    state,
    stateReason,
    hospitalCode: destination?.hospitalCode ?? null,
    requestId: destination?.requestId ?? null,
    complete,
    missingLinks,
    lastEventAt: timeline.at(-1)!.occurredAt,
  };
}

/** What logistics gets: the same body without any member `donorId`. */
export function withoutDonor<Body>(body: Body): Body {
  return JSON.parse(JSON.stringify(body, (key, value: unknown) => (key === 'donorId' ? undefined : value))) as Body;
}

export const tracePageOf = <Item>(items: readonly Item[], page = 0, size = 20): Page<Item> => ({
  items: items.slice(page * size, (page + 1) * size),
  page,
  size,
  totalItems: items.length,
  totalPages: Math.ceil(items.length / size),
});

const hashOf = (position: number) => position.toString(16).padStart(64, position === 0 ? '0' : 'a');

const ledgerRow = (row: TimelineEvent, aggregateId: string, payload: Record<string, unknown>): LedgerEvent => ({
  ...row,
  aggregateId,
  aggregateVersion: 1,
  recordedAt: row.occurredAt,
  correlationId: '0d7a5b1c-2f63-4f5e-b1a0-7a3c5d9e8f10',
  payload,
  previousHash: hashOf(row.position - 1),
  hash: hashOf(row.position),
});

/** The rows of the ledger, the last one recorded first. */
export const LEDGER_EVENTS: readonly LedgerEvent[] = [
  ledgerRow(CHAIN_DISCARDED.timeline[2], CHAIN_DISCARDED.unitId, { unitId: CHAIN_DISCARDED.unitId, reason: 'DAMAGED' }),
  ledgerRow(CHAIN_INCOMPLETE.timeline[0], CHAIN_INCOMPLETE.unitId, { unitId: CHAIN_INCOMPLETE.unitId, bloodType: 'O_NEG' }),
  ledgerRow(CHAIN_DELIVERED.timeline[7], RESERVATION_ID, { reservationId: RESERVATION_ID, unitIds: [CHAIN_DELIVERED.unitId] }),
  ledgerRow(CHAIN_DELIVERED.timeline[0], DONATION_ID, { donationId: DONATION_ID, donorId: DONOR_ID }),
];

export const INTEGRITY_VALID: IntegrityReport = {
  valid: true,
  finished: true,
  checkedRows: 141,
  lastPosition: 141,
  nextPosition: null,
  firstBrokenPosition: null,
  reason: null,
  checkedAt: TRACE_NOW,
};
/** One call checks a limited number of rows: the client goes on from `nextPosition`. */
export const INTEGRITY_PARTIAL: IntegrityReport = { ...INTEGRITY_VALID, finished: false, checkedRows: 100, nextPosition: 101 };
export const INTEGRITY_BROKEN: IntegrityReport = { ...INTEGRITY_VALID, valid: false, checkedRows: 131, firstBrokenPosition: 132, reason: 'HASH_MISMATCH' };

/** Problem bodies of the service, with the texts of the contract. `code` is a member of its own in an invalid range of dates. */
export type TraceabilityProblem = ProblemDetail & { code?: string };
const problem = (status: number, code: string, title: string, detail: string, instance: string, extra: Partial<TraceabilityProblem> = {}): TraceabilityProblem => ({
  type: `https://yawar.ec/problems/${code}`,
  title,
  status,
  detail,
  instance,
  ...extra,
});
const UNITS = '/api/v1/traceability/units';
export const TRACEABILITY_PROBLEMS = {
  invalidRequest: problem(400, 'invalid-request', 'Datos no válidos', 'Revisa los datos enviados.', UNITS, { fields: ['size'] }),
  rangeTooLong: problem(400, 'invalid-request', 'Datos no válidos', 'El rango de fechas no puede superar 31 días.', '/api/v1/traceability/events/export', {
    fields: ['from', 'to'],
    code: 'date-range-too-long',
  }),
  donorFilter: problem(403, 'donor-filter-not-allowed', 'Búsqueda no permitida', 'Solo auditoría y administración pueden buscar por donante.', UNITS),
  unitNotFound: problem(404, 'unit-not-found', 'Unidad no encontrada', 'No hay ningún registro de esa unidad.', `${UNITS}/${CHAIN_DELIVERED.unitId}`),
} as const;
