import { formatEcuadorDateTime } from '@yawar/shared';
import { listModels, type Dataset, type ModelVersion } from '@yawar/shared/analytics';
import { analyticsFailure } from '@yawar/shared/analyticsFailure';
import { modelStatusText } from '@yawar/shared/analyticsForecastView';
import { percentText } from '@yawar/shared/analyticsView';
import { Card, Table, type TableColumn } from '../../ui';
import { useRead } from '../useRead';
import { ReadError } from './AnalyticsBits';
import { ANALYTICS_QUERY_KEY } from './analyticsText';

const TITLE_VERSIONS = 'Versiones del modelo';
const VERSION_COLUMNS: ReadonlyArray<TableColumn<ModelVersion>> = [
  { key: 'version', header: 'Versión' },
  { key: 'status', header: 'Estado', render: ({ status }) => modelStatusText(status) },
  { key: 'trainedAt', header: 'Entrenada', render: ({ trainedAt }) => formatEcuadorDateTime(trainedAt) },
  { key: 'wape', header: 'WAPE', numeric: true, render: ({ wape }) => percentText(wape) },
  { key: 'mape', header: 'MAPE', numeric: true, render: ({ mape }) => percentText(mape) },
];

/** The versions of the model, the newest first (GET /models). They fail alone: the forecast stays. */
export function ModelVersions({ dataset, path }: { dataset: Dataset; path: string }) {
  const { data, failure, retry } = useRead(ANALYTICS_QUERY_KEY, ['models', dataset], (api, signal) => listModels(api, { dataset: dataset === 'DEMO' ? dataset : undefined }, signal), analyticsFailure);
  return (
    <Card as="section" heading={TITLE_VERSIONS} headingLevel={2}>
      <p className="donor-note">Una versión nueva solo reemplaza a la vigente si su error (WAPE) es menor sobre las mismas semanas o si pronostica una serie que la vigente no puede.</p>
      {failure && <ReadError failure={failure} title="No pudimos cargar las versiones" path={path} onRetry={retry} />}
      {data?.items.length === 0 && <p>Todavía no hay versiones.</p>}
      {data && data.items.length > 0 && <Table caption={TITLE_VERSIONS} captionHidden columns={VERSION_COLUMNS} rows={data.items} getRowKey={({ version }) => String(version)} rowHeaderKey="version" />}
      {data && data.totalPages > 1 && <p className="donor-note">Se muestran las {data.items.length} más recientes de {data.totalItems}.</p>}
    </Card>
  );
}
