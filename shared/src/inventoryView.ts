import { ecuadorDayKey, formatEcuadorHour } from './guayaquilTime';
import type { BloodType, DiscardReason, QuarantineReason, StaffDiscardReason, Unit, UnitComponent, UnitStatus } from './inventory';

/**
 * How the screens WRITE the inventory: names of blood types, components, statuses and discard reasons in Spanish, and instants
 * in Ecuador time whatever the zone of the device. Presentation only: the counts, the critical stocks, `expired` and the
 * transitions are decided by the server (see inventory.ts). Staff code: import it from `@yawar/shared/inventoryView`.
 */

const BLOOD_TYPE_TEXT: Readonly<Record<BloodType, string>> = {
  O_NEG: 'O-',
  O_POS: 'O+',
  A_NEG: 'A-',
  A_POS: 'A+',
  B_NEG: 'B-',
  B_POS: 'B+',
  AB_NEG: 'AB-',
  AB_POS: 'AB+',
};

/** What a unit without a confirmed blood type shows. */
export const UNTYPED_TEXT = 'Sin tipificar';

const lookup = (table: Readonly<Record<string, string>>, key: string): string | undefined => (Object.hasOwn(table, key) ? table[key] : undefined);

/** "O-", "AB+"; «Sin tipificar» for null or absent; a code this client does not know (a newer server) is shown as it came. */
export function bloodTypeText(bloodType: string | null | undefined): string {
  if (bloodType === null || bloodType === undefined || bloodType === '') return UNTYPED_TEXT;
  return lookup(BLOOD_TYPE_TEXT, bloodType) ?? bloodType;
}

const COMPONENT_TEXT: Readonly<Record<UnitComponent, string>> = {
  WHOLE_BLOOD: 'Sangre total',
  RBC: 'Glóbulos rojos',
  PLASMA: 'Plasma',
  PLATELETS: 'Plaquetas',
};

/** Spanish name of a component; an unknown code is shown as it came. */
export function unitComponentText(component: string): string {
  return lookup(COMPONENT_TEXT, component) ?? component;
}

export const UNIT_STATUS_TEXT: Readonly<Record<UnitStatus, string>> = {
  QUARANTINE: 'En cuarentena',
  AVAILABLE: 'Disponible',
  RESERVED: 'Reservada',
  IN_TRANSIT: 'En tránsito',
  DELIVERED: 'Entregada',
  DISCARDED: 'Descartada',
};

/** The status as words; an unknown status is shown as it came. */
export function unitStatusText(status: string): string {
  return lookup(UNIT_STATUS_TEXT, status) ?? status;
}

/** The colour family of a status badge. The badge always carries the words too: colour is never the only cue. */
export type StatusTone = 'success' | 'warning' | 'info' | 'neutral' | 'danger';

const STATUS_TONE: Readonly<Record<UnitStatus, StatusTone>> = {
  QUARANTINE: 'warning',
  AVAILABLE: 'success',
  RESERVED: 'info',
  IN_TRANSIT: 'info',
  DELIVERED: 'neutral',
  DISCARDED: 'danger',
};

/** The tone of a status badge; an unknown status is neutral. */
export function unitStatusTone(status: string): StatusTone {
  return (lookup(STATUS_TONE, status) as StatusTone | undefined) ?? 'neutral';
}

export const DISCARD_REASON_TEXT: Readonly<Record<DiscardReason, string>> = {
  EXPIRED: 'Caducada',
  COLD_CHAIN_BREACH: 'Ruptura de la cadena de frío',
  DAMAGED: 'Bolsa dañada',
  CONTAMINATED: 'Contaminada',
  FAILED_SCREENING: 'No superó el tamizaje',
  OTHER: 'Otro motivo',
};

/** The reason of a discard as words; an unknown reason is shown as it came. */
export function discardReasonText(reason: string): string {
  return lookup(DISCARD_REASON_TEXT, reason) ?? reason;
}

const QUARANTINE_REASON_TEXT: Readonly<Record<QuarantineReason, string>> = {
  COLD_CHAIN_EXCURSION: 'Excursión de cadena de frío',
  MANUAL: 'Manual',
};

/** The reason of an entry of the history of a unit (a discard or a return to quarantine); an unknown reason is shown as it came. */
export function statusChangeReasonText(reason: string): string {
  return lookup(DISCARD_REASON_TEXT, reason) ?? lookup(QUARANTINE_REASON_TEXT, reason) ?? reason;
}

/** The options of the reason selector of a discard, in the order of the contract (EXPIRED is the expiry job's, not staff's). */
export function staffDiscardReasonOptions(reasons: readonly StaffDiscardReason[]): ReadonlyArray<{ value: StaffDiscardReason; label: string }> {
  return reasons.map((value) => ({ value, label: DISCARD_REASON_TEXT[value] }));
}

/** The first eight characters of an id, for an entity the API gives no name to: «Unidad 3b0f5a52». */
export function shortId(id: string): string {
  return id.slice(0, 8);
}

/**
 * Who made a change of state: «Sistema» when the service did it itself (`system`), «Migración» for an entry written when the
 * history began (`migration`), otherwise a staff member, shown by the start of the user id (the API gives no name).
 */
export function changeActorText(actor: string): string {
  if (actor === 'system') return 'Sistema';
  if (actor === 'migration') return 'Migración';
  return `Personal · ${shortId(actor)}`;
}

/** The name of a bank when the catalogue of donation points has it; otherwise «Banco 7f3c1d0e» (the API sends only the id). */
export function bankText(bankId: string, names: ReadonlyMap<string, string> | undefined): string {
  return names?.get(bankId) ?? `Banco ${shortId(bankId)}`;
}

const dateFormat = new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', day: 'numeric', month: 'long', year: 'numeric' });

/** "29 de diciembre de 2026": the Ecuador day of an instant. */
export function formatUnitDate(instant: string): string {
  const date = new Date(instant);
  return Number.isNaN(date.getTime()) ? instant : dateFormat.format(date);
}

/** "29 de diciembre de 2026, 09:10": the Ecuador day and hour of an instant. */
export function formatUnitDateTime(instant: string): string {
  const date = new Date(instant);
  return Number.isNaN(date.getTime()) ? instant : `${dateFormat.format(date)}, ${formatEcuadorHour(date)}`;
}

/**
 * Whole Ecuador calendar days from `now` to the expiry: 0 when it expires today, negative when the day has passed. A display
 * aid only; whether the unit IS expired is the server's `expired`.
 */
export function daysUntilExpiry(expiresAt: string, now: string | Date): number {
  const day = (instant: string | Date) => Date.parse(`${ecuadorDayKey(instant)}T00:00:00Z`);
  return Math.round((day(expiresAt) - day(now)) / 86_400_000);
}

/** Below this many days the expiry of a unit is highlighted. The same window the summary uses by default. */
export const EXPIRY_SOON_DAYS = 7;

/** How much attention the expiry of a unit asks for. */
export type ExpiryLevel = 'expired' | 'soon' | 'ok' | 'closed';

/**
 * `expired` when the SERVER says so; `closed` for a unit that left the stock (DELIVERED, DISCARDED), whose expiry no longer
 * matters; `soon` when fewer than `soonDays` days are left; `ok` otherwise.
 */
export function expiryLevel(unit: Pick<Unit, 'expired' | 'expiresAt' | 'status'>, now: string | Date, soonDays: number = EXPIRY_SOON_DAYS): ExpiryLevel {
  if (unit.status === 'DELIVERED' || unit.status === 'DISCARDED') return 'closed';
  if (unit.expired) return 'expired';
  return daysUntilExpiry(unit.expiresAt, now) < soonDays ? 'soon' : 'ok';
}

/** «Caducada», «Caduca hoy», «Caduca mañana», «Caduca en 5 días»: the words next to the date of expiry. */
export function expiryText(unit: Pick<Unit, 'expired' | 'expiresAt'>, now: string | Date): string {
  if (unit.expired) return 'Caducada';
  const days = daysUntilExpiry(unit.expiresAt, now);
  if (days <= 0) return 'Caduca hoy';
  if (days === 1) return 'Caduca mañana';
  return `Caduca en ${days} días`;
}

/** "1 unidad" or "12 unidades". */
export function unitsText(count: number): string {
  return count === 1 ? '1 unidad' : `${count} unidades`;
}

/** «Página 2 de 5», from the zero-based page of the API; a list without results is «Página 1 de 1». */
export function pageText(page: number, totalPages: number): string {
  return `Página ${page + 1} de ${Math.max(totalPages, 1)}`;
}

/** "Actualizado hace 12 s", "hace 3 min" or "hace 1 h": how old the data on screen is. */
export function inventoryUpdatedText(ageSeconds: number): string {
  const age = Math.max(0, Math.floor(ageSeconds));
  if (age < 60) return `Actualizado hace ${age} s`;
  if (age < 3600) return `Actualizado hace ${Math.floor(age / 60)} min`;
  return `Actualizado hace ${Math.floor(age / 3600)} h`;
}

/** What staff may do with a unit in its current status, as the contract describes the lifecycle. The server has the last word. */
export interface UnitActions {
  /** QUARANTINE → AVAILABLE; not for a unit past its expiry (422 `unit-expired`). */
  release: boolean;
  /** AVAILABLE or RESERVED → QUARANTINE. */
  quarantine: boolean;
  /** Every status but DELIVERED and DISCARDED. */
  discard: boolean;
}

export function unitActionsOf(unit: Pick<Unit, 'status' | 'expired'>): UnitActions {
  return {
    release: unit.status === 'QUARANTINE' && !unit.expired,
    quarantine: unit.status === 'AVAILABLE' || unit.status === 'RESERVED',
    discard: unit.status !== 'DELIVERED' && unit.status !== 'DISCARDED',
  };
}
