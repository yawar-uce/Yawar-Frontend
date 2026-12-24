import type { UnitSearch, UnitSummary } from '@yawar/shared/traceability';
import { missingLinkText } from '@yawar/shared/traceabilityView';

/** The traceability screens (ms-traceability): routes, query key and the small decisions of the views. */
export const TRACE_PATH = '/staff/traceability';
export const tracePath = (unitId: string) => `${TRACE_PATH}/units/${encodeURIComponent(unitId)}`;
export const LEDGER_PATH = '/staff/traceability/events';

/** Every query of the traceability starts with this key, so one invalidation refreshes them all. */
export const TRACE_QUERY_KEY = ['traceability'] as const;

export const TITLE_SEARCH = 'Trazabilidad de unidades';
export const TITLE_CHAIN = 'Trazabilidad de la unidad';
export const TITLE_LEDGER = 'Registro de eventos';

/** What a unit is searched by: the name in the address, the parameter of the API and the label. Never the donor: an address is kept in the history. */
export const SEARCH_BY = [
  { value: 'unidad', parameter: 'unitId', label: 'Unidad' },
  { value: 'donacion', parameter: 'donationId', label: 'Donación' },
  { value: 'solicitud', parameter: 'requestId', label: 'Solicitud' },
] as const satisfies ReadonlyArray<{ value: string; parameter: keyof UnitSearch; label: string }>;

export const ID_ERROR = 'Pega el identificador completo: 36 caracteres con guiones.';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** The id a person pasted, or undefined when it is not a whole one. */
export function idOf(text: string | null): string | undefined {
  const id = (text ?? '').trim().toLowerCase();
  return UUID.test(id) ? id : undefined;
}

/** The page of the address, which counts from 1 as people do; the API counts from 0. */
export function pageOf(params: URLSearchParams): number {
  const page = params.get('pagina') ?? '';
  return /^[1-9]\d{0,3}$/.test(page) ? Number(page) - 1 : 0;
}

/** The same address on another page (from 0); the first one is not written. */
export function withPage(params: URLSearchParams, page: number): URLSearchParams {
  const next = new URLSearchParams(params);
  if (page > 0) next.set('pagina', String(page + 1));
  else next.delete('pagina');
  return next;
}

/** «Falta el registro de la donación. Falta el despacho.» */
export const missingText = ({ missingLinks }: Pick<UnitSummary, 'missingLinks'>): string => missingLinks.map((link) => `${missingLinkText(link)}.`).join(' ');

export const NO_DATA = 'Sin datos';

/** Why a reservation was released; a reason this version does not know is shown as it came. */
export const RELEASE_REASON_TEXT: Readonly<Record<string, string>> = {
  REQUESTED: 'La liberó la solicitud.',
  EXPIRED: 'Venció el plazo de la reserva.',
  UNIT_BLOCKED: 'La unidad se bloqueó.',
};
