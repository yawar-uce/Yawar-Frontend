import { ecuadorDayKey, formatLocalDate } from '@yawar/shared';
import { getDashboard, getExpiryRisk, type Dashboard, type ExpiryRiskItem, type StockLevel } from '@yawar/shared/analytics';
import { canSeeExpiryRisk } from '@yawar/shared/analyticsAccess';
import { analyticsFailure } from '@yawar/shared/analyticsFailure';
import { weekSeries } from '@yawar/shared/analyticsSeries';
import { periodError, periodErrorText, periodText } from '@yawar/shared/analyticsPeriod';
import { campaignSumText, countText, dataSinceText, hoursText, NO_DATA, percentText, seriesName, seriesSummaryText, unitsNumberText, updatedAtText } from '@yawar/shared/analyticsView';
import { canReadInventory } from '@yawar/shared/inventoryAccess';
import { lazy, Suspense, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Alert, Button, ButtonLink, Card, ErrorState, Table, TextInput, type TableColumn } from '../ui';
import { ReadError } from './analytics/AnalyticsBits';
import { ANALYTICS_PATH, ANALYTICS_QUERY_KEY, dateOf, FORECAST_PATH, TITLE_DASHBOARD } from './analytics/analyticsText';
import { InventoryFrame } from './inventory/InventoryFrame';
import { INVENTORY_PATH } from './inventory/inventoryText';
import { OptionSelect } from './inventory/UnitBits';
import { useRoles } from './inventory/useInventory';
import { usePointCatalog } from './usePointCatalog';
import { useRead } from './useRead';

/** The chart is a chunk of its own, shared by the analytics screens: the figures do not wait for it. */
const WeekChart = lazy(() => import('../ui/chart/WeekChart').then((module) => ({ default: module.WeekChart })));
const CHART_LOADING = <p className="donor-note">Cargando el gráfico…</p>;

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const DONATION = { one: 'donación', many: 'donaciones' };
const UNIT = { one: 'unidad', many: 'unidades' };
const TITLE_STOCK = 'Existencias por tipo y componente';
const TITLE_RISK = 'Unidades en riesgo de caducar';
const UNAVAILABLE = 'El tablero no está disponible';

const STOCK_COLUMNS: ReadonlyArray<TableColumn<StockLevel>> = [
  { key: 'name', header: 'Tipo y componente', render: ({ bloodType, component }) => seriesName(bloodType, component) },
  { key: 'available', header: 'Disponibles', numeric: true, render: ({ available }) => countText(available) },
  { key: 'reserved', header: 'Reservadas', numeric: true, render: ({ reserved }) => countText(reserved) },
];
const RISK_COLUMNS: ReadonlyArray<TableColumn<ExpiryRiskItem>> = [
  { key: 'name', header: 'Tipo y componente', render: ({ bloodType, component }) => seriesName(bloodType, component) },
  { key: 'available', header: 'Disponibles', numeric: true, render: ({ available }) => countText(available) },
  { key: 'unitsAtRisk', header: 'En riesgo', numeric: true, render: ({ unitsAtRisk }) => countText(unitsAtRisk) },
  { key: 'firstExpiry', header: 'Primera caducidad', render: ({ firstExpiry }) => (firstExpiry ? formatLocalDate(firstExpiry) : NO_DATA) },
  { key: 'weeklyDemand', header: 'Demanda semanal prevista', numeric: true, render: ({ weeklyDemand }) => (weeklyDemand === null ? 'Sin pronóstico' : unitsNumberText(weeklyDemand)) },
];
const seriesKey = ({ bloodType, component }: { bloodType: string; component: string }) => `${bloodType} ${component}`;

function Tiles({ items }: { items: ReadonlyArray<readonly [name: string, value: string]> }) {
  return (
    <dl className="inv-tiles">
      {items.map(([name, value]) => (
        <div key={name} className="inv-tile">
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The units that would expire before the forecast demand uses them (GET /expiry-risk). Only mounted for the roles that may see
 * them, so recruitment never asks. It fails alone: the indicators stay.
 */
function ExpiryRisk() {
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

/** The indicators of one answer. Before the service has heard anything (`dataSince` null) nothing is known: «Sin datos», not zero. */
function Figures({ data, roles }: { data: Dashboard; roles: readonly string[] }) {
  const { donations, expiry, demand, alerts, campaigns, stock } = data;
  const known = data.dataSince !== null;
  const count = (value: number) => (known ? countText(value) : NO_DATA);
  const sum = (value: number) => (known ? campaignSumText(value, campaigns.masked) : NO_DATA);
  const donated = weekSeries(donations.byWeek.map(({ weekStart, count: value }) => ({ weekStart, value })), data.period);
  const asked = weekSeries(demand.byWeek.map(({ weekStart, units: value }) => ({ weekStart, value })), data.period);

  return (
    <>
      <p className="donor-note">{updatedAtText(data.updatedAt)}</p>
      <p className="donor-note">{dataSinceText(data.dataSince)}</p>
      {data.pointId && (
        <p className="donor-note">
          Las existencias, las donaciones, la caducidad y las alertas de stock son del punto elegido. La demanda, las excursiones y las campañas son de toda la red.
        </p>
      )}

      <Card as="section" heading="Donaciones" headingLevel={2}>
        <Tiles items={[['Donaciones registradas', count(donations.total)]]} />
        {known && (
          <Suspense fallback={CHART_LOADING}>
            <WeekChart title="Donaciones por semana" summary={seriesSummaryText(donated, DONATION)} points={donated} noun={DONATION} />
          </Suspense>
        )}
      </Card>

      <Card as="section" heading="Demanda de los hospitales" headingLevel={2}>
        <Tiles
          items={[
            ['Solicitudes de hospitales', count(demand.requests)],
            ['Unidades solicitadas', count(demand.units)],
            ['Entregas', count(demand.delivered)],
            ['Tiempo hasta la entrega (mediana)', hoursText(demand.medianHoursToDelivery)],
            ['Tiempo hasta la entrega (9 de cada 10)', hoursText(demand.p90HoursToDelivery)],
          ]}
        />
        {known && (
          <Suspense fallback={CHART_LOADING}>
            <WeekChart title="Unidades solicitadas por semana" summary={seriesSummaryText(asked, UNIT)} points={asked} noun={UNIT} />
          </Suspense>
        )}
      </Card>

      <Card as="section" heading="Caducidad y alertas" headingLevel={2}>
        <Tiles
          items={[
            ['Tasa de caducidad', percentText(expiry.rate)],
            ['Alertas de stock crítico', count(alerts.stockCritical)],
            ['Excursiones de temperatura', count(alerts.excursions)],
          ]}
        />
        {known && (
          <p className="donor-note">
            {expiry.ended === 0
              ? 'Ninguna unidad salió del stock en este período.'
              : `${countText(expiry.expired)} de las ${countText(expiry.ended)} unidades que salieron del stock habían caducado.`}
          </p>
        )}
      </Card>

      <Card as="section" heading="Campañas" headingLevel={2}>
        <Tiles
          items={[
            ['Campañas lanzadas', count(campaigns.launched)],
            ['Campañas cerradas', count(campaigns.closed)],
            ['Personas invitadas', sum(campaigns.invited)],
            ['Citas por campañas', sum(campaigns.appointments)],
            ['Donaciones por campañas', sum(campaigns.donations)],
          ]}
        />
        {known && campaigns.masked && <p className="donor-note">Algún total se publicó como «menos de 5», así que estas sumas son un mínimo.</p>}
      </Card>

      <Card as="section" heading={TITLE_STOCK} headingLevel={2}>
        <p className="donor-note">
          Estas cifras sirven para analizar. El stock con el que se opera es el del inventario. {canReadInventory(roles) && <Link to={INVENTORY_PATH}>Ver las existencias en el inventario</Link>}
        </p>
        {stock.items.length === 0 ? (
          <p>{known ? 'No hay unidades disponibles ni reservadas.' : NO_DATA}</p>
        ) : (
          <Table caption={TITLE_STOCK} captionHidden columns={STOCK_COLUMNS} rows={stock.items} getRowKey={seriesKey} rowHeaderKey="name" />
        )}
        {stock.unknownUnits > 0 && (
          <p className="donor-note">
            {stock.unknownUnits === 1 ? '1 unidad con datos incompletos no está en esta tabla.' : `${countText(stock.unknownUnits)} unidades con datos incompletos no están en esta tabla.`}
          </p>
        )}
      </Card>

      {canSeeExpiryRisk(roles) && <ExpiryRisk />}
    </>
  );
}

/**
 * «Tablero de indicadores» (GET /analytics/dashboard) for recruitment, logistics, administration and audit: donations, demand,
 * expiry, alerts, campaigns and stock of a period, for the whole network or one point. The period and the point live in the
 * address. A figure that is not known says «Sin datos», never 0; when the service does not answer, or a refresh fails, no figure
 * is shown: an old one would pass for current. These figures are to analyse; the stock to operate with is the inventory's.
 */
export function StaffAnalytics() {
  const [params, setParams] = useSearchParams();
  const roles = useRoles();
  const catalog = usePointCatalog();
  const pointId = UUID.test(params.get('punto') ?? '') ? (params.get('punto') as string) : undefined;
  const typed = { from: dateOf(params.get('desde')), to: dateOf(params.get('hasta')) };
  const inAddress = params.has('desde') || params.has('hasta');
  const period = inAddress && periodError(typed, ecuadorDayKey(new Date())) === null ? typed : undefined;
  const key = `${period?.from ?? ''} ${period?.to ?? ''}`;
  const [draft, setDraft] = useState({ key, from: period?.from ?? '', to: period?.to ?? '', error: '' });
  // The address changed (a link, the back button): the form shows its period.
  if (draft.key !== key) setDraft({ key, from: period?.from ?? '', to: period?.to ?? '', error: '' });

  const { data, failure, retry, frame } = useRead(
    ANALYTICS_QUERY_KEY,
    ['dashboard', key, pointId ?? ''],
    (api, signal) => getDashboard(api, { ...period, pointId }, signal),
    analyticsFailure,
  );
  // A refresh failed: the answer on screen may be old, so it is not shown.
  const stale = Boolean(data) && frame.refreshFailed;

  const change = (edit: (next: URLSearchParams) => void) => {
    const next = new URLSearchParams(params);
    edit(next);
    setParams(next);
  };
  const apply = (event: FormEvent) => {
    event.preventDefault();
    const { from, to } = draft;
    const error = from === '' && to === '' ? null : periodError({ from, to }, ecuadorDayKey(new Date()));
    if (error) return setDraft({ ...draft, error: periodErrorText(error) });
    change((next) => {
      next.delete('desde');
      next.delete('hasta');
      if (from) {
        next.set('desde', from);
        next.set('hasta', to);
      }
    });
  };

  return (
    <InventoryFrame
      title={TITLE_DASHBOARD}
      note="Cifras para analizar, calculadas a partir de lo que pasa en la red. Sin fechas se muestran los últimos 30 días."
      status={frame.loading ? 'Cargando los indicadores…' : data && !stale ? periodText(data.period) : ''}
      {...frame}
      refreshFailed={false}
    >
      <div className="donor-actions">
        <ButtonLink variant="ghost" to={FORECAST_PATH}>
          Ver el pronóstico de demanda
        </ButtonLink>
      </div>
      <form className="inv-filters" aria-label="Filtros" noValidate onSubmit={apply}>
        <TextInput label="Desde" type="date" value={draft.from} error={draft.error || undefined} onChange={(event) => setDraft({ ...draft, from: event.target.value })} />
        <TextInput label="Hasta" type="date" value={draft.to} onChange={(event) => setDraft({ ...draft, to: event.target.value })} />
        <OptionSelect
          label="Punto"
          all="Toda la red"
          value={pointId ?? ''}
          options={(catalog.data?.points ?? []).map(({ id, name }) => ({ value: id, label: name }))}
          onChange={(value) => change((next) => (value ? next.set('punto', value) : next.delete('punto')))}
        />
        <div className="inv-filters__actions">
          <Button type="submit">Aplicar</Button>
        </div>
      </form>
      {inAddress && !period && (
        <Alert tone="warning" title="El período de la dirección no es válido: se muestran los últimos 30 días." live={false} />
      )}

      {failure && <ReadError failure={failure} title={UNAVAILABLE} path={ANALYTICS_PATH} onRetry={retry} />}
      {stale && <ErrorState title={UNAVAILABLE} detail="No pudimos actualizar los indicadores. No mostramos las cifras anteriores porque pueden haber cambiado." onRetry={retry} />}
      {data && !stale && <Figures data={data} roles={roles} />}
    </InventoryFrame>
  );
}
