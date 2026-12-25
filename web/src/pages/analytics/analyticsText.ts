/** The analytics screens (ms-analytics): routes, query keys and the copy more than one of them uses. */
export const ANALYTICS_PATH = '/staff/analytics';
export const FORECAST_PATH = '/staff/analytics/forecast';
export const REPORTS_PATH = '/staff/analytics/reports';

/** Every query of analytics starts with this key, so «Actualizar» reads again everything of the service on screen. */
export const ANALYTICS_QUERY_KEY = ['analytics'] as const;

export const TITLE_DASHBOARD = 'Tablero de indicadores';
export const TITLE_FORECAST = 'Pronóstico de demanda';
export const TITLE_REPORTS = 'Reportes de indicadores';

/** A date of the address, or nothing: what somebody typed there is never sent as it came. */
export const dateOf = (text: string | null): string => (text && /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : '');
