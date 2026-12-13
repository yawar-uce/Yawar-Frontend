import { formatEcuadorHour, POINT_TIME_ZONE } from '@yawar/shared';
import type { SeriesPoint } from '@yawar/shared/coldChain';
import { formatDegrees, formatTemperature, isOutOfRange } from '@yawar/shared/coldChainView';

/**
 * The geometry of the temperature chart, as pure functions: the series cleaned up, scales, ticks, the line split at silences, the
 * markers of the points out of range, the shaded excursions and the label of the last value. TemperatureChart.tsx only draws what
 * `buildChartModel` returns, so everything that can be wrong about the numbers is tested without a DOM.
 *
 * Nothing here decides a status or finds an excursion: the SERVER does (the excursions come in as instants). The points are the
 * ones of a raw reading (min = max = avg) or of a 5-minute bucket.
 */

/** Ecuador is UTC-5 all year (no daylight saving), so "midnight in Ecuador" is 05:00Z: used to align the time ticks. */
const ECUADOR_OFFSET_MS = 5 * 3_600_000;
const DAY_MS = 86_400_000;

export interface TemperatureRange {
  tempMin: number;
  tempMax: number;
}

export interface LinearScale {
  (value: number): number;
  invert(position: number): number;
}

/** A linear scale from `domain` to `range`; a flat domain maps everything to the middle of the range. */
export function linearScale(domain: readonly [number, number], range: readonly [number, number]): LinearScale {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  const span = d1 - d0;
  const scale = ((value: number) => (span === 0 ? (r0 + r1) / 2 : r0 + ((value - d0) / span) * (r1 - r0))) as LinearScale;
  scale.invert = (position: number) => (r1 === r0 ? d0 : d0 + ((position - r0) / (r1 - r0)) * span);
  return scale;
}

/** Rounds away the binary noise of a multiple of a step (0.1 * 3 is 0.30000000000000004). */
const clean = (value: number) => Math.round(value * 1e6) / 1e6;

/** A step of 1, 2 or 5 times a power of ten that is at least `rough`. */
function niceStep(rough: number): number {
  const power = 10 ** Math.floor(Math.log10(rough));
  const fraction = rough / power;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
  return nice * power;
}

/** Round ticks inside [min, max]: about `target` of them, at multiples of 1, 2 or 5 times a power of ten. */
export function niceTicks(min: number, max: number, target = 5): number[] {
  if (!(max > min) || target < 1) return [clean(min)];
  const step = niceStep((max - min) / target);
  const ticks: number[] = [];
  for (let value = Math.ceil(min / step) * step; value <= max + step * 1e-9; value += step) ticks.push(clean(value));
  return ticks;
}

/** The step candidates of the time axis, in minutes, from fine to coarse. */
const TIME_STEPS_MINUTES = [15, 30, 60, 120, 180, 240, 360, 720, 1440];

/**
 * Instants at round Ecuador clock times inside [from, to): the finest step of 15 minutes to 24 hours that leaves room for
 * `maxTicks` labels. Steps of 3 hours and more start at Ecuador midnight, so 24 hours read 00:00, 04:00 and so on.
 */
export function timeTicks(from: number, to: number, maxTicks: number): number[] {
  const budget = Math.max(2, maxTicks);
  const stepMinutes = TIME_STEPS_MINUTES.find((candidate) => (to - from) / (candidate * 60_000) <= budget - 1) ?? TIME_STEPS_MINUTES[TIME_STEPS_MINUTES.length - 1];
  const step = stepMinutes * 60_000;
  const ticks: number[] = [];
  for (let t = Math.ceil((from - ECUADOR_OFFSET_MS) / step) * step + ECUADOR_OFFSET_MS; t < to; t += step) ticks.push(t);
  return ticks;
}

const dayTickFormat = new Intl.DateTimeFormat('es-EC', { timeZone: POINT_TIME_ZONE, day: 'numeric', month: 'short' });

/** True when the instant is midnight in Ecuador. */
export const isEcuadorMidnight = (t: number) => (((t - ECUADOR_OFFSET_MS) % DAY_MS) + DAY_MS) % DAY_MS === 0;

/** The label of a time tick: the hour, or the date ("14 dic") at midnight, so a 24-hour chart says where the day changes. */
export function timeTickLabel(t: number): string {
  return isEcuadorMidnight(t) ? dayTickFormat.format(new Date(t)).replace('.', '') : formatEcuadorHour(new Date(t));
}

/** A point of the series with its instant parsed once. */
export interface TimedPoint extends SeriesPoint {
  t: number;
}

/**
 * The points the chart may draw: an instant that is not one, or a value that is not a finite number, is dropped; only
 * `from <= t < to` stays (the same interval the API uses); sorted by time; and an instant that appears twice keeps its last
 * point. Never mutates its argument.
 */
export function prepareSeries(points: readonly SeriesPoint[], from: number, to: number): TimedPoint[] {
  const byInstant = new Map<number, TimedPoint>();
  for (const point of points) {
    const t = Date.parse(point.at);
    if (Number.isNaN(t) || t < from || t >= to) continue;
    if (![point.min, point.max, point.avg].every(Number.isFinite)) continue;
    byInstant.set(t, { ...point, t });
  }
  return [...byInstant.values()].sort((a, b) => a.t - b.t);
}

/** The typical distance in ms between two consecutive points (the median); 0 with fewer than two points. */
export function typicalStep(points: ReadonlyArray<Pick<TimedPoint, 't'>>): number {
  if (points.length < 2) return 0;
  const steps = points.slice(1).map((point, index) => point.t - points[index].t).sort((a, b) => a - b);
  return steps[Math.floor(steps.length / 2)];
}

/** A silence is a distance of more than this many typical steps between two points: the line breaks there, never interpolated. */
export const GAP_STEPS = 3;

export interface ChartPoint {
  /** Position of the average in the SVG, in px. */
  x: number;
  y: number;
  /** Position of the mark of a point out of range: its extreme, kept inside the plot. */
  markerY: number;
  point: TimedPoint;
  /** Which limit the point reaches beyond; null when it is in range. A bucket is out when its minimum or maximum is. */
  out: 'above' | 'below' | null;
  /** The point is beyond the drawn scale (a huge spike): it is drawn at the edge with its own marker. */
  offscale: 'above' | 'below' | null;
  /** Index in the series, for the keyboard. */
  index: number;
}

/** An excursion of the server, as the chart needs it. `endedAt` is absent while it is open (it then lasts to the server's now). */
export interface ChartExcursion {
  startedAt: string;
  endedAt?: string | null;
  open: boolean;
}

export interface Shade {
  key: string;
  x: number;
  width: number;
  open: boolean;
  /** It began before the window: it is cut at the left edge and the screen says «desde antes de …». */
  startsBefore: boolean;
  endsAfter: boolean;
}

export interface LastLabel {
  text: string;
  x: number;
  y: number;
  anchor: 'start' | 'end';
  /** The estimated box of the text in px, to prove it stays inside the figure. */
  box: { left: number; right: number };
}

export interface ChartModel {
  width: number;
  height: number;
  plot: { left: number; top: number; right: number; bottom: number };
  points: ChartPoint[];
  /** The SVG path of each run of points (a silence starts a new one). Runs of one point are in `lone`. */
  paths: string[];
  /** The min-max spread of each run of 5-minute buckets; empty for raw readings. */
  spreads: string[];
  lone: ChartPoint[];
  /** Where the allowed range is, in px. */
  band: { top: number; height: number };
  yTicks: Array<{ value: number; y: number; label: string; limit: boolean }>;
  xTicks: Array<{ t: number; x: number; label: string; midnight: boolean }>;
  shades: Shade[];
  /** The points out of range that get a marker: spaced out, always with the extreme of each excursion. */
  markers: ChartPoint[];
  /** Points beyond the scale, drawn at its edge with an arrow. */
  offscale: ChartPoint[];
  /** Silences between two points, as the instants they span. */
  gaps: Array<{ from: string; to: string }>;
  lastLabel?: LastLabel;
  yScale: LinearScale;
  xScale: LinearScale;
}

export interface ChartInput {
  points: readonly SeriesPoint[];
  range: TemperatureRange;
  /** The window, as instants (ms): [from, to). */
  from: number;
  to: number;
  /** The excursions of the server. */
  excursions: readonly ChartExcursion[];
  /** The SERVER's now (ms): an open excursion lasts to it. */
  now: number;
  width: number;
  height: number;
}

/** Room for the y labels on the left, the direct label of the last value on the right, and the x labels at the bottom. */
export const MARGIN = { left: 44, right: 80, top: 12, bottom: 28 } as const;
/** Least distance in px between two markers; below it they would overlap into a blob. */
const MARKER_SPACING = 12;
/** An x label is about this wide in px, with room around it. */
const X_LABEL_PX = 60;
/** The radius of a marker, its ring of the surface colour, and the air between the marker and the label of the last value. */
export const MARKER_RADIUS = 5.5;
export const MARKER_STROKE = 2;
export const LABEL_OFFSET = MARKER_RADIUS + MARKER_STROKE + 4;
/** The label of the last value: font size, an estimate of the width of a character (bold, tabular) and its air at the edge. */
export const LABEL_FONT_PX = 13;
const LABEL_CHAR_EM = 0.6;
export const LABEL_EDGE_PAD = 4;
/** A value farther than this many spans of the allowed range beyond a limit is clamped: one spike must not flatten the rest. */
export const CLAMP_SPANS = 3;

/** The width in px the text of `text` takes at `fontPx` (an estimate: a DOM measure is not available where the maths run). */
export function estimateTextWidth(text: string, fontPx = LABEL_FONT_PX): number {
  return Math.ceil(text.length * fontPx * LABEL_CHAR_EM);
}

/**
 * Where the label of the last value goes: to the right of the marker (its radius, its ring and a gap away) when the text fits
 * before the edge of the figure, else to the LEFT of it, anchored at its end. `y` stays inside the plot, so the text is never
 * cut at the top or the bottom.
 */
export function placeLastLabel(point: Pick<ChartPoint, 'x' | 'y'>, text: string, width: number, plot: ChartModel['plot']): LastLabel {
  const textWidth = estimateTextWidth(text);
  const fitsRight = point.x + LABEL_OFFSET + textWidth <= width - LABEL_EDGE_PAD;
  const half = LABEL_FONT_PX / 2 + 1;
  const y = Math.min(Math.max(point.y, plot.top + half), plot.bottom - half);
  if (fitsRight) {
    const x = point.x + LABEL_OFFSET;
    return { text, x, y, anchor: 'start', box: { left: x, right: x + textWidth } };
  }
  // Anchored at the end, but never past the left edge of the figure (a very narrow one): the text is read before it is pretty.
  const x = Math.max(point.x - LABEL_OFFSET, textWidth + LABEL_EDGE_PAD);
  return { text, x, y, anchor: 'end', box: { left: x - textWidth, right: x } };
}

/** The markers to draw: the extreme of every excursion first, then every other out-of-range point that keeps its distance. */
export function pickMarkers(points: readonly ChartPoint[], windows: ReadonlyArray<{ start: number; end: number }>, range: TemperatureRange): ChartPoint[] {
  const outside = points.filter((point) => point.out !== null);
  const distance = (point: ChartPoint) => (point.out === 'above' ? point.point.max - range.tempMax : range.tempMin - point.point.min);
  const chosen = new Set<ChartPoint>();
  for (const { start, end } of windows) {
    const extreme = outside
      .filter((point) => point.point.t >= start && point.point.t <= end)
      .reduce<ChartPoint | undefined>((best, point) => (best === undefined || distance(point) > distance(best) ? point : best), undefined);
    if (extreme) chosen.add(extreme);
  }
  for (const point of outside) {
    if ([...chosen].every((other) => Math.abs(other.x - point.x) >= MARKER_SPACING)) chosen.add(point);
  }
  return [...chosen].sort((a, b) => a.x - b.x);
}

/** Everything the chart draws, for a size and a window. */
export function buildChartModel({ points: series, range, from, to, excursions, now, width, height }: ChartInput): ChartModel {
  const plot = { left: MARGIN.left, top: MARGIN.top, right: Math.max(MARGIN.left + 40, width - MARGIN.right), bottom: Math.max(MARGIN.top + 40, height - MARGIN.bottom) };
  const timed = prepareSeries(series, from, to);

  // The vertical domain always holds the whole allowed range, so the band is never cut, and the data up to CLAMP_SPANS spans
  // beyond a limit; what is farther is drawn at the edge, as «fuera de escala».
  const span = Math.max(range.tempMax - range.tempMin, 1);
  const lowestAllowed = range.tempMin - CLAMP_SPANS * span;
  const highestAllowed = range.tempMax + CLAMP_SPANS * span;
  const low = Math.max(lowestAllowed, Math.min(range.tempMin, ...timed.map((point) => point.min)));
  const high = Math.min(highestAllowed, Math.max(range.tempMax, ...timed.map((point) => point.max)));
  const air = (high - low) * 0.1 || 1;
  const yScale = linearScale([low - air, high + air], [plot.bottom, plot.top]);
  const xScale = linearScale([from, to], [plot.left, plot.right]);
  const yClamped = (value: number) => yScale(Math.min(high + air, Math.max(low - air, value)));

  const points: ChartPoint[] = timed.map((point, index) => {
    const out = point.max > range.tempMax ? 'above' : point.min < range.tempMin ? 'below' : null;
    const extreme = out === 'above' ? point.max : out === 'below' ? point.min : point.avg;
    return {
      x: xScale(point.t),
      y: yClamped(point.avg),
      markerY: yClamped(extreme),
      point,
      out: out !== null && isOutOfRange(extreme, range) ? out : null,
      offscale: point.max > highestAllowed ? 'above' : point.min < lowestAllowed ? 'below' : null,
      index,
    };
  });

  const paths: string[] = [];
  const spreads: string[] = [];
  const lone: ChartPoint[] = [];
  const gaps: ChartModel['gaps'] = [];
  const gapMs = typicalStep(timed) * GAP_STEPS;
  const hasSpread = timed.some((point) => point.min !== point.max);
  const runs: ChartPoint[][] = [];
  for (const point of points) {
    const run = runs[runs.length - 1];
    if (run && (gapMs === 0 || point.point.t - run[run.length - 1].point.t <= gapMs)) run.push(point);
    else {
      if (run) gaps.push({ from: run[run.length - 1].point.at, to: point.point.at });
      runs.push([point]);
    }
  }
  for (const run of runs) {
    if (run.length === 1) {
      lone.push(run[0]);
      continue;
    }
    paths.push(run.map((point, i) => `${i === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' '));
    if (hasSpread) {
      const upper = run.map((point, i) => `${i === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${yClamped(point.point.max).toFixed(1)}`);
      const lower = [...run].reverse().map((point) => `L${point.x.toFixed(1)} ${yClamped(point.point.min).toFixed(1)}`);
      spreads.push(`${upper.join(' ')} ${lower.join(' ')} Z`);
    }
  }

  const nice = niceTicks(yScale.invert(plot.bottom), yScale.invert(plot.top), 5);
  const limits = [range.tempMax, range.tempMin];
  // A nice tick that sits on top of a limit label is dropped: the limits are always labelled.
  const yTicks = [
    ...nice.filter((value) => limits.every((limit) => Math.abs(yScale(limit) - yScale(value)) >= 14)).map((value) => ({ value, limit: false })),
    ...limits.map((value) => ({ value, limit: true })),
  ]
    .sort((a, b) => b.value - a.value)
    .map(({ value, limit }) => ({ value, limit, y: yScale(value), label: formatDegrees(value) }));

  const xTicks = timeTicks(from, to, Math.floor((plot.right - plot.left) / X_LABEL_PX)).map((t) => ({
    t,
    x: xScale(t),
    label: timeTickLabel(t),
    midnight: isEcuadorMidnight(t),
  }));

  const windows: Array<{ start: number; end: number }> = [];
  const shades: Shade[] = [];
  excursions.forEach((excursion, index) => {
    const start = Date.parse(excursion.startedAt);
    const end = excursion.endedAt ? Date.parse(excursion.endedAt) : now;
    if (Number.isNaN(start) || Number.isNaN(end)) return;
    windows.push({ start, end });
    if (end <= from || start >= to) return;
    const x0 = xScale(Math.max(from, start));
    const x1 = xScale(Math.min(to, end));
    shades.push({ key: `${index}-${excursion.startedAt}`, x: x0, width: Math.max(2, x1 - x0), open: excursion.open, startsBefore: start < from, endsAfter: end > to });
  });

  const last = points[points.length - 1];
  return {
    width,
    height,
    plot,
    points,
    paths,
    spreads,
    lone,
    band: { top: yScale(range.tempMax), height: Math.max(0, yScale(range.tempMin) - yScale(range.tempMax)) },
    yTicks,
    xTicks,
    shades,
    markers: pickMarkers(points, windows, range),
    offscale: points.filter((point) => point.offscale !== null),
    gaps,
    lastLabel: last ? placeLastLabel(last, formatTemperature(last.point.avg), width, plot) : undefined,
    yScale,
    xScale,
  };
}

/** The index of the point whose x is closest to `x` (binary search); -1 without points. */
export function nearestIndex(points: ReadonlyArray<Pick<ChartPoint, 'x'>>, x: number): number {
  if (points.length === 0) return -1;
  let low = 0;
  let high = points.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (points[middle].x < x) low = middle + 1;
    else high = middle;
  }
  return low > 0 && Math.abs(points[low - 1].x - x) <= Math.abs(points[low].x - x) ? low - 1 : low;
}

/** The index of the point whose instant is closest to `t` (binary search); -1 without points. */
export function nearestIndexByTime(points: ReadonlyArray<{ point: { t: number } }>, t: number): number {
  if (points.length === 0) return -1;
  let low = 0;
  let high = points.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (points[middle].point.t < t) low = middle + 1;
    else high = middle;
  }
  return low > 0 && Math.abs(points[low - 1].point.t - t) <= Math.abs(points[low].point.t - t) ? low - 1 : low;
}

/** One hour later (+1) or earlier (-1) than the point at `index`, clamped to the ends of the series. */
export function hourIndex(points: ReadonlyArray<{ point: { t: number } }>, index: number, direction: 1 | -1): number {
  if (points.length === 0) return -1;
  const from = points[Math.min(Math.max(index, 0), points.length - 1)];
  const target = nearestIndexByTime(points, from.point.t + direction * 3_600_000);
  // At least one step, so the key always moves unless the end has been reached.
  return direction === 1 ? Math.max(target, Math.min(index + 1, points.length - 1)) : Math.min(target, Math.max(index - 1, 0));
}

/** The next (+1) or previous (-1) point out of range after `index`; -1 when there is none in that direction. */
export function outOfRangeIndex(points: ReadonlyArray<Pick<ChartPoint, 'out'>>, index: number, direction: 1 | -1): number {
  for (let i = index + direction; i >= 0 && i < points.length; i += direction) {
    if (points[i].out !== null) return i;
  }
  return -1;
}
