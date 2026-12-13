import type { SeriesPoint } from '@yawar/shared/coldChain';
import { bucketsOf, COLD_NOW, FRIDGE_PLASMA, FRIDGE_RED, rawReadingsOf } from '@yawar/shared/testing/coldChain';
import { describe, expect, it } from 'vitest';
import {
  buildChartModel,
  CLAMP_SPANS,
  estimateTextWidth,
  hourIndex,
  isEcuadorMidnight,
  LABEL_EDGE_PAD,
  LABEL_OFFSET,
  linearScale,
  MARKER_RADIUS,
  MARKER_STROKE,
  nearestIndex,
  nearestIndexByTime,
  niceTicks,
  outOfRangeIndex,
  placeLastLabel,
  prepareSeries,
  timeTickLabel,
  timeTicks,
  typicalStep,
  type ChartExcursion,
  type ChartInput,
} from './chartMath';

const NOW = Date.parse(COLD_NOW);
const HOUR = 3_600_000;
const SIX_HOURS = NOW - 6 * HOUR;
const at = (minutesBefore: number) => new Date(NOW - minutesBefore * 60_000).toISOString();

const raw = (id: string, hours: number): SeriesPoint[] =>
  rawReadingsOf(id, new Date(NOW - hours * HOUR), COLD_NOW).map((reading) => ({ at: reading.measuredAt, min: reading.temperature, max: reading.temperature, avg: reading.temperature }));
const point = (minutesBefore: number, temperature: number): SeriesPoint => ({ at: at(minutesBefore), min: temperature, max: temperature, avg: temperature });

const OPEN_RED: ChartExcursion = { startedAt: at(58), open: true };
const modelOf = (points: readonly SeriesPoint[], more: Partial<ChartInput> = {}) =>
  buildChartModel({ points, range: FRIDGE_RED, from: SIX_HOURS, to: NOW, excursions: [OPEN_RED], now: NOW, width: 640, height: 260, ...more });

describe('linearScale', () => {
  it('maps the domain onto the range, and back', () => {
    const scale = linearScale([0, 10], [100, 0]);

    expect(scale(0)).toBe(100);
    expect(scale(10)).toBe(0);
    expect(scale(2.5)).toBe(75);
    expect(scale.invert(75)).toBe(2.5);
  });

  it('puts everything in the middle when the domain is flat, instead of dividing by zero', () => {
    const scale = linearScale([5, 5], [0, 100]);

    expect(scale(5)).toBe(50);
    expect(scale(7)).toBe(50);
  });
});

describe('niceTicks', () => {
  it('rounds to 1, 2 or 5 times a power of ten, inside the interval', () => {
    expect(niceTicks(1.2, 9.3, 5)).toEqual([2, 4, 6, 8]);
    expect(niceTicks(-31, -15, 4)).toEqual([-30, -25, -20, -15]);
    expect(niceTicks(0, 1, 5)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
  });

  it('does not leak binary noise into a tick, and gives one tick for an empty interval', () => {
    expect(niceTicks(0, 0.6, 3)).toEqual([0, 0.2, 0.4, 0.6]);
    expect(niceTicks(4, 4)).toEqual([4]);
  });
});

describe('timeTicks (Ecuador is UTC-5)', () => {
  it('puts the ticks of six hours on round hours and keeps them inside [from, to)', () => {
    const ticks = timeTicks(SIX_HOURS, NOW, 6);

    expect(ticks.every((tick) => tick >= SIX_HOURS && tick < NOW)).toBe(true);
    expect(ticks.every((tick) => tick % (15 * 60_000) === 0)).toBe(true);
    expect(ticks.length).toBeLessThanOrEqual(6);
    expect(ticks.length).toBeGreaterThanOrEqual(3);
  });

  it('starts steps of three hours or more at Ecuador midnight, which is 05:00Z', () => {
    const ticks = timeTicks(NOW - 24 * HOUR, NOW, 4);

    expect(new Set(ticks.map((tick) => new Date(tick).getUTCHours()))).toEqual(new Set([5, 17]));
  });

  it('uses a coarser step when there is less room', () => {
    expect(timeTicks(SIX_HOURS, NOW, 3).length).toBeLessThan(timeTicks(SIX_HOURS, NOW, 12).length);
  });

  it('labels the tick of Ecuador midnight with the date and every other tick with the hour', () => {
    const midnight = Date.parse('2026-12-14T05:00:00Z');

    expect(isEcuadorMidnight(midnight)).toBe(true);
    expect(isEcuadorMidnight(midnight + HOUR)).toBe(false);
    expect(timeTickLabel(midnight)).toBe('14 dic');
    expect(timeTickLabel(midnight + 4 * HOUR)).toBe('04:00');
    // 24 hours that cross midnight have one tick that says the date.
    const labels = timeTicks(NOW - 24 * HOUR, NOW, 4).map(timeTickLabel);
    expect(labels).toContain('14 dic');
    expect(labels.filter((label) => /dic/.test(label))).toHaveLength(1);
  });
});

describe('prepareSeries', () => {
  it('keeps from <= t < to: the reading at `from` stays and the one at `to` does not', () => {
    const series = [point(360, 4), point(100, 4), point(0, 4)];

    expect(prepareSeries(series, SIX_HOURS, NOW).map((entry) => entry.at)).toEqual([at(360), at(100)]);
  });

  it('drops an instant that is not one and a value that is not a number, without throwing', () => {
    const series: SeriesPoint[] = [
      point(10, 4),
      { at: 'ayer', min: 4, max: 4, avg: 4 },
      { at: at(9), min: Number.NaN, max: 4, avg: 4 },
      { at: at(8), min: 4, max: Number.POSITIVE_INFINITY, avg: 4 },
      point(7, 5),
    ];

    expect(prepareSeries(series, SIX_HOURS, NOW).map((entry) => entry.avg)).toEqual([4, 5]);
  });

  it('keeps one point per instant (the last), sorted by time, and does not touch its argument', () => {
    const series = [point(5, 4), point(10, 3), point(5, 4.5)];
    const copy = structuredClone(series);

    const prepared = prepareSeries(series, SIX_HOURS, NOW);

    expect(prepared.map((entry) => [entry.at, entry.avg])).toEqual([[at(10), 3], [at(5), 4.5]]);
    expect(series).toEqual(copy);
  });
});

describe('typicalStep', () => {
  it('is the median distance between points, and 0 for fewer than two', () => {
    expect(typicalStep([{ t: 0 }, { t: 60_000 }, { t: 120_000 }, { t: 1_320_000 }])).toBe(60_000);
    expect(typicalStep([{ t: 0 }])).toBe(0);
    expect(typicalStep([])).toBe(0);
  });
});

describe('buildChartModel: the line', () => {
  it('draws one line for a fridge that never fell silent, and a silence splits the line in two', () => {
    const calm = modelOf(raw(FRIDGE_PLASMA.id, 1), { from: NOW - HOUR, excursions: [] });
    const withGap = modelOf(raw(FRIDGE_RED.id, 6));

    expect(calm.paths).toHaveLength(1);
    expect(calm.gaps).toEqual([]);
    // The red fridge was silent from 290 to 310 minutes ago: two runs, one silence, never joined.
    expect(withGap.paths).toHaveLength(2);
    expect(withGap.gaps).toEqual([{ from: '2026-12-14T09:50:00.000Z', to: '2026-12-14T10:11:00.000Z' }]);
  });

  it('does not interpolate: no path crosses the silence', () => {
    const model = modelOf(raw(FRIDGE_RED.id, 6));
    const xs = model.paths.map((path) => [...path.matchAll(/[ML]([\d.]+) /g)].map((match) => Number(match[1])));

    expect(Math.max(...xs[0])).toBeCloseTo(model.xScale(Date.parse('2026-12-14T09:50:00Z')), 0);
    expect(Math.min(...xs[1])).toBeCloseTo(model.xScale(Date.parse('2026-12-14T10:11:00Z')), 0);
  });

  it('draws a point alone between two silences as a dot, not as a line', () => {
    const minute = (from: number, to: number) => Array.from({ length: from - to + 1 }, (_, index) => point(from - index, 4));
    const model = modelOf([...minute(55, 45), point(30, 4), ...minute(15, 5)], { from: NOW - HOUR, excursions: [] });

    expect(model.paths).toHaveLength(2);
    expect(model.lone).toHaveLength(1);
    expect(model.lone[0].point.at).toBe(at(30));
    expect(model.gaps).toHaveLength(2);
  });

  it('puts the allowed range inside the scale whatever the data say, and its limits on the axis', () => {
    const model = modelOf([point(10, 4), point(5, 4.2)], { excursions: [] });

    expect(model.band.height).toBeGreaterThan(0);
    expect(model.band.top).toBeGreaterThan(model.plot.top);
    expect(model.band.top + model.band.height).toBeLessThan(model.plot.bottom);
    expect(model.yTicks.filter((tick) => tick.limit).map((tick) => tick.label)).toEqual(['6,0', '2,0']);
  });

  it('draws the min-max spread of 5-minute buckets and none for raw readings', () => {
    const buckets: SeriesPoint[] = bucketsOf(FRIDGE_PLASMA.id, new Date(NOW - 3 * HOUR), COLD_NOW).map((bucket) => ({ at: bucket.bucket, min: bucket.min, max: bucket.max, avg: bucket.avg }));
    const model = modelOf(buckets, { range: FRIDGE_PLASMA, from: NOW - 3 * HOUR, excursions: [] });

    expect(model.spreads).toHaveLength(model.paths.length);
    expect(model.spreads[0]).toMatch(/Z$/);
    expect(modelOf(raw(FRIDGE_PLASMA.id, 1), { range: FRIDGE_PLASMA, from: NOW - HOUR, excursions: [] }).spreads).toEqual([]);
  });

  it('is memo-safe: the same input gives the same model', () => {
    const points = raw(FRIDGE_RED.id, 6);

    expect(JSON.stringify(modelOf(points))).toBe(JSON.stringify(modelOf(points)));
  });
});

describe('buildChartModel: out of range, excursions and silence', () => {
  it('marks a point beyond a limit and none on a limit; a bucket is out when its min or max is', () => {
    const model = modelOf([point(30, 6), point(29, 6.1), point(28, 2), point(27, 1.9), { at: at(26), min: 5, max: 6.4, avg: 5.5 }], { excursions: [] });

    expect(model.points.map((entry) => entry.out)).toEqual([null, 'above', null, 'below', 'above']);
  });

  it('shades an open excursion up to the server now, and brackets it', () => {
    const model = modelOf(raw(FRIDGE_RED.id, 6));
    const [shade] = model.shades;

    expect(model.shades).toHaveLength(1);
    expect(shade).toMatchObject({ open: true, startsBefore: false, endsAfter: false });
    expect(shade.x).toBeCloseTo(model.xScale(NOW - 58 * 60_000), 5);
    expect(shade.x + shade.width).toBeCloseTo(model.xScale(NOW), 5);
  });

  it('shades a closed excursion between its start and its end', () => {
    const closed: ChartExcursion = { startedAt: at(199), endedAt: at(185), open: false };
    const model = modelOf(raw(FRIDGE_PLASMA.id, 6), { range: FRIDGE_PLASMA, excursions: [closed] });

    expect(model.shades[0].x).toBeCloseTo(model.xScale(NOW - 199 * 60_000), 5);
    expect(model.shades[0].x + model.shades[0].width).toBeCloseTo(model.xScale(NOW - 185 * 60_000), 5);
    expect(model.shades[0].open).toBe(false);
  });

  it('cuts an excursion that began before the window at the left edge and says so (startsBefore), and draws none outside the window', () => {
    const before: ChartExcursion = { startedAt: at(500), endedAt: at(300), open: false };
    const beforeAndStill: ChartExcursion = { startedAt: at(500), open: true };
    const outside: ChartExcursion = { startedAt: at(900), endedAt: at(800), open: false };
    const model = modelOf(raw(FRIDGE_RED.id, 6), { excursions: [before, beforeAndStill, outside] });

    expect(model.shades.map((shade) => shade.startsBefore)).toEqual([true, true]);
    expect(model.shades[0].x).toBe(model.plot.left);
    expect(model.shades[1].x + model.shades[1].width).toBeCloseTo(model.xScale(NOW), 5);
    expect(model.shades).toHaveLength(2);
  });

  it('keeps an excursion that ends after the window cut at the right edge (endsAfter)', () => {
    const model = modelOf(raw(FRIDGE_RED.id, 6), { to: NOW - 30 * 60_000, excursions: [OPEN_RED] });

    expect(model.shades[0]).toMatchObject({ open: true, endsAfter: true });
    expect(model.shades[0].x + model.shades[0].width).toBeCloseTo(model.plot.right, 5);
  });

  it('gives every shade its own key', () => {
    const model = modelOf(raw(FRIDGE_RED.id, 6), { excursions: [OPEN_RED, OPEN_RED, { ...OPEN_RED, startedAt: at(50) }] });

    expect(new Set(model.shades.map((shade) => shade.key)).size).toBe(3);
  });

  it('keeps the extreme of each excursion among the markers, and spaces the others at least 12 px apart', () => {
    const model = modelOf(raw(FRIDGE_RED.id, 6));
    const peak = Math.max(...model.points.map((entry) => entry.point.avg));

    expect(model.markers.length).toBeGreaterThan(1);
    expect(model.markers.some((entry) => entry.point.avg === peak)).toBe(true);
    for (let i = 1; i < model.markers.length; i += 1) {
      const gap = model.markers[i].x - model.markers[i - 1].x;
      expect(gap === 0 || gap >= 11.99 || model.markers[i].point.avg === peak || model.markers[i - 1].point.avg === peak).toBe(true);
    }
  });
});

describe('buildChartModel: a huge spike', () => {
  const spike = [point(30, 4), point(29, 4.2), point(28, 400), point(27, 4.1), point(26, -300), point(25, 4)];

  it(`clamps the scale to ${CLAMP_SPANS} spans of the range beyond each limit, so one spike does not flatten the rest`, () => {
    const model = modelOf(spike, { excursions: [] });
    const span = FRIDGE_RED.tempMax - FRIDGE_RED.tempMin;

    expect(model.yScale.invert(model.plot.top)).toBeLessThan(FRIDGE_RED.tempMax + (CLAMP_SPANS + 1) * span);
    expect(model.yScale.invert(model.plot.bottom)).toBeGreaterThan(FRIDGE_RED.tempMin - (CLAMP_SPANS + 1) * span);
    // The ordinary points keep their room: they are not squeezed into a line at the middle.
    const ordinary = model.points.filter((entry) => entry.point.avg < 10 && entry.point.avg > 0);
    expect(Math.max(...ordinary.map((entry) => entry.y)) - Math.min(...ordinary.map((entry) => entry.y))).toBeLessThan(model.plot.bottom - model.plot.top);
  });

  it('draws the spike at the edge and marks it «fuera de escala» in the right direction', () => {
    const model = modelOf(spike, { excursions: [] });

    expect(model.offscale.map((entry) => entry.offscale)).toEqual(['above', 'below']);
    expect(model.offscale[0].y).toBeCloseTo(model.plot.top, 5);
    expect(model.offscale[1].y).toBeCloseTo(model.plot.bottom, 5);
    expect(model.points.every((entry) => entry.y >= model.plot.top && entry.y <= model.plot.bottom)).toBe(true);
  });

  it('marks nothing as off the scale when every value fits', () => {
    expect(modelOf(raw(FRIDGE_RED.id, 6)).offscale).toEqual([]);
  });
});

describe('the label of the last value', () => {
  const plot = { left: 44, top: 12, right: 560, bottom: 232 };
  const WIDTH = 640;

  it('is offset by the radius of the marker, its ring and a gap of 4 px', () => {
    expect(LABEL_OFFSET).toBe(MARKER_RADIUS + MARKER_STROKE + 4);
    const label = placeLastLabel({ x: 300, y: 100 }, '4,5\u00a0°C', WIDTH, plot);

    expect(label).toMatchObject({ x: 300 + LABEL_OFFSET, y: 100, anchor: 'start' });
  });

  it('fits «-18,0 °C» to the right of a last point at the right edge of the plot, inside the figure', () => {
    const text = '-18,0\u00a0°C';
    const label = placeLastLabel({ x: plot.right, y: 100 }, text, WIDTH, plot);

    expect(label.anchor).toBe('start');
    expect(label.box.right).toBeLessThanOrEqual(WIDTH - LABEL_EDGE_PAD);
    expect(label.box.right - label.box.left).toBe(estimateTextWidth(text));
  });

  it('flips to the left, anchored at its end, when the text does not fit before the edge', () => {
    const text = '-100,0\u00a0°C';
    const label = placeLastLabel({ x: plot.right, y: 100 }, text, WIDTH, plot);

    expect(label.anchor).toBe('end');
    expect(label.x).toBe(plot.right - LABEL_OFFSET);
    expect(label.box.right).toBeLessThanOrEqual(plot.right);
    expect(label.box.left).toBeGreaterThanOrEqual(0);
  });

  it('keeps the label inside the plot at the top-right corner and at the bottom, never clipped', () => {
    const top = placeLastLabel({ x: plot.right, y: plot.top - 4 }, '-18,0\u00a0°C', WIDTH, plot);
    const bottom = placeLastLabel({ x: plot.right, y: plot.bottom + 20 }, '-18,0\u00a0°C', WIDTH, plot);

    expect(top.y).toBeGreaterThanOrEqual(plot.top + 6);
    expect(bottom.y).toBeLessThanOrEqual(plot.bottom - 6);
  });

  it('never leaves the left edge of a figure that is too narrow', () => {
    const label = placeLastLabel({ x: 50, y: 100 }, '-100,0\u00a0°C', 90, { ...plot, right: 80 });

    expect(label.box.left).toBeGreaterThanOrEqual(0);
  });

  it('is part of the model: the last point of a series, placed with its own geometry', () => {
    const model = modelOf(raw(FRIDGE_PLASMA.id, 1), { range: FRIDGE_PLASMA, from: NOW - HOUR, excursions: [], width: 640 });
    const last = model.points[model.points.length - 1];

    expect(model.lastLabel?.text).toBe('-21,0\u00a0°C');
    expect(model.lastLabel?.box.right).toBeLessThanOrEqual(640);
    expect(model.lastLabel?.y).toBeCloseTo(Math.min(Math.max(last.y, model.plot.top + 7), model.plot.bottom - 7), 5);
    expect(modelOf([], { excursions: [] }).lastLabel).toBeUndefined();
  });

  it('with a last point at the top right of the plot (a value near the top of the scale), the label is inside the figure', () => {
    const model = modelOf([point(5, 4), point(1, 8.9)], { excursions: [], from: NOW - 5 * 60_000 - 1, width: 320 });
    const label = model.lastLabel!;

    expect(label.box.left).toBeGreaterThanOrEqual(0);
    expect(label.box.right).toBeLessThanOrEqual(320);
    expect(label.y).toBeGreaterThanOrEqual(model.plot.top);
    expect(label.y).toBeLessThanOrEqual(model.plot.bottom);
  });
});

describe('the keyboard geometry', () => {
  const timed = (minutes: number[]) => minutes.map((minute) => ({ point: { t: NOW - minute * 60_000 }, x: NOW - minute * 60_000 }));

  it('finds the nearest index by x and by time, and -1 without points', () => {
    const points = timed([180, 120, 60, 0]);

    expect(nearestIndex(points, NOW - 70 * 60_000)).toBe(2);
    expect(nearestIndexByTime(points, NOW - 100 * 60_000)).toBe(1);
    expect(nearestIndex([], 5)).toBe(-1);
    expect(nearestIndexByTime([], 5)).toBe(-1);
  });

  it('moves one hour later or earlier, always at least one point, and stops at the ends', () => {
    const minutes = Array.from({ length: 181 }, (_, index) => 180 - index);
    const points = timed(minutes);

    expect(hourIndex(points, 0, 1)).toBe(60);
    expect(hourIndex(points, 100, -1)).toBe(40);
    expect(hourIndex(points, 170, 1)).toBe(180);
    expect(hourIndex(points, 180, 1)).toBe(180);
    expect(hourIndex(points, 20, -1)).toBe(0);
    expect(hourIndex(points, 0, -1)).toBe(0);
    expect(hourIndex(timed([30, 0]), 0, 1)).toBe(1);
    expect(hourIndex([], 0, 1)).toBe(-1);
  });

  it('finds the next and the previous point out of range, and -1 when there is none that way', () => {
    const out = (flags: Array<'above' | 'below' | null>) => flags.map((value) => ({ out: value }));
    const points = out([null, 'above', null, null, 'below', null]);

    expect(outOfRangeIndex(points, -1, 1)).toBe(1);
    expect(outOfRangeIndex(points, 1, 1)).toBe(4);
    expect(outOfRangeIndex(points, 4, 1)).toBe(-1);
    expect(outOfRangeIndex(points, 4, -1)).toBe(1);
    expect(outOfRangeIndex(points, 1, -1)).toBe(-1);
    expect(outOfRangeIndex(points, points.length, -1)).toBe(4);
  });
});
