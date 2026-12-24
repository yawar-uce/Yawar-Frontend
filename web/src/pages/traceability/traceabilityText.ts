/** The traceability screens (ms-traceability): routes, query key and the small decisions of the views. */
export const TRACE_PATH = '/staff/traceability';
export const tracePath = (unitId: string) => `${TRACE_PATH}/units/${encodeURIComponent(unitId)}`;

export const TITLE_SEARCH = 'Trazabilidad de unidades';
export const TITLE_CHAIN = 'Trazabilidad de la unidad';
