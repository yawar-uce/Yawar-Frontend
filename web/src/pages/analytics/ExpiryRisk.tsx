import { formatLocalDate } from '@yawar/shared';
import { getExpiryRisk, type ExpiryRiskItem } from '@yawar/shared/analytics';
import { analyticsFailure } from '@yawar/shared/analyticsFailure';
import { countText, NO_DATA, seriesName, unitsNumberText } from '@yawar/shared/analyticsView';
import { Card, Table, type TableColumn } from '../../ui';
import { useRead } from '../useRead';
import { ReadError } from './AnalyticsBits';
import { ANALYTICS_PATH, ANALYTICS_QUERY_KEY } from './analyticsText';

const TITLE_RISK = 'Unidades en riesgo de caducar';
const RISK_COLUMNS: ReadonlyArray<TableColumn<ExpiryRiskItem>> = [
  { key: 'name', header: 'Tipo y componente', render: ({ bloodType, component }) => seriesName(bloodType, component) },
  { key: 'available', header: 'Disponibles', numeric: true, render: ({ available }) => countText(available) },
  { key: 'unitsAtRisk', header: 'En riesgo', numeric: true, render: ({ unitsAtRisk }) => countText(unitsAtRisk) },
  { key: 'firstExpiry', header: 'Primera caducidad', render: ({ firstExpiry }) => (firstExpiry ? formatLocalDate(firstExpiry) : NO_DATA) },
  { key: 'weeklyDemand', header: 'Demanda semanal prevista', numeric: true, render: ({ weeklyDemand }) => (weeklyDemand === null ? 'Sin pronóstico' : unitsNumberText(weeklyDemand)) },
];
const seriesKey = ({ bloodType, component }: ExpiryRiskItem) => `${bloodType} ${component}`;

/**
 * The units that would expire before the forecast demand uses them (GET /expiry-risk). Only mounted for the roles that may see
 * them, so recruitment never asks. It fails alone: the indicators stay.
 */
export function ExpiryRisk() {
  const { data, failure, retry } = useRead(ANALYTICS_QUERY_KEY, ['expiry-risk'], (api, signal) => getExpiryRisk(api, undefined, signal), analyticsFailure);
  const total = data?.totalAtRisk ?? 0;
  return (
    <Card as="section" heading={TITLE_RISK} headingLevel={2}>
      {failure && <ReadError failure={failure} title="No pudimos cargar las unidades en riesgo" path={ANALYTICS_PATH} onRetry={retry} />}
      {data?.items.length === 0 && <p>No hay unidades disponibles, así que ninguna está en riesgo.</p>}
      {data && data.items.length > 0 && (
        <>
          <p>
            {total === 0
              ? 'Ninguna unidad disponible está en riesgo de caducar.'
              : total === 1
                ? '1 unidad disponible caducaría antes de usarse, según la demanda prevista.'
                : `${countText(total)} unidades disponibles caducarían antes de usarse, según la demanda prevista.`}
          </p>
          <Table caption={TITLE_RISK} captionHidden columns={RISK_COLUMNS} rows={data.items} getRowKey={seriesKey} rowHeaderKey="name" />
        </>
      )}
    </Card>
  );
}
