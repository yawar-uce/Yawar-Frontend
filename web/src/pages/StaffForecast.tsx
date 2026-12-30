import { formatEcuadorDateTime, formatLocalDate } from '@yawar/shared';
import { listForecasts, listModels, type Dataset, type Forecast, type ModelVersion } from '@yawar/shared/analytics';
import { canTrainModels } from '@yawar/shared/analyticsAccess';
import { analyticsFailure } from '@yawar/shared/analyticsFailure';
import { addDays } from '@yawar/shared/analyticsSeries';
import { forecastNote, mapeText, methodText, METRIC_HELP, modelStatusText } from '@yawar/shared/analyticsForecastView';
import { percentText, seriesName, unitsNumberText } from '@yawar/shared/analyticsView';
import { useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { Alert, Card, Select, Table, type TableColumn } from '../ui';
import type { WeekChartPoint } from '../ui/chart/weekChartMath';
import { ReadError } from './analytics/AnalyticsBits';
import { ANALYTICS_PATH, ANALYTICS_QUERY_KEY, TITLE_FORECAST } from './analytics/analyticsText';
import './analytics/analytics.css';
import { InventoryFrame } from './inventory/InventoryFrame';
import { useRoles } from './inventory/useInventory';
import { useRead } from './useRead';

/** The chart is the chunk the analytics screens share; the training is one only an administrator downloads. */
const WeekChart = lazy(() => import('../ui/chart/WeekChart').then((module) => ({ default: module.WeekChart })));
const TrainPanel = lazy(() => import('./analytics/TrainPanel').then((module) => ({ default: module.TrainPanel })));

const UNIT = { one: 'unidad', many: 'unidades' };
const TITLE_ERRORS = 'Error del pronóstico';
const TITLE_VERSIONS = 'Versiones del modelo';
const UNAVAILABLE = 'El pronóstico no está disponible';
/** A history that ended long before the forecast is not padded week by week for ever. */
const GAP_WEEKS_MAX = 26;
const keyOf = ({ bloodType, component }: Pick<Forecast, 'bloodType' | 'component'>) => `${bloodType}.${component}`;
const weeksText = (count: number) => (count === 1 ? '1 semana' : `${count} semanas`);

/**
 * The weeks to draw: what happened, then the forecast. When the history ends before the week that precedes the forecast (the
 * model is older than a week) the weeks between are gaps: nothing is known about them, and no line crosses them.
 */
function pointsOf({ history = [], weeks }: Forecast): WeekChartPoint[] {
  const points: WeekChartPoint[] = history.map(({ weekStart, units }) => ({ weekStart, value: units }));
  const last = history[history.length - 1]?.weekStart;
  if (last && weeks.length > 0) {
    for (let week = addDays(last, 7), left = GAP_WEEKS_MAX; week < weeks[0].weekStart && left > 0; week = addDays(week, 7), left -= 1) points.push({ weekStart: week, value: null });
  }
  return [...points, ...weeks.map(({ weekStart, demand, low, high }) => ({ weekStart, value: demand, low, high, forecast: true }))];
}

function summaryOf({ history = [], weeks }: Forecast): string {
  const [next] = weeks;
  const said = history.length > 0 ? `Historia de ${weeksText(history.length)} y pronóstico de ${weeks.length}.` : `Sin historia; pronóstico de ${weeksText(weeks.length)}.`;
  return `${said} La próxima, la del ${formatLocalDate(next.weekStart)}: ${unitsNumberText(next.demand)} unidades, entre ${unitsNumberText(next.low)} y ${unitsNumberText(next.high)}.`;
}

interface ErrorRow {
  name: string;
  current: string;
  baseline: string;
}

/** MAPE and WAPE of the method in force, beside the moving average when the service compared them, with each acronym in words. */
function Errors({ forecast }: { forecast: Forecast }) {
  const { baseline, method } = forecast;
  const mape = mapeText(forecast);
  const rows: ErrorRow[] = [
    { name: 'MAPE', current: mape.value, baseline: baseline ? mapeText(baseline).value : '' },
    { name: 'WAPE', current: percentText(forecast.wape), baseline: baseline ? percentText(baseline.wape) : '' },
  ];
  const columns: Array<TableColumn<ErrorRow>> = [
    { key: 'name', header: 'Medida' },
    { key: 'current', header: methodText(method), numeric: true },
    ...(baseline ? [{ key: 'baseline', header: 'Promedio móvil', numeric: true } satisfies TableColumn<ErrorRow>] : []),
  ];
  return (
    <>
      <Table caption={TITLE_ERRORS} captionHidden columns={columns} rows={rows} getRowKey={({ name }) => name} rowHeaderKey="name" />
      {mape.reason && <p className="donor-note">{mape.reason}</p>}
      {baseline && <p className="donor-note">Las dos columnas se midieron sobre las mismas semanas de prueba.</p>}
      {method === 'MOVING_AVERAGE' && <p className="donor-note">El método vigente ya es el promedio móvil: no hay otro con el que compararlo.</p>}
      <p className="donor-note">{METRIC_HELP.mape}</p>
      <p className="donor-note">{METRIC_HELP.wape}</p>
    </>
  );
}

function Series({ forecast }: { forecast: Forecast }) {
  const name = seriesName(forecast.bloodType, forecast.component);
  const note = forecastNote(forecast);
  const drawn = forecast.status === 'OK' && forecast.weeks.length > 0;
  return (
    <Card as="section" heading={name} headingLevel={2}>
      {note && <Alert tone={note.kind === 'short' ? 'info' : 'warning'} title={note.text} live={false} />}
      {drawn && (
        <>
          <p>Método: {methodText(forecast.method)}</p>
          <Suspense fallback={<p className="donor-note">Cargando el gráfico…</p>}>
            <WeekChart title={`Demanda semanal de ${name}`} summary={summaryOf(forecast)} points={pointsOf(forecast)} noun={UNIT} />
          </Suspense>
          <Errors forecast={forecast} />
        </>
      )}
    </Card>
  );
}

const VERSION_COLUMNS: ReadonlyArray<TableColumn<ModelVersion>> = [
  { key: 'version', header: 'Versión' },
  { key: 'status', header: 'Estado', render: ({ status }) => modelStatusText(status) },
  { key: 'trainedAt', header: 'Entrenada', render: ({ trainedAt }) => formatEcuadorDateTime(trainedAt) },
  { key: 'wape', header: 'WAPE', numeric: true, render: ({ wape }) => percentText(wape) },
  { key: 'mape', header: 'MAPE', numeric: true, render: ({ mape }) => percentText(mape) },
];

/** The versions of the model, the newest first (GET /models). They fail alone: the forecast stays. */
function Versions({ dataset, path }: { dataset: Dataset; path: string }) {
  const { data, failure, retry } = useRead(ANALYTICS_QUERY_KEY, ['models', dataset], (api, signal) => listModels(api, { dataset: dataset === 'DEMO' ? dataset : undefined }, signal), analyticsFailure);
  return (
    <Card as="section" heading={TITLE_VERSIONS} headingLevel={2}>
      <p className="donor-note">Una versión nueva solo reemplaza a la vigente si su error (WAPE) es menor sobre las mismas semanas.</p>
      {failure && <ReadError failure={failure} title="No pudimos cargar las versiones" path={path} onRetry={retry} />}
      {data?.items.length === 0 && <p>Todavía no hay versiones.</p>}
      {data && data.items.length > 0 && <Table caption={TITLE_VERSIONS} captionHidden columns={VERSION_COLUMNS} rows={data.items} getRowKey={({ version }) => String(version)} rowHeaderKey="version" />}
      {data && data.totalPages > 1 && <p className="donor-note">Se muestran las {data.items.length} más recientes de {data.totalItems}.</p>}
    </Card>
  );
}

/**
 * «Pronóstico de demanda» (GET /analytics/forecasts) for recruitment, logistics, administration and audit: the weekly demand of
 * one blood type and component, what happened and what is expected with its interval, the method in force and its errors. The
 * real data are the default; the fictitious ones (three years, to show a season) are asked for, and a notice stays on the whole
 * screen while they are shown. The series and the dataset live in the address. Only an administrator trains.
 */
export function StaffForecast() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const roles = useRoles();
  const client = useQueryClient();
  const dataset: Dataset = params.get('datos') === 'ficticios' ? 'DEMO' : 'REAL';
  const path = location.pathname + location.search;
  const { data, failure, retry, frame } = useRead(ANALYTICS_QUERY_KEY, ['forecasts', dataset], (api, signal) => listForecasts(api, { dataset: dataset === 'DEMO' ? dataset : undefined }, signal), analyticsFailure);
  const forecast = data?.items.find((item) => keyOf(item) === params.get('serie')) ?? data?.items[0];

  const show = (next: Dataset) => setParams(next === 'DEMO' ? { datos: 'ficticios' } : {});
  const choose = (serie: string) => {
    const next = new URLSearchParams(params);
    next.set('serie', serie);
    setParams(next);
  };

  return (
    <InventoryFrame
      title={TITLE_FORECAST}
      back={{ to: ANALYTICS_PATH, label: 'Volver al tablero' }}
      note="La demanda de cada semana que se espera, con el intervalo en el que cae 8 de cada 10 veces."
      status={
        frame.loading
          ? 'Cargando el pronóstico…'
          : !data
            ? ''
            : data.modelVersion === null || !data.trainedAt
              ? 'Todavía no se ha entrenado ningún modelo.'
              : `Versión vigente: ${data.modelVersion}, entrenada el ${formatEcuadorDateTime(data.trainedAt)}.`
      }
      {...frame}
    >
      {dataset === 'DEMO' && (
        <div className="an-demo">
          <Alert tone="warning" title="Datos ficticios" live={false}>
            <p>Estas cifras son de demostración: no describen la red real.</p>
          </Alert>
        </div>
      )}
      <fieldset className="an-dataset">
        <legend>Datos</legend>
        {(['REAL', 'DEMO'] as const).map((value) => (
          <label key={value}>
            <input type="radio" name="an-dataset" checked={dataset === value} onChange={() => show(value)} />
            {value === 'DEMO' ? 'Datos ficticios' : 'Datos reales'}
          </label>
        ))}
      </fieldset>

      {failure && <ReadError failure={failure} title={UNAVAILABLE} path={path} onRetry={retry} />}
      {data && (
        <>
          {forecast && (
            <>
              <div className="inv-filters">
                <Select label="Tipo y componente" value={keyOf(forecast)} onChange={(event) => choose(event.target.value)}>
                  {data.items.map((item) => (
                    <option key={keyOf(item)} value={keyOf(item)}>
                      {seriesName(item.bloodType, item.component)}
                    </option>
                  ))}
                </Select>
              </div>
              <Series forecast={forecast} />
            </>
          )}
          {data.items.length === 0 && <p>No hay ninguna serie que pronosticar todavía.</p>}
          <Versions dataset={dataset} path={path} />
          {canTrainModels(roles) && (
            <Suspense fallback={null}>
              <TrainPanel key={dataset} dataset={dataset} path={path} onDone={() => void client.invalidateQueries({ queryKey: ANALYTICS_QUERY_KEY })} />
            </Suspense>
          )}
        </>
      )}
    </InventoryFrame>
  );
}
