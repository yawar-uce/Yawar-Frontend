import type { SeriesPoint } from '@yawar/shared/coldChain';
import { bucketsOf, COLD_NOW, FRIDGE_PLASMA, FRIDGE_RED, rawReadingsOf } from '@yawar/shared/testing/coldChain';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChartPoint } from './chartMath';
import { ANNOUNCE_DELAY_MS, CHART_KEYS_HELP, TemperatureChart, readingText, type TemperatureChartProps } from './TemperatureChart';

const NOW = new Date(COLD_NOW);
const HOUR = 3_600_000;
const at = (minutesBefore: number) => new Date(NOW.getTime() - minutesBefore * 60_000).toISOString();

const rawSeries = (id: string, hours: number): SeriesPoint[] =>
  rawReadingsOf(id, new Date(NOW.getTime() - hours * HOUR), NOW).map((reading) => ({ at: reading.measuredAt, min: reading.temperature, max: reading.temperature, avg: reading.temperature }));

function chartProps(fridge = FRIDGE_RED, hours = 6, more: Partial<TemperatureChartProps> = {}): TemperatureChartProps {
  const from = new Date(NOW.getTime() - hours * HOUR);
  return {
    title: `Temperatura de ${fridge.label}, últimas ${hours} horas`,
    points: rawSeries(fridge.id, hours),
    resolution: 'raw',
    range: fridge,
    from,
    to: NOW,
    now: NOW,
    excursions: fridge === FRIDGE_RED ? [{ startedAt: at(58), open: true }] : [],
    ...more,
  };
}

const frame = () => screen.getByRole('group');
const press = (key: string, init: { shiftKey?: boolean } = {}) => fireEvent.keyDown(frame(), { key, ...init });
const settle = () => act(() => void vi.advanceTimersByTime(ANNOUNCE_DELAY_MS));

/** The n-th point of the 6 hours of the red fridge as the chart reads it (index 0 is 09:00Z, 04:00 in Ecuador). */
const redSeries = rawSeries(FRIDGE_RED.id, 6);
const chartPoint = (index: number, out: ChartPoint['out'] = null): ChartPoint => ({
  x: 0,
  y: 0,
  markerY: 0,
  index,
  out,
  offscale: null,
  point: { ...redSeries[index], t: Date.parse(redSeries[index].at) },
});
const said = (index: number) => readingText(chartPoint(index));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('TemperatureChart', () => {
  it('names the figure with its title, says the range with its limits and the time zone', () => {
    render(<TemperatureChart {...chartProps()} />);

    expect(screen.getByRole('figure', { name: 'Temperatura de Glóbulos rojos 1, banco de sangre, últimas 6 horas' })).toBeTruthy();
    expect(screen.getByText(/Rango permitido 2–6\s°C/)).toBeTruthy();
    expect(screen.getByText('Hora de Ecuador')).toBeTruthy();
  });

  it('takes the limits from the props and never from a constant: plasma shows -30 to -18', () => {
    render(<TemperatureChart {...chartProps(FRIDGE_PLASMA)} />);

    expect(screen.getByText(/Rango permitido -30–-18\s°C/)).toBeTruthy();
  });

  it('is one tab stop with a summary as its name: the readings, the last one, the open excursion, the silence, the keys and the table', () => {
    render(<TemperatureChart {...chartProps()} />);

    const name = frame().getAttribute('aria-label') ?? '';
    expect(frame().tabIndex).toBe(0);
    expect(name).toContain('Temperatura de Glóbulos rojos 1, banco de sangre, últimas 6 horas.');
    expect(name).toMatch(/340 lecturas, de 3,\d\u00a0°C a 8,3\u00a0°C\./);
    expect(name).toContain('Último valor 7,6\u00a0°C a las 09:59, hora de Ecuador.');
    expect(name).toContain('En excursión: abierta desde hoy 09:02, 58 min.');
    expect(name).toContain('1 interrupción sin datos.');
    expect(name).toContain('La tabla tiene todos los valores.');
  });

  it('documents every key in the summary, so a person who tabs in is told what the chart does', () => {
    render(<TemperatureChart {...chartProps()} />);

    const name = frame().getAttribute('aria-label') ?? '';
    expect(name).toContain(CHART_KEYS_HELP);
    for (const text of ['Flechas: una lectura', 'Re Pág y Av Pág: una hora', 'Inicio y Fin', 'N y Mayús+N: siguiente y anterior lectura fuera de rango', 'Escape']) {
      expect(name).toContain(text);
    }
  });

  it('says there are no readings, and still documents the keys, when there are none', () => {
    const { container } = render(<TemperatureChart {...chartProps(FRIDGE_RED, 6, { points: [], excursions: [] })} />);

    expect(frame().getAttribute('aria-label')).toContain('Sin lecturas en este periodo.');
    expect(container.querySelectorAll('path.chart__line')).toHaveLength(0);
    expect(container.querySelector('.chart__last')).toBeNull();
  });

  it('draws the whole drawing as decoration: the name of the group is the alternative', () => {
    const { container } = render(<TemperatureChart {...chartProps()} />);

    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('draws one line per run, so the silence is a gap in the path, and gives every element its own key', () => {
    const { container } = render(<TemperatureChart {...chartProps()} />);

    expect(container.querySelectorAll('path.chart__line')).toHaveLength(2);
  });

  it('marks the points out of range with a triangle (a shape, not only a colour)', () => {
    const { container } = render(<TemperatureChart {...chartProps()} />);

    const markers = container.querySelectorAll('path.chart__marker');
    expect(markers.length).toBeGreaterThan(1);
    expect(markers[0].getAttribute('d')).toMatch(/^M[\d.]+ [\d.]+ L[\d.]+ [\d.]+ L[\d.]+ [\d.]+ Z$/);
  });

  it('shades the open excursion and brackets it; the bracket of one that began before the window has no left cap', () => {
    const { container, rerender } = render(<TemperatureChart {...chartProps()} />);

    expect(container.querySelectorAll('rect.chart__shade')).toHaveLength(1);
    const closedBracket = container.querySelector('path.chart__bracket')?.getAttribute('d') ?? '';
    // Still open: it has a left cap and no right one («sigue»).
    expect(closedBracket).toMatch(/^M[\d.]+ [\d.]+ V[\d.]+ H[\d.]+$/);

    rerender(<TemperatureChart {...chartProps(FRIDGE_RED, 6, { excursions: [{ startedAt: at(500), open: true }] })} />);
    expect(container.querySelector('path.chart__bracket')?.getAttribute('d')).toMatch(/^M[\d.]+ [\d.]+ H[\d.]+$/);
  });

  it('labels the last value directly with the geometry of the model, and has no legend: one series needs none', () => {
    const { container } = render(<TemperatureChart {...chartProps()} />);

    const label = container.querySelector('.chart__last');
    expect(label?.textContent).toBe('7,6\u00a0°C');
    expect(label?.getAttribute('text-anchor')).toBe('start');
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('labels both limits on the axis in bold, the unit once, and the midnight tick of 24 hours with the date', () => {
    const { container } = render(<TemperatureChart {...chartProps(FRIDGE_RED, 24)} />);

    expect([...container.querySelectorAll('.chart__tick--limit')].map((node) => node.textContent)).toEqual(['6,0', '2,0']);
    expect(container.querySelector('.chart__unit')?.textContent).toBe('°C');
    expect([...container.querySelectorAll('.chart__tick--day')].map((node) => node.textContent)).toEqual(['14 dic']);
  });

  it('draws 5-minute buckets with their spread, says so in the key and in the summary', () => {
    const buckets = bucketsOf(FRIDGE_PLASMA.id, new Date(NOW.getTime() - 24 * HOUR), NOW).map((bucket) => ({ at: bucket.bucket, min: bucket.min, max: bucket.max, avg: bucket.avg }));
    const { container } = render(<TemperatureChart {...chartProps(FRIDGE_PLASMA, 24, { points: buckets, resolution: '5min' })} />);

    expect(screen.getByText('Promedio cada 5 minutos')).toBeTruthy();
    expect(frame().getAttribute('aria-label')).toMatch(/\d+ intervalos de 5 minutos/);
    expect(container.querySelectorAll('path.chart__spread').length).toBeGreaterThan(0);
  });

  it('does not call the last bucket «el último valor»: it says it is the last average, and raw readings keep «Último valor»', () => {
    const buckets = bucketsOf(FRIDGE_PLASMA.id, new Date(NOW.getTime() - 24 * HOUR), NOW).map((bucket) => ({ at: bucket.bucket, min: bucket.min, max: bucket.max, avg: bucket.avg }));
    const { unmount } = render(<TemperatureChart {...chartProps(FRIDGE_PLASMA, 24, { points: buckets, resolution: '5min' })} />);

    const name = frame().getAttribute('aria-label')!;
    expect(name).toMatch(/Último tramo: promedio -?\d+,\d\u00a0°C desde las \d\d:\d\d, hora de Ecuador\./);
    expect(name).not.toContain('Último valor');
    unmount();
    render(<TemperatureChart {...chartProps(FRIDGE_RED, 1)} />);
    expect(frame().getAttribute('aria-label')).toContain('Último valor');
  });

  it('marks a huge spike «fuera de escala» with a chevron and says so in the summary', () => {
    const points = [...rawSeries(FRIDGE_RED.id, 1), { at: at(30.5), min: 400, max: 400, avg: 400 }];
    const { container } = render(<TemperatureChart {...chartProps(FRIDGE_RED, 1, { points, excursions: [] })} />);

    expect(container.querySelectorAll('path.chart__offscale')).toHaveLength(1);
    expect(frame().getAttribute('aria-label')).toContain('1 valor fuera de escala');
  });

  it('survives points with an invalid instant, a duplicate instant and an unusable value', () => {
    const points: SeriesPoint[] = [
      { at: 'ayer', min: 4, max: 4, avg: 4 },
      { at: at(10), min: 4, max: 4, avg: 4 },
      { at: at(10), min: 4.5, max: 4.5, avg: 4.5 },
      { at: at(9), min: Number.NaN, max: 4, avg: 4 },
      { at: at(8), min: 5, max: 5, avg: 5 },
    ];

    render(<TemperatureChart {...chartProps(FRIDGE_RED, 1, { points, excursions: [] })} />);

    expect(frame().getAttribute('aria-label')).toContain('2 lecturas');
  });

  describe('with the keyboard', () => {
    it('walks the readings with the arrows and announces the one it stops on, once, after a pause', () => {
      const onAnnounce = vi.fn();
      render(<TemperatureChart {...chartProps(FRIDGE_RED, 6, { onAnnounce })} />);

      press('ArrowRight');
      press('ArrowRight');
      press('ArrowLeft');
      expect(onAnnounce).not.toHaveBeenCalled();
      settle();

      // The first arrow from nothing goes to the first reading, the next to the second, and back: only where it stopped is said.
      expect(onAnnounce).toHaveBeenCalledTimes(1);
      expect(onAnnounce).toHaveBeenCalledWith(said(0));
      expect(said(0)).toMatch(/^04:00, \d,\d\s°C, en rango$/);
      expect(said(1)).toMatch(/^04:01, /);
    });

    it('debounces: a held key announces only the last stop, and a new key restarts the wait', () => {
      const onAnnounce = vi.fn();
      render(<TemperatureChart {...chartProps(FRIDGE_RED, 6, { onAnnounce })} />);

      press('ArrowRight');
      act(() => void vi.advanceTimersByTime(ANNOUNCE_DELAY_MS - 50));
      press('ArrowRight');
      act(() => void vi.advanceTimersByTime(ANNOUNCE_DELAY_MS - 50));
      expect(onAnnounce).not.toHaveBeenCalled();
      act(() => void vi.advanceTimersByTime(50));

      expect(onAnnounce).toHaveBeenCalledTimes(1);
      expect(onAnnounce).toHaveBeenCalledWith(said(1));
      expect(ANNOUNCE_DELAY_MS).toBe(250);
    });

    it('does not announce after the chart is gone', () => {
      const onAnnounce = vi.fn();
      const { unmount } = render(<TemperatureChart {...chartProps(FRIDGE_RED, 6, { onAnnounce })} />);

      press('End');
      unmount();
      settle();

      expect(onAnnounce).not.toHaveBeenCalled();
    });

    it('jumps to the last reading with End and to the first with Home, announcing the temperature that is out of range', () => {
      const onAnnounce = vi.fn();
      render(<TemperatureChart {...chartProps(FRIDGE_RED, 6, { onAnnounce })} />);

      press('End');
      settle();
      expect(onAnnounce).toHaveBeenLastCalledWith('09:59, 7,6\u00a0°C, por encima del rango');
      press('Home');
      settle();
      expect(onAnnounce).toHaveBeenLastCalledWith(said(0));
    });

    it('starts from the last reading with ArrowLeft, from the first with ArrowRight, and stops at the ends', () => {
      const onAnnounce = vi.fn();
      render(<TemperatureChart {...chartProps(FRIDGE_RED, 6, { onAnnounce })} />);

      press('ArrowLeft');
      settle();
      expect(onAnnounce).toHaveBeenLastCalledWith('09:59, 7,6\u00a0°C, por encima del rango');
      press('ArrowRight');
      settle();
      expect(onAnnounce).toHaveBeenLastCalledWith('09:59, 7,6\u00a0°C, por encima del rango');
    });

    it('moves one hour with PageUp (later) and PageDown (earlier)', () => {
      const onAnnounce = vi.fn();
      // The plasma fridge has a reading every minute in these hours (the red one has a silence at 04:50 to 05:10).
      render(<TemperatureChart {...chartProps(FRIDGE_PLASMA, 6, { onAnnounce })} />);

      press('Home');
      press('PageUp');
      settle();
      // 04:00 plus one hour: the reading of 05:00 in Ecuador.
      expect(onAnnounce).toHaveBeenLastCalledWith(expect.stringMatching(/^05:00, /));

      press('PageDown');
      settle();
      expect(onAnnounce).toHaveBeenLastCalledWith(expect.stringMatching(/^04:00, /));
    });

    it('jumps to the next out-of-range reading with N and to the previous one with Shift+N', () => {
      const onAnnounce = vi.fn();
      render(<TemperatureChart {...chartProps(FRIDGE_RED, 6, { onAnnounce })} />);

      press('Home');
      press('n');
      settle();
      // The first reading above 6 °C is 08:12... no: the red excursion began 58 minutes before 10:00, at 09:02 in Ecuador.
      expect(onAnnounce).toHaveBeenLastCalledWith(expect.stringMatching(/^09:02, 6,1\u00a0°C, por encima del rango$/));

      press('End');
      press('N', { shiftKey: true });
      settle();
      expect(onAnnounce).toHaveBeenLastCalledWith(expect.stringMatching(/^09:58, .*por encima del rango$/));
    });

    it('says so when there is no other reading out of range in that direction, and keeps where it was', () => {
      const onAnnounce = vi.fn();
      render(<TemperatureChart {...chartProps(FRIDGE_RED, 6, { onAnnounce })} />);

      press('End');
      press('n');
      settle();

      expect(onAnnounce).toHaveBeenLastCalledWith('No hay otra lectura fuera de rango después de esta.');
      press('Home');
      press('N', { shiftKey: true });
      settle();
      expect(onAnnounce).toHaveBeenLastCalledWith('No hay otra lectura fuera de rango antes de esta.');
    });

    it('shows a tooltip with the value, the time and the state while a reading is selected, and clears it with Escape or when focus leaves', () => {
      const { container } = render(<TemperatureChart {...chartProps()} />);

      press('End');
      const tip = container.querySelector('.chart__tip') as HTMLElement;
      expect(tip.querySelector('strong')?.textContent).toBe('7,6\u00a0°C');
      expect(tip.textContent).toContain('09:59');
      expect(tip.textContent).toContain('por encima del rango');
      expect(container.querySelector('.chart__crosshair')).not.toBeNull();

      press('Escape');
      expect(container.querySelector('.chart__tip')).toBeNull();

      press('Home');
      expect(container.querySelector('.chart__tip')).not.toBeNull();
      fireEvent.blur(frame());
      expect(container.querySelector('.chart__tip')).toBeNull();
    });

    it('announces the minimum, the maximum and the average of a 5-minute bucket', () => {
      const onAnnounce = vi.fn();
      const buckets = bucketsOf(FRIDGE_PLASMA.id, new Date(NOW.getTime() - 3 * HOUR), NOW).map((bucket) => ({ at: bucket.bucket, min: bucket.min, max: bucket.max, avg: bucket.avg }));
      render(<TemperatureChart {...chartProps(FRIDGE_PLASMA, 3, { points: buckets, resolution: '5min', onAnnounce })} />);

      press('Home');
      settle();

      expect(onAnnounce).toHaveBeenLastCalledWith(expect.stringMatching(/^\d\d:\d\d, promedio -?\d+,\d\u00a0°C, mínimo -?\d+,\d\u00a0°C, máximo -?\d+,\d\u00a0°C, /));
    });

    it('ignores the keys it does not use, a modified key, and does nothing without readings', () => {
      const onAnnounce = vi.fn();
      render(<TemperatureChart {...chartProps(FRIDGE_RED, 6, { onAnnounce })} />);
      press('a');
      fireEvent.keyDown(frame(), { key: 'n', ctrlKey: true });
      settle();
      expect(onAnnounce).not.toHaveBeenCalled();
      cleanup();

      render(<TemperatureChart {...chartProps(FRIDGE_RED, 6, { points: [], excursions: [], onAnnounce })} />);
      press('ArrowRight');
      settle();
      expect(onAnnounce).not.toHaveBeenCalled();
    });
  });

  describe('with a pointer', () => {
    const tip = () => frame().querySelector('.chart__tip');

    it('keeps the reading a finger tapped: lifting it leaves the chart, and the tooltip stays until the focus goes', () => {
      render(<TemperatureChart {...chartProps()} />);
      const hit = frame().querySelector('.chart__hit')!;

      // A touch has no hover: the browser sends the leave as soon as the finger is up.
      fireEvent.pointerDown(hit, { clientX: 200, pointerType: 'touch' });
      const tapped = tip()?.textContent;
      expect(tapped).toMatch(/\d,\d\u00a0°C/);
      fireEvent.pointerUp(hit, { clientX: 200, pointerType: 'touch' });
      fireEvent.pointerLeave(hit, { clientX: 200, pointerType: 'touch' });
      expect(tip()?.textContent).toBe(tapped);
      expect(frame().querySelector('.chart__crosshair')).not.toBeNull();

      fireEvent.blur(frame());
      expect(tip()).toBeNull();
    });

    it.each(['mouse', 'pen'])('forgets the reading when a %s leaves the chart', (pointerType) => {
      render(<TemperatureChart {...chartProps()} />);
      const hit = frame().querySelector('.chart__hit')!;

      fireEvent.pointerMove(hit, { clientX: 200, pointerType });
      expect(tip()).not.toBeNull();
      fireEvent.pointerLeave(hit, { clientX: 200, pointerType });
      expect(tip()).toBeNull();
      expect(frame().querySelector('.chart__crosshair')).toBeNull();
    });
  });
});

describe('readingText', () => {
  it('writes the time in Ecuador, the temperature and where it stands against the range', () => {
    const base = { x: 0, y: 0, markerY: 0, index: 0, offscale: null, point: { at: '2026-12-14T14:02:00Z', t: Date.parse('2026-12-14T14:02:00Z'), min: 6.1, max: 6.1, avg: 6.1 } } as const;

    expect(readingText({ ...base, out: 'above' })).toBe('09:02, 6,1\u00a0°C, por encima del rango');
    expect(readingText({ ...base, out: 'below' })).toBe('09:02, 6,1\u00a0°C, por debajo del rango');
    expect(readingText({ ...base, out: null })).toBe('09:02, 6,1\u00a0°C, en rango');
    expect(readingText({ ...base, out: 'above', offscale: 'above' })).toBe('09:02, 6,1\u00a0°C, por encima del rango, fuera de escala');
  });

  it('adds the minimum and the maximum of a bucket', () => {
    const point = { x: 0, y: 0, markerY: 0, index: 0, offscale: null, out: null, point: { at: '2026-12-14T14:00:00Z', t: Date.parse('2026-12-14T14:00:00Z'), min: 4.1, max: 4.9, avg: 4.5 } } as const;

    expect(readingText(point, '5min')).toBe('09:00, promedio 4,5\u00a0°C, mínimo 4,1\u00a0°C, máximo 4,9\u00a0°C, en rango');
  });
});
