import { formatEcuadorHour } from '@yawar/shared';
import type { ReadingResolution, SeriesPoint } from '@yawar/shared/coldChain';
import { formatDuration, formatSince, formatTemperature, rangeText } from '@yawar/shared/coldChainView';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import {
  buildChartModel,
  hourIndex,
  MARKER_RADIUS,
  nearestIndex,
  outOfRangeIndex,
  type ChartExcursion,
  type ChartPoint,
  type TemperatureRange,
} from './chartMath';
import './temperatureChart.css';

export interface TemperatureChartProps {
  /** What the chart shows, e.g. «Temperatura de Plasma 2, banco de sangre, últimas 6 horas». Names the figure and the keyboard group. */
  title: string;
  points: readonly SeriesPoint[];
  /** `raw`: one point per reading. `5min`: one point per 5-minute bucket (the average, with its minimum and maximum). */
  resolution: ReadingResolution;
  /** The allowed range of the fridge, from the API: never hard-coded here. */
  range: TemperatureRange;
  /** The window, as instants: [from, to). The time axis is in Ecuador time whatever the device says. */
  from: Date;
  to: Date;
  /** The SERVER's now: an open excursion lasts to it, and "hoy" and "ayer" are counted from it. */
  now: Date;
  /** The excursions of the server. */
  excursions: readonly ChartExcursion[];
  /** Height in px; the width is the one of the container. */
  height?: number;
  /**
   * Called with the point the keyboard is on, as a sentence to announce, once the person stops for `ANNOUNCE_DELAY_MS`. The page
   * owns the live regions of the view, so the chart has none of its own.
   */
  onAnnounce?: (text: string) => void;
}

/** Width used until the container is measured (and where there is no ResizeObserver): a phone-sized chart. */
const FALLBACK_WIDTH = 320;
/** A key held down walks many points: only the one the person stops on is announced. */
export const ANNOUNCE_DELAY_MS = 250;

const outText = (point: ChartPoint) => (point.out === 'above' ? 'por encima del rango' : point.out === 'below' ? 'por debajo del rango' : 'en rango');

/** "08:15, 4,5 °C, en rango": one point in words, for the tooltip and the announcement. A bucket also says its minimum and maximum. */
export function readingText(point: ChartPoint, resolution: ReadingResolution = 'raw'): string {
  const { t, avg, min, max } = point.point;
  const hour = formatEcuadorHour(new Date(t));
  const scale = point.offscale ? ', fuera de escala' : '';
  if (resolution === '5min') {
    return `${hour}, promedio ${formatTemperature(avg)}, mínimo ${formatTemperature(min)}, máximo ${formatTemperature(max)}, ${outText(point)}${scale}`;
  }
  return `${hour}, ${formatTemperature(avg)}, ${outText(point)}${scale}`;
}

/** What the keys do, said once in the summary the screen reader reads when the chart gets the focus. */
export const CHART_KEYS_HELP =
  'Flechas: una lectura. Re Pág y Av Pág: una hora. Inicio y Fin: primera y última. N y Mayús+N: siguiente y anterior lectura fuera de rango. Escape: salir.';

/**
 * The temperature of one refrigerator over a window, as a line on one axis in °C with the allowed range behind it
 * (hand-written SVG, no chart library). Points out of range carry a triangle (up above the range, down below it) as well as
 * the status colour; an excursion of the server is shaded and bracketed; a silence is a gap in the line; a value far beyond the
 * scale is clamped and marked «fuera de escala». The figure is one tab stop: with the keyboard the keys of CHART_KEYS_HELP walk
 * the points and each stop is announced (debounced); with a pointer, a crosshair and a tooltip follow it. The table next to it
 * (the caller's) holds every value, so nothing depends on the tooltip.
 */
export function TemperatureChart({ title, points: series, resolution, range, from, to, now, excursions, height = 260, onAnnounce }: TemperatureChartProps) {
  const titleId = useId();
  const frame = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [width, setWidth] = useState(FALLBACK_WIDTH);
  const [selected, setSelected] = useState<number | null>(null);

  // The width of the container drives the drawing; ResizeObserver is missing in jsdom, where the fallback stays.
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const measure = () => {
      if (element.clientWidth > 0) setWidth(Math.round(element.clientWidth));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // A pending announcement dies with the chart: nothing is said after the person has left.
  useEffect(() => () => clearTimeout(timer.current), []);

  const fromMs = from.getTime();
  const toMs = to.getTime();
  const nowMs = now.getTime();
  const model = useMemo(
    () => buildChartModel({ points: series, range, from: fromMs, to: toMs, excursions, now: nowMs, width, height }),
    [series, range, fromMs, toMs, excursions, nowMs, width, height],
  );
  const { plot, points } = model;
  const last = points[points.length - 1];
  const current = selected !== null && selected < points.length ? points[selected] : undefined;

  const summary = useMemo(() => {
    if (points.length === 0) return `${title}. Sin lecturas en este periodo. ${CHART_KEYS_HELP}`;
    const lows = points.map((point) => point.point.min);
    const highs = points.map((point) => point.point.max);
    const open = excursions.find((excursion) => excursion.open);
    const silences = model.gaps.length;
    const offscale = model.offscale.length;
    return [
      `${title}.`,
      resolution === '5min'
        ? `${points.length} intervalos de 5 minutos, de ${formatTemperature(Math.min(...lows))} a ${formatTemperature(Math.max(...highs))}.`
        : `${points.length} lecturas, de ${formatTemperature(Math.min(...lows))} a ${formatTemperature(Math.max(...highs))}.`,
      // A bucket is an average that arrives late: it is not «the last value» of the unit, which the screen takes from the server.
      resolution === '5min'
        ? `Último tramo: promedio ${formatTemperature(last.point.avg)} desde las ${formatEcuadorHour(new Date(last.point.t))}, hora de Ecuador.`
        : `Último valor ${formatTemperature(last.point.avg)} a las ${formatEcuadorHour(new Date(last.point.t))}, hora de Ecuador.`,
      open ? `En excursión: abierta desde ${formatSince(open.startedAt, now)}, ${formatDuration((nowMs - Date.parse(open.startedAt)) / 1000)}.` : '',
      excursions.length > 0 ? `${excursions.length} ${excursions.length === 1 ? 'excursión' : 'excursiones'} en el periodo.` : 'Ninguna excursión en el periodo.',
      silences > 0 ? `${silences} ${silences === 1 ? 'interrupción' : 'interrupciones'} sin datos.` : '',
      offscale > 0 ? `${offscale} ${offscale === 1 ? 'valor fuera de escala' : 'valores fuera de escala'}: la tabla tiene el valor real.` : '',
      `${CHART_KEYS_HELP} La tabla tiene todos los valores.`,
    ]
      .filter(Boolean)
      .join(' ');
  }, [points, last, model.gaps.length, model.offscale.length, excursions, title, resolution, now, nowMs]);

  /** Moves the selection now and announces it after the person stops (a held key does not queue a sentence per point). */
  const select = (index: number | null, announce?: string) => {
    setSelected(index);
    clearTimeout(timer.current);
    const text = announce ?? (index === null || !points[index] ? undefined : readingText(points[index], resolution));
    if (text && onAnnounce) timer.current = setTimeout(() => onAnnounce(text), ANNOUNCE_DELAY_MS);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (points.length === 0 || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      select(null);
      return;
    }
    const at = selected ?? -1;
    const key = event.key;
    if (key.toLowerCase() === 'n') {
      event.preventDefault();
      const direction = event.shiftKey ? -1 : 1;
      const found = outOfRangeIndex(points, selected ?? (direction === 1 ? -1 : points.length), direction);
      if (found >= 0) select(found);
      else select(selected, direction === 1 ? 'No hay otra lectura fuera de rango después de esta.' : 'No hay otra lectura fuera de rango antes de esta.');
      return;
    }
    const jumps: Record<string, number> = {
      ArrowRight: at < 0 ? 0 : at + 1,
      ArrowLeft: at < 0 ? points.length - 1 : at - 1,
      PageUp: hourIndex(points, at < 0 ? 0 : at, 1),
      PageDown: hourIndex(points, at < 0 ? points.length - 1 : at, -1),
      Home: 0,
      End: points.length - 1,
    };
    if (!(key in jumps)) return;
    event.preventDefault();
    select(Math.min(points.length - 1, Math.max(0, jumps[key])));
  };

  const onPointer = (event: PointerEvent<SVGRectElement>) => {
    const box = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
    if (!box || points.length === 0) return;
    const scale = box.width === 0 ? 1 : width / box.width;
    setSelected(nearestIndex(points, (event.clientX - box.left) * scale));
  };

  const tipLeft = current ? Math.min(Math.max(current.x, 80), model.width - 80) : 0;
  // Near the top of the plot the tooltip goes below the point, so it never covers the title and the key above the chart.
  const tipBelow = current !== undefined && current.y < 110;

  return (
    <figure className="chart" aria-labelledby={titleId}>
      <figcaption className="chart__title" id={titleId}>
        {title}
      </figcaption>
      <p className="chart__key">
        <span className="chart__key-band" aria-hidden="true" />
        Rango permitido {rangeText(range).replace(' a ', '–')}
        {resolution === '5min' && <span className="chart__key-note">Promedio cada 5 minutos</span>}
        <span className="chart__key-note">Hora de Ecuador</span>
      </p>
      <div
        ref={frame}
        className="chart__frame"
        role="group"
        aria-label={summary}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onBlur={() => select(null)}
      >
        <svg className="chart__svg" width={model.width} height={model.height} viewBox={`0 0 ${model.width} ${model.height}`} aria-hidden="true" focusable="false">
          <rect className="chart__band" x={plot.left} y={model.band.top} width={plot.right - plot.left} height={model.band.height} />
          {model.shades.map((shade) => (
            <g key={shade.key}>
              <rect className="chart__shade" x={shade.x} y={plot.top} width={shade.width} height={plot.bottom - plot.top} />
              <path className="chart__bracket" d={bracket(shade, plot.top)} />
            </g>
          ))}
          {model.yTicks.map((tick) => (
            <g key={`y${tick.value}`}>
              <line className={tick.limit ? 'chart__grid chart__grid--limit' : 'chart__grid'} x1={plot.left} x2={plot.right} y1={tick.y} y2={tick.y} />
              <text className={tick.limit ? 'chart__tick chart__tick--limit' : 'chart__tick'} x={plot.left - 8} y={tick.y} textAnchor="end" dominantBaseline="middle">
                {tick.label}
              </text>
            </g>
          ))}
          <line className="chart__axis" x1={plot.left} x2={plot.right} y1={plot.bottom} y2={plot.bottom} />
          {model.xTicks.map((tick) => (
            <text key={`x${tick.t}`} className={tick.midnight ? 'chart__tick chart__tick--day' : 'chart__tick'} x={tick.x} y={plot.bottom + 18} textAnchor="middle">
              {tick.label}
            </text>
          ))}
          <text className="chart__unit" x={plot.left - 8} y={plot.top - 2} textAnchor="end">
            °C
          </text>
          {model.spreads.map((spread, index) => (
            <path key={`s${index}`} className="chart__spread" d={spread} />
          ))}
          {model.paths.map((path, index) => (
            <path key={`p${index}`} className="chart__line" d={path} />
          ))}
          {model.lone.map((point) => (
            <circle key={`l${point.index}`} className="chart__lone" cx={point.x} cy={point.y} r={2.5} />
          ))}
          {model.markers.map((point) => (
            <path key={`m${point.index}`} className="chart__marker" d={triangle(point)} />
          ))}
          {model.offscale.map((point) => (
            <path key={`o${point.index}`} className="chart__offscale" d={chevron(point, plot)} />
          ))}
          {/* While a point is selected the tooltip says its value, and the label of the last one would sit under it. */}
          {model.lastLabel && !current && (
            <text className="chart__last" x={model.lastLabel.x} y={model.lastLabel.y} textAnchor={model.lastLabel.anchor} dominantBaseline="middle">
              {model.lastLabel.text}
            </text>
          )}
          {current && (
            <g>
              <line className="chart__crosshair" x1={current.x} x2={current.x} y1={plot.top} y2={plot.bottom} />
              {current.out ? <path className="chart__marker chart__marker--active" d={triangle(current, 7)} /> : <circle className="chart__dot" cx={current.x} cy={current.y} r={5} />}
            </g>
          )}
          <rect
            className="chart__hit"
            x={plot.left}
            y={plot.top}
            width={plot.right - plot.left}
            height={plot.bottom - plot.top}
            onPointerMove={onPointer}
            onPointerDown={onPointer}
            // A finger leaves as soon as it is lifted: what it tapped stays until the focus goes.
            onPointerLeave={(event) => event.pointerType !== 'touch' && setSelected(null)}
          />
        </svg>
        {current && (
          <div className={tipBelow ? 'chart__tip chart__tip--below' : 'chart__tip'} style={{ left: tipLeft, top: tipBelow ? current.y + 16 : Math.max(current.y - 12, 4) }} aria-hidden="true">
            <strong>{formatTemperature(current.point.avg)}</strong>
            <span>{formatEcuadorHour(new Date(current.point.t))}</span>
            {resolution === '5min' && (
              <span>
                mín {formatTemperature(current.point.min)} · máx {formatTemperature(current.point.max)}
              </span>
            )}
            <span>{outText(current)}</span>
            {current.offscale && <span>fuera de escala</span>}
          </div>
        )}
      </div>
    </figure>
  );
}

/** A triangle of `radius` px around the mark of the point: up when above the range, down when below. A shape, not only a colour. */
function triangle(point: ChartPoint, radius = MARKER_RADIUS): string {
  const dy = point.out === 'below' ? -1 : 1;
  const { x, markerY: y } = point;
  return `M${x} ${y - dy * radius} L${x + radius} ${y + dy * radius * 0.8} L${x - radius} ${y + dy * radius * 0.8} Z`;
}

/** The bracket above an excursion; a side that is cut by the window, and the end of one that is still open, have no cap: «desde antes» and «sigue». */
function bracket(shade: { x: number; width: number; open: boolean; startsBefore: boolean; endsAfter: boolean }, top: number): string {
  const right = shade.x + shade.width;
  const left = shade.startsBefore ? `M${shade.x} ${top}` : `M${shade.x} ${top + 5} V${top}`;
  return `${left} H${right}${shade.endsAfter || shade.open ? '' : ` V${top + 5}`}`;
}

/** The arrow of a point beyond the scale: a chevron at the edge it was clamped to. */
function chevron(point: ChartPoint, plot: { top: number; bottom: number }): string {
  const above = point.offscale === 'above';
  const edge = above ? plot.top : plot.bottom;
  const tip = above ? edge - 4 : edge + 4;
  const base = above ? edge + 3 : edge - 3;
  return `M${point.x - 5} ${base} L${point.x} ${tip} L${point.x + 5} ${base}`;
}
