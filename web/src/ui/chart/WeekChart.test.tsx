import { weekText } from '@yawar/shared/analyticsView';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { WEEK_KEYS_HELP, WeekChart, weekPointText, type WeekChartProps } from './WeekChart';
import type { WeekChartPoint } from './weekChartMath';

const NOUN = { one: 'donación', many: 'donaciones' };
const REAL: WeekChartPoint[] = [
  { weekStart: '2026-12-07', value: 4 },
  { weekStart: '2026-12-14', value: 1 },
  { weekStart: '2026-12-21', value: null },
  { weekStart: '2026-12-28', value: 0 },
];
const WITH_FORECAST: WeekChartPoint[] = [
  { weekStart: '2026-12-21', value: 38 },
  { weekStart: '2026-12-28', value: 41 },
  { weekStart: '2027-01-04', value: 41.2, low: 30, high: 52.5, forecast: true },
  { weekStart: '2027-01-11', value: 43, low: 31, high: 55, forecast: true },
];

const show = (more: Partial<WeekChartProps> = {}) => render(<WeekChart title="Donaciones por semana" summary="4 semanas, 5 donaciones en total." points={REAL} noun={NOUN} {...more} />);
// The table sits in a <details>, a group too: the chart is the one that explains its keys.
const frame = () => screen.getByRole('group', { name: (name) => name.endsWith(WEEK_KEYS_HELP) });
const press = (key: string) => fireEvent.keyDown(frame(), { key });
const readout = () => screen.getByTestId('chart-readout').textContent;
const rows = () => within(screen.getByRole('table')).getAllByRole('row').slice(1).map((row) => Array.from(row.querySelectorAll('th, td'), (cell) => cell.textContent));

afterEach(cleanup);

describe('weekPointText', () => {
  it('says a week in words: its value, that it has no data, or its forecast with the interval', () => {
    expect(weekPointText(REAL[0], NOUN)).toBe(`${weekText('2026-12-07')}: 4 donaciones`);
    expect(weekPointText(REAL[1], NOUN)).toBe(`${weekText('2026-12-14')}: 1 donación`);
    expect(weekPointText(REAL[2], NOUN)).toBe(`${weekText('2026-12-21')}: sin datos`);
    expect(weekPointText(REAL[3], NOUN)).toBe(`${weekText('2026-12-28')}: 0 donaciones`);
    expect(weekPointText(WITH_FORECAST[2], { one: 'unidad', many: 'unidades' })).toBe(`${weekText('2027-01-04')}: pronóstico de 41,2 unidades, entre 30 y 52,5`);
  });
});

describe('WeekChart', () => {
  it('is a figure named by its title, with the summary in words on the screen and for the screen reader', () => {
    show();

    expect(screen.getByRole('figure', { name: 'Donaciones por semana' })).toBeDefined();
    expect(screen.getByText('4 semanas, 5 donaciones en total.')).toBeDefined();
    expect(frame().getAttribute('aria-label')).toBe(`Donaciones por semana. 4 semanas, 5 donaciones en total. ${WEEK_KEYS_HELP}`);
    expect(frame().tabIndex).toBe(0);
    // The drawing itself is hidden from the screen reader: the words and the table say everything.
    expect(frame().querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('is walked week by week with the keyboard, and says where it is', () => {
    show();
    expect(readout()).toBe('');

    press('ArrowRight');
    expect(readout()).toBe(weekPointText(REAL[0], NOUN));
    press('ArrowRight');
    press('ArrowRight');
    expect(readout()).toBe(`${weekText('2026-12-21')}: sin datos`);
    press('End');
    expect(readout()).toBe(weekPointText(REAL[3], NOUN));
    press('ArrowRight');
    expect(readout()).toBe(weekPointText(REAL[3], NOUN));
    press('Home');
    press('ArrowLeft');
    expect(readout()).toBe(weekPointText(REAL[0], NOUN));
    expect(screen.getByTestId('chart-readout').getAttribute('aria-live')).toBe('polite');
  });

  it('starts from the last week with the left arrow, and lets go with Escape or when the focus leaves', () => {
    show();

    press('ArrowLeft');
    expect(readout()).toBe(weekPointText(REAL[3], NOUN));
    press('Escape');
    expect(readout()).toBe('');
    press('Home');
    fireEvent.blur(frame());
    expect(readout()).toBe('');
    // A key with a modifier belongs to the browser.
    fireEvent.keyDown(frame(), { key: 'ArrowRight', ctrlKey: true });
    expect(readout()).toBe('');
  });

  it('marks the week it is on in the drawing', () => {
    show();
    expect(frame().querySelector('.chart__crosshair')).toBeNull();

    press('Home');

    expect(frame().querySelector('.chart__crosshair')?.getAttribute('x1')).toBe('44');
    expect(frame().querySelector('.chart__dot')).not.toBeNull();
    // A week without data has a place, and no dot.
    press('ArrowRight');
    press('ArrowRight');
    expect(frame().querySelector('.chart__crosshair')).not.toBeNull();
    expect(frame().querySelector('.chart__dot')).toBeNull();
  });

  it('follows the pointer to the closest week', () => {
    show();
    const hit = frame().querySelector('.chart__hit')!;

    fireEvent.pointerMove(hit, { clientX: 300 });
    expect(readout()).toBe(weekPointText(REAL[3], NOUN));
    fireEvent.pointerLeave(hit);
    expect(readout()).toBe('');
  });

  it('keeps the week a finger tapped: lifting it leaves the chart, and the reading stays until the focus goes', () => {
    show();
    const hit = frame().querySelector('.chart__hit')!;

    // A touch has no hover: the browser sends the leave as soon as the finger is up.
    fireEvent.pointerDown(hit, { clientX: 300, pointerType: 'touch' });
    fireEvent.pointerUp(hit, { clientX: 300, pointerType: 'touch' });
    fireEvent.pointerLeave(hit, { clientX: 300, pointerType: 'touch' });
    expect(readout()).toBe(weekPointText(REAL[3], NOUN));
    expect(frame().querySelector('.chart__crosshair')).not.toBeNull();

    fireEvent.blur(frame());
    expect(readout()).toBe('');
  });

  it('forgets the week when a mouse or a pen leaves the chart', () => {
    show();
    const hit = frame().querySelector('.chart__hit')!;

    for (const pointerType of ['mouse', 'pen']) {
      fireEvent.pointerMove(hit, { clientX: 300, pointerType });
      expect(readout()).toBe(weekPointText(REAL[3], NOUN));
      fireEvent.pointerLeave(hit, { clientX: 300, pointerType });
      expect(readout()).toBe('');
    }
  });

  it('has every value in a table: a week without data says so, never a zero', () => {
    show();

    expect(screen.getByText('Ver los valores en una tabla')).toBeDefined();
    expect(screen.getByRole('table', { name: 'Donaciones por semana' })).toBeDefined();
    expect(within(screen.getByRole('table')).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Semana', 'Donaciones']);
    expect(rows()).toEqual([
      [weekText('2026-12-07'), '4'],
      [weekText('2026-12-14'), '1'],
      [weekText('2026-12-21'), 'Sin datos'],
      [weekText('2026-12-28'), '0'],
    ]);
  });

  it('draws the forecast with another stroke, names the strokes and gives the interval in the table', () => {
    show({ points: WITH_FORECAST, noun: { one: 'unidad', many: 'unidades' }, title: 'Demanda de O+', summary: 'Resumen.' });

    expect(frame().querySelectorAll('.chart__line:not(.chart__line--forecast)')).toHaveLength(1);
    expect(frame().querySelectorAll('.chart__line--forecast')).toHaveLength(1);
    expect(frame().querySelectorAll('.chart__interval')).toHaveLength(1);
    expect(screen.getByText('Línea continua: datos reales')).toBeDefined();
    expect(screen.getByText('Línea de trazos: pronóstico')).toBeDefined();
    expect(screen.getByText('Franja: intervalo del pronóstico')).toBeDefined();
    expect(within(screen.getByRole('table')).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Semana', 'Unidades', 'Dato', 'Intervalo']);
    expect(rows()[1]).toEqual([weekText('2026-12-28'), '41', 'Real', '']);
    expect(rows()[2]).toEqual([weekText('2027-01-04'), '41,2', 'Pronóstico', 'Entre 30 y 52,5']);
  });

  it('names no stroke when there is only one', () => {
    show();

    expect(screen.queryByText('Línea de trazos: pronóstico')).toBeNull();
    expect(frame().querySelectorAll('.chart__line--forecast, .chart__interval')).toHaveLength(0);
  });

  it('with nothing to draw keeps the summary and an empty table, and no key does anything', () => {
    show({ points: [], summary: 'Sin datos en este período.' });

    expect(screen.getByText('Sin datos en este período.')).toBeDefined();
    press('ArrowRight');
    expect(readout()).toBe('');
    expect(within(screen.getByRole('table')).getByText('Ninguna semana que mostrar.')).toBeDefined();
  });
});
