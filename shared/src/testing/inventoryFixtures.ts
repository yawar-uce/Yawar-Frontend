import type { ProblemDetail } from '../api';
import {
  BLOOD_TYPES,
  UNIT_COMPONENTS,
  type BloodType,
  type CriticalStock,
  type Stock,
  type StockItem,
  type StockSummary,
  type Thresholds,
  type Unit,
  type UnitComponent,
  type UnitHistoryPage,
  type UnitPage,
  type UnitStatus,
  type UnitStatusChange,
} from '../inventory';

/**
 * Canonical payloads of ms-inventory, written from contracts/ms-inventory.openapi.yaml: the unit tests and the simulated API
 * serve these objects and inventory.contract.test.ts validates them against the snapshot. Test data only: not part of the app
 * bundle (subpath "./testing/inventory").
 *
 * The SERVER clock is fixed: INVENTORY_NOW is Monday 14 December 2026, 10:00 in Ecuador (15:00Z), the instant of every answer.
 * Null means null: `bloodType`, `fridgeId`, `reservationId`, `discardReason` and `discardNote` are nullable in the snapshot and
 * the fixtures carry the explicit null the service sends.
 *
 * The banks are two donation points of the appointments fixtures (POINT_FIXED «Cruz Roja Quito» and POINT_NO_SLOTS «Hospital
 * Eugenio Espejo»), so a screen that names a bank from the catalogue of points finds them.
 */

export const INVENTORY_NOW = '2026-12-14T15:00:00Z';

export const BANK_QUITO = '3f1b6a52-8c1e-4d6f-9a57-0b6f6c1d2e01';
export const BANK_ESPEJO = '3f1b6a52-8c1e-4d6f-9a57-0b6f6c1d2e03';
/** A bank the catalogue of points does not list (a closed point): the screens show «Banco 9a000000». */
export const BANK_UNNAMED = '9a000000-0000-4000-8000-000000000009';

export const FRIDGE_ID = 'f1000000-0000-4000-8000-0000003f9a1c';

const unit = (id: string, donation: string, fields: Omit<Unit, 'id' | 'donationId' | 'fridgeId' | 'reservationId' | 'discardReason' | 'discardNote'> & Partial<Unit>): Unit => ({
  // The first eight characters differ: the screens name a unit by them («Unidad c1000001»).
  id: `c10000${id}-0000-4000-8000-0000000000${id}`,
  donationId: `d1000000-0000-4000-8000-0000000000${donation}`,
  fridgeId: null,
  reservationId: null,
  discardReason: null,
  discardNote: null,
  ...fields,
});

/** Just collected, still without a confirmed blood type: the first release must give one. */
export const UNIT_UNTYPED: Unit = unit('01', '01', {
  bankId: BANK_QUITO,
  bloodType: null,
  component: 'WHOLE_BLOOD',
  status: 'QUARANTINE',
  collectedAt: '2026-12-13T14:10:00Z',
  expiresAt: '2027-01-17T14:10:00Z',
  expired: false,
  version: 1,
});

/** Available and close to its expiry (four days): highlighted. */
export const UNIT_AVAILABLE: Unit = unit('02', '02', {
  bankId: BANK_QUITO,
  bloodType: 'O_NEG',
  component: 'RBC',
  status: 'AVAILABLE',
  collectedAt: '2026-11-06T15:00:00Z',
  expiresAt: '2026-12-18T15:00:00Z',
  expired: false,
  fridgeId: FRIDGE_ID,
  version: 3,
});

export const UNIT_RESERVED: Unit = unit('03', '03', {
  bankId: BANK_ESPEJO,
  bloodType: 'A_POS',
  component: 'PLASMA',
  status: 'RESERVED',
  collectedAt: '2026-11-20T16:30:00Z',
  expiresAt: '2027-11-20T16:30:00Z',
  expired: false,
  fridgeId: FRIDGE_ID,
  reservationId: 'e1000000-0000-4000-8000-000000000003',
  version: 5,
});

/** In quarantine again, with its blood type already confirmed: the release may send `{}`. */
export const UNIT_QUARANTINE_TYPED: Unit = unit('04', '04', {
  bankId: BANK_ESPEJO,
  bloodType: 'B_POS',
  component: 'PLATELETS',
  status: 'QUARANTINE',
  collectedAt: '2026-12-11T13:00:00Z',
  expiresAt: '2026-12-16T13:00:00Z',
  expired: false,
  fridgeId: FRIDGE_ID,
  version: 2,
});

export const UNIT_DISCARDED: Unit = unit('05', '05', {
  bankId: BANK_QUITO,
  bloodType: 'AB_NEG',
  component: 'RBC',
  status: 'DISCARDED',
  collectedAt: '2026-11-25T15:00:00Z',
  expiresAt: '2027-01-06T15:00:00Z',
  expired: false,
  discardReason: 'DAMAGED',
  discardNote: 'Bolsa rota durante el traslado',
  version: 4,
});

/** Past its expiry and not yet discarded by the expiry job: the server says `expired`. */
export const UNIT_EXPIRED: Unit = unit('06', '06', {
  bankId: BANK_UNNAMED,
  bloodType: 'O_POS',
  component: 'PLATELETS',
  status: 'AVAILABLE',
  collectedAt: '2026-12-07T15:00:00Z',
  expiresAt: '2026-12-12T15:00:00Z',
  expired: true,
  version: 2,
});

export const UNIT_DELIVERED: Unit = unit('07', '07', {
  bankId: BANK_ESPEJO,
  bloodType: 'A_NEG',
  component: 'WHOLE_BLOOD',
  status: 'DELIVERED',
  collectedAt: '2026-11-28T15:00:00Z',
  expiresAt: '2027-01-02T15:00:00Z',
  expired: false,
  reservationId: 'e1000000-0000-4000-8000-000000000007',
  version: 6,
});

/** By expiry (the one that expires first first), then id: the order of the API. */
export function byExpiry(units: readonly Unit[]): Unit[] {
  return [...units].sort((a, b) => Date.parse(a.expiresAt) - Date.parse(b.expiresAt) || a.id.localeCompare(b.id));
}

export const INVENTORY_UNITS: readonly Unit[] = byExpiry([
  UNIT_UNTYPED,
  UNIT_AVAILABLE,
  UNIT_RESERVED,
  UNIT_QUARANTINE_TYPED,
  UNIT_DISCARDED,
  UNIT_EXPIRED,
  UNIT_DELIVERED,
]);

export interface UnitFilters {
  bloodType?: BloodType;
  component?: UnitComponent;
  status?: UnitStatus;
  bankId?: string;
  expiringWithinDays?: number;
}

/** The units that match the filters, as the API filters them (AND; `expiringWithinDays` leaves DELIVERED and DISCARDED out). */
export function filterUnits(units: readonly Unit[], filters: UnitFilters = {}, now: string = INVENTORY_NOW): Unit[] {
  const limit = filters.expiringWithinDays === undefined ? undefined : Date.parse(now) + filters.expiringWithinDays * 86_400_000;
  return byExpiry(units).filter(
    (entry) =>
      (filters.bloodType === undefined || entry.bloodType === filters.bloodType) &&
      (filters.component === undefined || entry.component === filters.component) &&
      (filters.status === undefined || entry.status === filters.status) &&
      (filters.bankId === undefined || entry.bankId === filters.bankId) &&
      (limit === undefined || (Date.parse(entry.expiresAt) < limit && entry.status !== 'DELIVERED' && entry.status !== 'DISCARDED')),
  );
}

/** One page of the units that match the filters. */
export function unitPageOf(units: readonly Unit[], page = 0, size = 20, filters: UnitFilters = {}, now: string = INVENTORY_NOW): UnitPage {
  const matching = filterUnits(units, filters, now);
  return { items: matching.slice(page * size, (page + 1) * size), page, size, totalItems: matching.length, totalPages: Math.ceil(matching.length / size) };
}

/** A staff member (the `sub` of a token): the actor of the changes people make. */
export const STAFF_ACTOR = '0b7f6a3e-58c1-4a0e-9c36-1f2d3e4a5b6c';
/** A cold-chain excursion (an id of ms-cold-chain). */
export const EXCURSION_ID = 'e7000000-0000-4000-8000-0000000000e7';

const hoursAfter = (instant: string, hours: number) => new Date(Date.parse(instant) + hours * 3_600_000).toISOString().replace('.000Z', 'Z');

/** One entry of a history, with the explicit nulls the service sends; the service itself is the actor unless said otherwise. */
export const statusChange = (to: UnitStatus, at: string, fields: Partial<UnitStatusChange> = {}): UnitStatusChange => ({
  from: null,
  to,
  reason: null,
  note: null,
  excursionId: null,
  actor: 'system',
  at,
  ...fields,
});

/**
 * The history the service would hold for a fixture unit, oldest first: created in QUARANTINE by the recorded donation, released
 * by a staff member two hours later (unless it is still untyped) and then, a day later, the changes that lead to its status.
 */
export function historyOf(unit: Unit): UnitStatusChange[] {
  const at = (hours: number) => hoursAfter(unit.collectedAt, hours);
  const changes = [statusChange('QUARANTINE', unit.collectedAt)];
  if (unit.status === 'QUARANTINE' && !unit.bloodType) return changes;
  changes.push(statusChange('AVAILABLE', at(2), { from: 'QUARANTINE', actor: STAFF_ACTOR }));
  if (unit.status === 'QUARANTINE') {
    changes.push(statusChange('QUARANTINE', at(26), { from: 'AVAILABLE', reason: 'MANUAL', note: 'Revisión del etiquetado', actor: STAFF_ACTOR }));
  } else if (unit.status === 'DISCARDED') {
    const expired = unit.discardReason === 'EXPIRED';
    changes.push(statusChange('DISCARDED', at(26), { from: 'AVAILABLE', reason: unit.discardReason ?? 'OTHER', note: unit.discardNote ?? null, actor: expired ? 'system' : STAFF_ACTOR }));
  } else if (unit.status !== 'AVAILABLE') {
    changes.push(statusChange('RESERVED', at(26), { from: 'AVAILABLE' }));
    if (unit.status !== 'RESERVED') changes.push(statusChange('IN_TRANSIT', at(28), { from: 'RESERVED' }));
    if (unit.status === 'DELIVERED') changes.push(statusChange('DELIVERED', at(30), { from: 'IN_TRANSIT' }));
  }
  return changes;
}

/** A unit a cold-chain excursion took out: the service quarantined it when the excursion opened and discarded it when the allowed time ran out. */
export const HISTORY_EXCURSION: readonly UnitStatusChange[] = [
  statusChange('QUARANTINE', '2026-12-10T14:00:00Z'),
  statusChange('AVAILABLE', '2026-12-10T16:30:00Z', { from: 'QUARANTINE', actor: STAFF_ACTOR }),
  statusChange('QUARANTINE', '2026-12-13T08:05:00Z', { from: 'AVAILABLE', reason: 'COLD_CHAIN_EXCURSION', excursionId: EXCURSION_ID }),
  statusChange('DISCARDED', '2026-12-13T10:05:00Z', { from: 'QUARANTINE', reason: 'COLD_CHAIN_BREACH', excursionId: EXCURSION_ID }),
];

/** One page of the history of a unit, as the API pages it (50 changes by default). */
export function historyPageOf(unitId: string, changes: readonly UnitStatusChange[], page = 0, size = 50): UnitHistoryPage {
  return { unitId, items: changes.slice(page * size, (page + 1) * size), page, size, totalItems: changes.length, totalPages: Math.ceil(changes.length / size) };
}

export const UNIT_PAGE: UnitPage = unitPageOf(INVENTORY_UNITS);
export const UNIT_PAGE_EMPTY: UnitPage = { items: [], page: 0, size: 20, totalItems: 0, totalPages: 0 };

export const INVENTORY_THRESHOLDS: Thresholds = {
  defaultMinimum: 5,
  rules: [
    { bankId: null, bloodType: 'O_NEG', minimum: 10 },
    { bankId: BANK_QUITO, bloodType: 'O_NEG', minimum: 15 },
  ],
  version: 2,
};

export const THRESHOLDS_EMPTY: Thresholds = { defaultMinimum: 0, rules: [], version: 0 };

/** The minimum of a bank and blood type: the most specific rule wins (bank and type, then type for every bank, then the default). */
export function minimumFor(thresholds: Pick<Thresholds, 'defaultMinimum' | 'rules'>, bankId: string, bloodType: BloodType): number {
  const own = thresholds.rules.find((rule) => rule.bankId === bankId && rule.bloodType === bloodType);
  const every = thresholds.rules.find((rule) => !rule.bankId && rule.bloodType === bloodType);
  return (own ?? every)?.minimum ?? thresholds.defaultMinimum;
}

/**
 * The aggregated stock of some units, as the service answers it: one line per bank, blood type and component with AVAILABLE
 * units that have not expired, plus a line with `available` 0 and no expiry for every combination that ran out (the units held
 * a typed unit of it and none is available) while its minimum is above 0. `critical` is «below the minimum of its bank and blood
 * type». Sorted by bank, blood type and component.
 */
export function stockOf(
  units: readonly Unit[],
  filters: Pick<UnitFilters, 'bankId' | 'bloodType' | 'component'> = {},
  now: string = INVENTORY_NOW,
  thresholds: Pick<Thresholds, 'defaultMinimum' | 'rules'> = INVENTORY_THRESHOLDS,
): Stock {
  const lines = new Map<string, StockItem>();
  for (const entry of filterUnits(units, filters, now)) {
    if (!entry.bloodType) continue;
    const key = `${entry.bankId}|${entry.bloodType}|${entry.component}`;
    const line = lines.get(key) ?? { bankId: entry.bankId, bloodType: entry.bloodType, component: entry.component, available: 0, earliestExpiry: null, critical: false };
    lines.set(key, line);
    if (entry.status !== 'AVAILABLE' || entry.expired) continue;
    line.available += 1;
    if (line.earliestExpiry === null || Date.parse(entry.expiresAt) < Date.parse(line.earliestExpiry)) line.earliestExpiry = entry.expiresAt;
  }
  const items = [...lines.values()]
    .map((line) => ({ line, minimum: minimumFor(thresholds, line.bankId, line.bloodType) }))
    .filter(({ line, minimum }) => line.available > 0 || minimum > 0)
    .map(({ line, minimum }) => ({ ...line, critical: line.available < minimum }))
    .sort(
      (a, b) =>
        a.bankId.localeCompare(b.bankId) ||
        BLOOD_TYPES.indexOf(a.bloodType) - BLOOD_TYPES.indexOf(b.bloodType) ||
        UNIT_COMPONENTS.indexOf(a.component) - UNIT_COMPONENTS.indexOf(b.component),
    );
  return { generatedAt: now, items };
}

/** The summary of some units. `critical` lists the lines of the stock below their minimum, the ones that ran out included. */
export function summaryOf(units: readonly Unit[], thresholds: Pick<Thresholds, 'defaultMinimum' | 'rules'> = INVENTORY_THRESHOLDS, bankId?: string, now: string = INVENTORY_NOW): StockSummary {
  const scoped = bankId === undefined ? units : units.filter((entry) => entry.bankId === bankId);
  const stock = stockOf(scoped, {}, now, thresholds);
  const count = (status: UnitStatus) => scoped.filter((entry) => entry.status === status).length;
  const soonLimit = Date.parse(now) + 7 * 86_400_000;
  const available = scoped.filter((entry) => entry.status === 'AVAILABLE' && !entry.expired);
  const critical: CriticalStock[] = stock.items
    .filter((line) => line.critical)
    .map(({ bankId: bank, bloodType, component }) => ({ bankId: bank, bloodType, component }));
  return {
    generatedAt: now,
    byBloodType: BLOOD_TYPES.map((bloodType) => ({ bloodType, available: available.filter((entry) => entry.bloodType === bloodType).length })),
    available: available.length,
    quarantined: count('QUARANTINE'),
    reserved: count('RESERVED'),
    inTransit: count('IN_TRANSIT'),
    expiringSoon: available.filter((entry) => Date.parse(entry.expiresAt) < soonLimit).length,
    expiringWithinDays: 7,
    critical,
  };
}

export const INVENTORY_STOCK: Stock = stockOf(INVENTORY_UNITS);
export const STOCK_EMPTY: Stock = { generatedAt: INVENTORY_NOW, items: [] };
export const INVENTORY_SUMMARY: StockSummary = summaryOf(INVENTORY_UNITS);

/** Problem bodies of the service (schema Problem), with the Spanish texts the screens show as they come. */
export type InventoryProblem = ProblemDetail & { from?: string; to?: string };

const problem = (status: number, code: string, title: string, detail: string, instance: string, extra: Partial<InventoryProblem> = {}): InventoryProblem => ({
  type: `https://yawar.ec/problems/${code}`,
  title,
  status,
  detail,
  instance,
  ...extra,
});

const UNIT_PATH = `/api/v1/units/${UNIT_AVAILABLE.id}`;

export const PROBLEM_INVENTORY_INVALID_REQUEST = problem(400, 'invalid-request', 'Datos no válidos', 'Revisa los datos enviados.', '/api/v1/units', { fields: ['size'] });
export const PROBLEM_INVALID_NOTE = problem(400, 'invalid-request', 'Datos no válidos', 'Revisa los datos enviados.', `${UNIT_PATH}/state`, { fields: ['note'] });
export const PROBLEM_UNIT_NOT_FOUND = problem(404, 'unit-not-found', 'Unidad no encontrada', 'No existe una unidad de sangre con ese id.', UNIT_PATH);
export const PROBLEM_INVALID_TRANSITION = problem(409, 'invalid-unit-transition', 'Cambio de estado no permitido', 'La unidad no puede pasar a ese estado desde su estado actual.', `${UNIT_PATH}/state`, { from: 'DELIVERED', to: 'DISCARDED' });
export const PROBLEM_INVENTORY_CONCURRENT_CHANGE = problem(409, 'concurrent-change', 'Cambio simultáneo', 'Los datos cambiaban al mismo tiempo y no se guardó nada. Repite la operación.', `${UNIT_PATH}/state`);
export const PROBLEM_STALE_UNIT = problem(412, 'stale-unit', 'La unidad cambió', 'La unidad cambió desde que la leíste. Vuelve a cargarla y repite el cambio.', `${UNIT_PATH}/state`);
export const PROBLEM_STALE_THRESHOLDS = problem(412, 'stale-thresholds', 'Los umbrales cambiaron', 'Los umbrales cambiaron desde que los leíste. Vuelve a cargarlos y repite el cambio.', '/api/v1/thresholds');
export const PROBLEM_DISCARD_REASON_REQUIRED = problem(422, 'discard-reason-required', 'Falta el motivo del descarte', 'Indica un motivo válido para descartar la unidad.', `${UNIT_PATH}/state`);
export const PROBLEM_STATE_NOT_SETTABLE = problem(422, 'state-not-settable', 'Estado no permitido', 'Solo se puede poner una unidad en cuarentena o descartarla.', `${UNIT_PATH}/state`);
export const PROBLEM_BLOOD_TYPE_REQUIRED = problem(422, 'blood-type-required', 'Falta el grupo sanguíneo', 'Confirma el grupo sanguíneo de la unidad para liberarla.', `${UNIT_PATH}/release`);
export const PROBLEM_UNIT_EXPIRED = problem(422, 'unit-expired', 'Unidad caducada', 'La unidad ya caducó y no se puede liberar ni entregar.', `${UNIT_PATH}/release`);
export const PROBLEM_INVALID_THRESHOLDS = problem(422, 'invalid-thresholds', 'Umbrales no válidos', 'Los umbrales no cumplen las reglas de negocio.', '/api/v1/thresholds', { reason: 'duplicate rule for bank and blood type' });
export const PROBLEM_IF_MATCH_REQUIRED_UNIT = problem(428, 'if-match-required', 'Falta If-Match', 'Envía en If-Match la versión que estás editando.', `${UNIT_PATH}/state`);
/** 429: over the limit of requests of the user (60 a minute and service). Every service answers it the same way. */
export const PROBLEM_RATE_LIMIT = problem(429, 'rate-limit-exceeded', 'Demasiadas solicitudes', 'Superaste el límite de solicitudes. Vuelve a intentarlo en unos segundos.', '/api/v1/units');

export const INVENTORY_PROBLEMS: ReadonlyArray<readonly [label: string, payload: InventoryProblem]> = [
  ['PROBLEM_INVENTORY_INVALID_REQUEST', PROBLEM_INVENTORY_INVALID_REQUEST],
  ['PROBLEM_INVALID_NOTE', PROBLEM_INVALID_NOTE],
  ['PROBLEM_UNIT_NOT_FOUND', PROBLEM_UNIT_NOT_FOUND],
  ['PROBLEM_INVALID_TRANSITION', PROBLEM_INVALID_TRANSITION],
  ['PROBLEM_INVENTORY_CONCURRENT_CHANGE', PROBLEM_INVENTORY_CONCURRENT_CHANGE],
  ['PROBLEM_STALE_UNIT', PROBLEM_STALE_UNIT],
  ['PROBLEM_STALE_THRESHOLDS', PROBLEM_STALE_THRESHOLDS],
  ['PROBLEM_DISCARD_REASON_REQUIRED', PROBLEM_DISCARD_REASON_REQUIRED],
  ['PROBLEM_STATE_NOT_SETTABLE', PROBLEM_STATE_NOT_SETTABLE],
  ['PROBLEM_BLOOD_TYPE_REQUIRED', PROBLEM_BLOOD_TYPE_REQUIRED],
  ['PROBLEM_UNIT_EXPIRED', PROBLEM_UNIT_EXPIRED],
  ['PROBLEM_INVALID_THRESHOLDS', PROBLEM_INVALID_THRESHOLDS],
  ['PROBLEM_IF_MATCH_REQUIRED_UNIT', PROBLEM_IF_MATCH_REQUIRED_UNIT],
  ['PROBLEM_RATE_LIMIT', PROBLEM_RATE_LIMIT],
];

/** What the API Gateway itself answers before a request reaches the service: `type` about:blank, no code, decide by status. */
export function gatewayProblem(status: 401 | 403 | 429 | 503 | 504, instance = '/api/v1/units'): ProblemDetail {
  const titles = { 401: 'Unauthorized', 403: 'Forbidden', 429: 'Too Many Requests', 503: 'Service Unavailable', 504: 'Gateway Timeout' } as const;
  return { type: 'about:blank', title: titles[status], status, instance };
}
