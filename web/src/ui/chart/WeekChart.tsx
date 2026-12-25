import { NO_DATA, unitsNumberText, weekText } from '@yawar/shared/analyticsView';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Table, type TableColumn } from '../Table';
import { buildWeekChart, nearestWeek, type WeekChartPoint } from './weekChartMath';
import './temperatureChart.css';
import './weekChart.css';

export interface WeekChartProps {
  /** What the chart shows: names the figure, the keyboard group and the table. */
  title: string;
  /** The series in words: shown under the title and read when the chart gets the focus. */
  summary: string;
  points: readonly WeekChartPoint[];
  /** What a value counts: «donación», «donaciones». */
  noun: { one: string; many: string };
  /** Height in px; the width is the one of the container. */
  height?: number;
}

/** Width used until the container is measured (and where there is no ResizeObserver): a phone-sized chart. */
const FALLBACK_WIDTH = 320;

/** What the keys do, said once when the chart gets the focus. */
export const WEEK_KEYS_HELP = 'Flechas: una semana. Inicio y Fin: primera y última. Escape: salir. La tabla tiene todos los valores.';

const intervalText = ({ low, high }: WeekChartPoint) => (low === undefined || high === undefined ? '' : `entre ${unitsNumberText(low)} y ${unitsNumberText(high)}`);
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** «Semana del 4 de enero de 2027: 9 donaciones»: one week in words. A week without data says so. */
export function weekPointText(point: WeekChartPoint, noun: { one: string; many: string }): string {
  const { weekStart, value, forecast } = point;
  if (value === null) return `${weekText(weekStart)}: sin datos`;
  const counted = `${unitsNumberText(value)} ${value === 1 ? noun.one : noun.many}`;
  const interval = intervalText(point);
  return `${weekText(weekStart)}: ${forecast ? `pronóstico de ${counted}${interval && `, ${interval}`}` : counted}`;
}

/**
 * A number per week as a line from zero (hand-written SVG, no chart library): donations, demand, or a history followed by its
 * forecast. A week without data is a gap in the line, never a zero. The weeks of a forecast are a line of dashes with their
 * interval as a band, so they are told apart without colour, and a key names each stroke. The figure is one tab stop: the arrows
 * walk the weeks and the line under the drawing says the one the keyboard or the pointer is on. The summary and the table hold
 * everything the drawing shows.
 */
export function WeekChart({ title, summary, points, noun, height = 220 }: WeekChartProps) {
  const titleId = useId();
  const frame = useRef<HTMLDivElement>(null);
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

  const model = useMemo(() => buildWeekChart({ points, width, height }), [points, width, height]);
  const { plot, marks } = model;
  const current = selected !== null && selected < marks.length ? marks[selected] : undefined;
  const hasForecast = points.some(({ forecast }) => forecast);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (marks.length === 0 || event.ctrlKey || event.metaKey || event.altKey) return;
    const last = marks.length - 1;
    const jumps: Record<string, number | null> = {
      ArrowRight: selected === null ? 0 : Math.min(last, selected + 1),
      ArrowLeft: selected === null ? last : Math.max(0, selected - 1),
      Home: 0,
      End: last,
      Escape: null,
    };
    if (!(event.key in jumps)) return;
    event.preventDefault();
    setSelected(jumps[event.key]);
  };

  const onPointer = (event: PointerEvent<SVGRectElement>) => {
    const box = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
    if (!box || marks.length === 0) return;
    setSelected(nearestWeek(marks, (event.clientX - box.left) * (box.width === 0 ? 1 : width / box.width)));
  };

  const columns: Array<TableColumn<WeekChartPoint>> = [
    { key: 'weekStart', header: 'Semana', render: ({ weekStart }) => weekText(weekStart) },
    { key: 'value', header: capital(noun.many), numeric: true, render: ({ value }) => (value === null ? NO_DATA : unitsNumberText(value)) },
    ...(hasForecast
      ? ([
          { key: 'kind', header: 'Dato', render: ({ forecast }) => (forecast ? 'Pronóstico' : 'Real') },
          { key: 'interval', header: 'Intervalo', render: (point) => capital(intervalText(point)) },
        ] satisfies Array<TableColumn<WeekChartPoint>>)
      : []),
  ];

  return (
    <figure className="chart" aria-labelledby={titleId}>
      <figcaption className="chart__title" id={titleId}>
        {title}
      </figcaption>
      <p className="chart__summary">{summary}</p>
      {hasForecast && (
        <ul className="chart__strokes">
          <li>
            <span className="chart__stroke" aria-hidden="true" />
            Línea continua: datos reales
          </li>
          <li>
            <span className="chart__stroke chart__stroke--forecast" aria-hidden="true" />
            Línea de trazos: pronóstico
          </li>
          <li>
            <span className="chart__stroke chart__stroke--interval" aria-hidden="true" />
            Franja: intervalo del pronóstico
          </li>
        </ul>
      )}
      <div ref={frame} className="chart__frame" role="group" aria-label={`${title}. ${summary} ${WEEK_KEYS_HELP}`} tabIndex={0} onKeyDown={onKeyDown} onBlur={() => setSelected(null)}>
        <svg className="chart__svg" width={model.width} height={model.height} viewBox={`0 0 ${model.width} ${model.height}`} aria-hidden="true" focusable="false">
          {model.yTicks.map((tick) => (
            <g key={tick.value}>
              <line className={tick.value === 0 ? 'chart__axis' : 'chart__grid'} x1={plot.left} x2={plot.right} y1={tick.y} y2={tick.y} />
              <text className="chart__tick" x={plot.left - 8} y={tick.y} textAnchor="end" dominantBaseline="middle">
                {tick.label}
              </text>
            </g>
          ))}
          {model.xTicks.map((tick) => (
            <text key={tick.index} className="chart__tick" x={tick.x} y={plot.bottom + 18} textAnchor="middle">
              {tick.label}
            </text>
          ))}
          {model.band && <path className="chart__interval" d={model.band} />}
          {model.solid.map((path) => (
            <path key={path} className="chart__line" d={path} />
          ))}
          {model.dashed.map((path) => (
            <path key={path} className="chart__line chart__line--forecast" d={path} />
          ))}
          {model.lone.map((mark) => (
            <circle key={mark.index} className={mark.forecast ? 'chart__lone chart__lone--forecast' : 'chart__lone'} cx={mark.x} cy={mark.y} r={3} />
          ))}
          {current && (
            <g>
              <line className="chart__crosshair" x1={current.x} x2={current.x} y1={plot.top} y2={plot.bottom} />
              {current.value !== null && <circle className="chart__dot" cx={current.x} cy={current.y} r={5} />}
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
      </div>
      <p className="chart__now" aria-live="polite" data-testid="chart-readout">
        {current ? weekPointText(points[current.index], noun) : ''}
      </p>
      <details className="chart__values">
        <summary>Ver los valores en una tabla</summary>
        <Table caption={title} captionHidden columns={columns} rows={points} getRowKey={({ weekStart }) => weekStart} rowHeaderKey="weekStart" emptyMessage="Ninguna semana que mostrar." />
      </details>
    </figure>
  );
}
