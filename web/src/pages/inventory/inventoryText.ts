import { BLOOD_TYPES, UNIT_COMPONENTS, UNIT_STATUSES, type BloodType, type UnitComponent, type UnitStatus } from '@yawar/shared/inventory';
import { bloodTypeText, unitComponentText, unitStatusText } from '@yawar/shared/inventoryView';

/** The inventory screens (ms-inventory): routes, query keys, Spanish copy and the small decisions of the views. */
export const STOCK_PATH = '/staff/stock';
export const INVENTORY_PATH = '/staff/inventory';
export const UNITS_PATH = '/staff/inventory/units';
export const THRESHOLDS_PATH = '/staff/inventory/thresholds';
export const unitPath = (id: string) => `${UNITS_PATH}/${encodeURIComponent(id)}`;
/** Where the cold-chain screen opens the detail of a refrigerator (coldChainText.ts: COLD_CHAIN_PATH and its `unidad` parameter). */
export const coldChainUnitPath = (fridgeId: string) => `/staff/cold-chain?unidad=${encodeURIComponent(fridgeId)}`;

/** Every query of the inventory starts with this key, so one invalidation refreshes them all. */
export const INVENTORY_QUERY_KEY = ['inventory'] as const;

export const unitQueryKey = (id: string) => [...INVENTORY_QUERY_KEY, 'unit', id] as const;

/** How long what was read counts as fresh. No screen has a timer: they read again on focus and on «Actualizar». */
export const INVENTORY_STALE_TIME_MS = 30_000;

export const TITLE_STOCK = 'Disponibilidad de sangre';
export const TITLE_SUMMARY = 'Resumen de inventario';
export const TITLE_UNITS = 'Unidades';
export const TITLE_UNIT = 'Detalle de unidad';
export const TITLE_THRESHOLDS = 'Umbrales de existencias';

export const NOTE_TIME = 'Las fechas son hora de Ecuador. Las existencias las cuenta el servicio; pulsa Actualizar para leerlas de nuevo.';
export const NOTE_STOCK = 'Unidades disponibles y sin caducar, por tipo de sangre, componente y banco.';

export const NO_STOCK = 'No hay unidades disponibles';
export const NO_STOCK_DETAIL = 'Ninguna existencia coincide con los filtros elegidos.';
export const NO_UNITS = 'No hay unidades';
export const NO_UNITS_DETAIL = 'Ninguna unidad coincide con los filtros elegidos.';
export const NO_CRITICAL = 'Ninguna existencia está por debajo de su mínimo.';
/** A stock below its minimum, as the server flags it; always next to an icon. */
export const CRITICAL_STOCK = 'Stock crítico';
/** A line of the stock with no available unit. */
export const SOLD_OUT = 'Agotado';

export const ALL_BANKS = 'Todos los bancos';

/** The options of the filters, in the order of the contract, with their Spanish labels. */
export const BLOOD_TYPE_OPTIONS: ReadonlyArray<{ value: BloodType; label: string }> = BLOOD_TYPES.map((value) => ({ value, label: bloodTypeText(value) }));
export const COMPONENT_OPTIONS: ReadonlyArray<{ value: UnitComponent; label: string }> = UNIT_COMPONENTS.map((value) => ({ value, label: unitComponentText(value) }));
export const STATUS_OPTIONS: ReadonlyArray<{ value: UnitStatus; label: string }> = UNIT_STATUSES.map((value) => ({ value, label: unitStatusText(value) }));

const oneOf = <Value extends string>(list: readonly Value[], text: string | null): Value | undefined =>
  text !== null && (list as readonly string[]).includes(text) ? (text as Value) : undefined;

/** The filters of the stock and of the units as the address carries them (Spanish names: the address is part of the UI). */
export interface UnitFilterValues {
  bloodType?: BloodType;
  component?: UnitComponent;
  status?: UnitStatus;
  bankId?: string;
  expiringWithinDays?: number;
  page: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** «Por vencer en N días»: an integer from 0 to 365 typed with digits; undefined for an empty or invalid text. */
export function daysOf(text: string | null): number | undefined {
  if (text === null || !/^\d{1,3}$/.test(text.trim())) return undefined;
  const days = Number(text.trim());
  return days <= 365 ? days : undefined;
}

export const DAYS_ERROR = 'Escribe un número entero de 0 a 365.';

/** Reads the filters from the address; anything that is not a value of the contract is ignored, never sent. */
export function filtersOf(params: URLSearchParams): UnitFilterValues {
  const bank = params.get('banco');
  const page = params.get('pagina');
  return {
    bloodType: oneOf(BLOOD_TYPES, params.get('tipo')),
    component: oneOf(UNIT_COMPONENTS, params.get('componente')),
    status: oneOf(UNIT_STATUSES, params.get('estado')),
    bankId: bank !== null && UUID.test(bank) ? bank.toLowerCase() : undefined,
    expiringWithinDays: daysOf(params.get('dias')),
    // The address counts pages from 1, as people do; the API from 0.
    page: page !== null && /^\d{1,5}$/.test(page) && Number(page) >= 1 ? Math.min(Number(page) - 1, 10_000) : 0,
  };
}

/** Writes the filters to the address, leaving out what is not set (and the first page). */
export function paramsOf(filters: Partial<UnitFilterValues>): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.bloodType) params.set('tipo', filters.bloodType);
  if (filters.component) params.set('componente', filters.component);
  if (filters.status) params.set('estado', filters.status);
  if (filters.bankId) params.set('banco', filters.bankId);
  if (filters.expiringWithinDays !== undefined) params.set('dias', String(filters.expiringWithinDays));
  if (filters.page !== undefined && filters.page > 0) params.set('pagina', String(filters.page + 1));
  return params;
}

/** The link to the units with some filters set. */
export function unitsLink(filters: Partial<UnitFilterValues> = {}): string {
  const query = paramsOf(filters).toString();
  return query === '' ? UNITS_PATH : `${UNITS_PATH}?${query}`;
}

/** «Mostrando 21–40 de 57 unidades». */
export function rangeText(page: number, size: number, shown: number, total: number): string {
  if (total === 0 || shown === 0) return '0 unidades';
  const first = page * size + 1;
  return `Mostrando ${first}–${first + shown - 1} de ${total === 1 ? '1 unidad' : `${total} unidades`}`;
}

export const THRESHOLDS_QUERY_KEY = [...INVENTORY_QUERY_KEY, 'thresholds'] as const;
export const NOTE_THRESHOLDS = 'Una existencia es crítica cuando sus unidades disponibles son menos que su mínimo.';
export const NOTE_THRESHOLDS_READ_ONLY = 'Tu rol solo permite consultar los umbrales: los cambia la administración.';
export const NO_RULES = 'No hay reglas: todas las existencias usan el mínimo general.';

export const NOTE_READ_ONLY = 'Tu rol solo permite consultar: no puedes cambiar el estado de las unidades.';
export const NO_ACTIONS = 'Esta unidad ya no admite cambios de estado.';
export const EXPIRED_NOT_RELEASABLE = 'Una unidad caducada no se puede liberar.';

export type UnitAction = 'release' | 'quarantine' | 'discard';

/** The actions in the order the screen offers them. */
export const UNIT_ACTIONS: readonly UnitAction[] = ['release', 'quarantine', 'discard'];

export const ACTION_LABEL: Readonly<Record<UnitAction, string>> = {
  release: 'Liberar unidad',
  quarantine: 'Poner en cuarentena',
  discard: 'Descartar unidad',
};

export const ACTION_PENDING_LABEL: Readonly<Record<UnitAction, string>> = {
  release: 'Liberando…',
  quarantine: 'Guardando…',
  discard: 'Descartando…',
};

export const ACTION_DESCRIPTION: Readonly<Record<UnitAction, string>> = {
  release: 'La unidad saldrá de cuarentena y contará como disponible.',
  quarantine: 'La unidad quedará bloqueada: no se podrá reservar ni despachar hasta que se libere.',
  discard: 'Descartar una unidad es definitivo: no se puede deshacer.',
};

/** After a reload the unit no longer admits the action that failed (it changed since it was read). */
export const ACTION_GONE = 'La acción ya no está disponible para esta unidad.';

/** What each write says when it worked. */
export const DONE_TEXT: Readonly<Record<UnitAction, string>> = {
  release: 'Unidad liberada: ya está disponible.',
  quarantine: 'Unidad puesta en cuarentena.',
  discard: 'Unidad descartada.',
};
