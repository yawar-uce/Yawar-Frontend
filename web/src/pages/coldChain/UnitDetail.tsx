import type { FridgeDashboardItem, SeriesPoint } from '@yawar/shared/coldChain';
import { componentName, formatDegrees, formatSince, formatTemperature, rangeText } from '@yawar/shared/coldChainView';
import { lazy, Suspense, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, EmptyState, ErrorState, Icon, Table, type TableColumn } from '../../ui';
import { isTransient, statusOf } from '../donorMessages';
import { coldChainErrorMessage, NOTE_BUCKET_LAG, STATUS_ICON } from './coldChainText';
import {
  chartExcursions,
  chartTitle,
  DETAIL_HOURS,
  excursionLine,
  excursionsOf,
  hoursText,
  pointHour,
  READING_KIND_TEXT,
  readingKind,
  DETAIL_RESOLUTION,
  type DetailHours,
  type ReadingKind,
} from './detailModel';
import { DemoChip, LastReading, StatusChip } from './UnitsList';
import type { FridgeDetail } from './useFridgeDetail';

// The chart is a chunk of its own: nobody who only reads the list downloads it.
const TemperatureChart = lazy(() => import('../../ui/chart/TemperatureChart').then((module) => ({ default: module.TemperatureChart })));

/** Rows of the table shown at first and added by «Mostrar más»: a day of readings is more than a person scans. */
const ROWS_STEP = 30;

interface Props {
  /** The fridge as the server gave it for this unit (`GET /fridges/{id}`), or the item of the list while it loads. */
  fridge: FridgeDashboardItem | undefined;
  detail: FridgeDetail;
  /** The server's now (`generatedAt` of the counts). */
  serverNow: string;
  hours: DetailHours;
  onHours: (hours: DetailHours) => void;
  onClose: () => void;
  /** A sentence for the polite region of the page (the reading the keyboard is on); '' clears it. */
  onAnnounce: (text: string) => void;
}

interface Row {
  point: SeriesPoint;
  kind: ReadingKind;
}

/**
 * The detail of one unit (HU-14): the temperature chart of the last 6 or 24 hours, the excursions of the server in words, and
 * the same readings as a table (the full alternative to the chart). Keyed by the unit by the caller, so the title takes the
 * focus each time another unit opens.
 */
export function UnitDetail({ fridge, detail, serverNow, hours, onHours, onClose, onAnnounce }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  const readingsHeading = useRef<HTMLHeadingElement>(null);
  const [rowsShown, setRowsShown] = useState(ROWS_STEP);
  const [onlyOut, setOnlyOut] = useState(false);

  // Focus is moved before the browser paints, so it is already in place when the view changes (and tests can rely on it).
  useLayoutEffect(() => {
    heading.current?.focus();
  }, []);

  const range = useMemo(() => (fridge ? { tempMin: fridge.tempMin, tempMax: fridge.tempMax } : undefined), [fridge]);
  const { readings, windowStart } = detail;
  const resolution = DETAIL_RESOLUTION;
  const points = readings?.points;

  // The end of the window: the server's now, never before the newest point (a bucket can start after the counts were taken).
  const end = useMemo(() => {
    const newest = points && points.length > 0 ? Date.parse(points[points.length - 1].at) + 1 : 0;
    return new Date(Math.max(Date.parse(readings?.serverTime ?? serverNow), Date.parse(serverNow), newest));
  }, [points, readings?.serverTime, serverNow]);

  // The history failing must not leave the chart without its shading: the open excursion of the fridge (the server's) still draws.
  const { history: serverHistory, historyError } = detail;
  const excursions = useMemo(() => {
    const history = serverHistory ?? (historyError ? [] : undefined);
    return fridge && windowStart && history ? excursionsOf(fridge, history, windowStart, end.toISOString()) : undefined;
  }, [fridge, windowStart, serverHistory, historyError, end]);
  const shades = useMemo(() => (excursions ? chartExcursions(excursions) : []), [excursions]);

  const rows: Row[] = useMemo(
    () => (points && range ? [...points].reverse().map((point) => ({ point, kind: readingKind(point, range) })) : []),
    [points, range],
  );
  const outCount = useMemo(() => rows.filter((row) => row.kind !== 'in').length, [rows]);
  const visible = useMemo(() => (onlyOut ? rows.filter((row) => row.kind !== 'in') : rows), [rows, onlyOut]);

  // The chart starts where what was read starts: a part that was not read is neither drawn nor shown as a gap of the sensor.
  const chartFrom = readings?.missingBefore ?? windowStart;

  const name = fridge?.label ?? 'unidad';
  const bucket = resolution === '5min';
  // The 5-minute buckets arrive up to 10 minutes late: a unit that is sending now may have none yet, and saying «no envió
  // temperaturas» then would be false.
  const lastAt = fridge?.lastReading?.measuredAt;
  const bucketsPending = bucket && lastAt !== undefined && windowStart !== undefined && Date.parse(lastAt) >= Date.parse(windowStart);

  const columns: ReadonlyArray<TableColumn<Row>> = [
    { key: 'hour', header: bucket ? 'Hora de inicio' : 'Hora', render: (row) => <time dateTime={row.point.at}>{pointHour(row.point)}</time> },
    {
      key: 'temperature',
      header: bucket ? 'Promedio' : 'Temperatura',
      numeric: true,
      render: (row) => formatTemperature(row.point.avg),
    },
    ...(bucket
      ? [
          { key: 'min', header: 'Mínima', numeric: true, render: (row: Row) => formatDegrees(row.point.min) },
          { key: 'max', header: 'Máxima', numeric: true, render: (row: Row) => formatDegrees(row.point.max) },
        ]
      : []),
    {
      key: 'kind',
      header: 'Estado',
      render: (row) => (
        <span className={row.kind === 'in' ? 'cold-reading' : 'cold-reading cold-reading--out'}>
          {row.kind !== 'in' && <Icon icon={STATUS_ICON.EXCURSION} size={16} />}
          {READING_KIND_TEXT[row.kind]}
        </span>
      ),
    },
  ];

  const showOutOfRange = () => {
    setOnlyOut(true);
    setRowsShown(ROWS_STEP);
    readingsHeading.current?.focus();
  };

  return (
    <section aria-labelledby="cold-detail-title" className="cold-section cold-detail">
      <div className="cold-detail__head">
        <h2 id="cold-detail-title" ref={heading} tabIndex={-1}>
          Detalle de {name}
        </h2>
        <Button variant="secondary" onClick={onClose}>
          Cerrar detalle
        </Button>
      </div>

      {detail.fridgeError && !fridge ? (
        statusOf(detail.fridgeError) === 404 ? (
          <EmptyState title="No encontramos esa unidad" description="Puede que ya no esté registrada. Cierra el detalle y elige otra de la lista." />
        ) : (
          <ErrorState title="No pudimos cargar la unidad" detail={coldChainErrorMessage(detail.fridgeError)} onRetry={isTransient(statusOf(detail.fridgeError)) ? detail.retry : undefined} />
        )
      ) : !fridge || !range ? (
        <p className="donor-note">Cargando la unidad…</p>
      ) : (
        <>
          <p className="cold-detail__state">
            <StatusChip fridge={fridge} now={serverNow} /> <LastReading fridge={fridge} />{' '}
            <span className="cold-detail__range">
              {componentName(fridge.component)}. Rango permitido {rangeText(fridge)}
            </span>
          </p>

          <fieldset className="cold-range">
            <legend>Periodo</legend>
            <div className="cold-range__options">
              {DETAIL_HOURS.map((option) => (
                <div className="choice" key={option}>
                  <input
                    className="choice__input"
                    type="radio"
                    name="cold-range"
                    id={`cold-range-${option}`}
                    value={option}
                    checked={hours === option}
                    onChange={() => {
                      setRowsShown(ROWS_STEP);
                      onHours(option);
                    }}
                  />
                  <label className="choice__label" htmlFor={`cold-range-${option}`}>
                    {option} h
                  </label>
                </div>
              ))}
            </div>
          </fieldset>
          {bucket && <p className="donor-note">{NOTE_BUCKET_LAG}</p>}

          {detail.readingsError ? (
            <Alert tone="danger" live={false} title="No pudimos leer las lecturas de esta unidad">
              <p>{coldChainErrorMessage(detail.readingsError)}</p>
              <Button variant="secondary" onClick={detail.retry}>
                Reintentar
              </Button>
            </Alert>
          ) : !readings ? (
            <p className="donor-note">
              Cargando las lecturas…{detail.progress && ` Páginas leídas: ${detail.progress.read} de ${detail.progress.total}.`}
            </p>
          ) : (
            <>
              {!readings.complete && (
                <Alert tone="warning" live={false} title="Lista incompleta">
                  <p>
                    Se leyeron {readings.pagesRead} de {readings.pagesTotal} páginas de lecturas, las más recientes.
                    {readings.missingBefore &&
                      ` Faltan las anteriores a ${formatSince(readings.missingBefore, serverNow)}: el gráfico y la tabla empiezan ahí, y eso no es una interrupción del sensor.`}
                  </p>
                </Alert>
              )}
              {readings.points.length === 0 ? (
                bucketsPending ? (
                  <EmptyState
                    title="Los tramos de 5 minutos aún no están listos"
                    description="La unidad sí envió temperaturas en este periodo, pero los tramos tardan hasta 10 min en calcularse. Pulsa Actualizar en unos minutos."
                  />
                ) : (
                  <EmptyState title={`Sin lecturas en ${hoursText(hours)}`} description="La unidad no envió temperaturas en este periodo." />
                )
              ) : (
                <>
                  {/* The keyboard announcements are cleared when the focus leaves the chart. */}
                  <div onBlur={() => onAnnounce('')}>
                    <Suspense fallback={<p className="donor-note">Cargando el gráfico…</p>}>
                      <TemperatureChart
                        title={chartTitle(fridge, hours)}
                        points={readings.points}
                        resolution={resolution}
                        range={range}
                        from={new Date(chartFrom!)}
                        to={end}
                        now={end}
                        excursions={shades}
                        onAnnounce={onAnnounce}
                      />
                    </Suspense>
                  </div>
                </>
              )}

              <section aria-labelledby="cold-detail-excursions" className="cold-section">
                <h3 id="cold-detail-excursions">Excursiones de {hoursText(hours)}</h3>
                {detail.historyError ? (
                  <>
                    <p className="donor-note">No pudimos leer el historial de excursiones.{excursions && excursions.length > 0 ? ' El gráfico sombrea solo la excursión abierta.' : ''}</p>
                    <Button variant="secondary" onClick={detail.retryHistory}>
                      Reintentar
                    </Button>
                  </>
                ) : !excursions ? (
                  <p className="donor-note">Cargando las excursiones…</p>
                ) : excursions.length === 0 ? (
                  <p className="donor-note">Ninguna excursión en este periodo.</p>
                ) : (
                  <>
                    <ul className="cold-excursions">
                      {excursions.map((excursion) => (
                        <li key={excursion.id}>
                          <Icon icon={STATUS_ICON.EXCURSION} size={16} /> {excursionLine(excursion, windowStart!, end.toISOString())}
                          {fridge.demo && (
                            <>
                              {' '}
                              <DemoChip />
                            </>
                          )}
                        </li>
                      ))}
                    </ul>
                    {detail.historyTruncated && <p className="donor-note">Se muestran las 50 excursiones más recientes.</p>}
                    {outCount > 0 && (
                      <Button variant="secondary" onClick={showOutOfRange}>
                        Ver en la tabla las lecturas fuera de rango
                      </Button>
                    )}
                  </>
                )}
              </section>

              {readings.points.length > 0 && (
                <section aria-labelledby="cold-detail-readings" className="cold-section">
                  <h3 id="cold-detail-readings" ref={readingsHeading} tabIndex={-1}>
                    Lecturas de {hoursText(hours)}
                  </h3>
                  <p className="donor-note">
                    {rows.length} {bucket ? 'tramos de 5 minutos' : 'lecturas'}, de {bucket ? 'el más reciente al más antiguo' : 'la más reciente a la más antigua'}. Los huecos del gráfico son periodos
                    sin datos.
                  </p>
                  <div className="choice">
                    <input
                      className="choice__input"
                      type="checkbox"
                      id="cold-only-out"
                      checked={onlyOut}
                      onChange={(event) => {
                        setOnlyOut(event.target.checked);
                        setRowsShown(ROWS_STEP);
                      }}
                    />
                    <label className="choice__label" htmlFor="cold-only-out">
                      Solo fuera de rango
                    </label>
                  </div>
                  {visible.length === 0 ? (
                    <p className="donor-note">Ninguna lectura fuera de rango en este periodo.</p>
                  ) : (
                    <Table
                      caption={`Lecturas de temperatura de ${name} en ${hoursText(hours)}${onlyOut ? ', solo fuera de rango' : ''}`}
                      captionHidden
                      className="cold-readings"
                      columns={columns}
                      rows={visible.slice(0, rowsShown)}
                      getRowKey={(row) => row.point.at}
                      rowHeaderKey="hour"
                    />
                  )}
                  {rowsShown < visible.length && (
                    <Button variant="secondary" onClick={() => setRowsShown((count) => count + ROWS_STEP)}>
                      Mostrar más lecturas
                    </Button>
                  )}
                </section>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
