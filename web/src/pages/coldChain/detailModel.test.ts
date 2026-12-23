import type { ExcursionItem } from '@yawar/shared/coldChain';
import { COLD_NOW, FRIDGE_PLASMA, FRIDGE_RED, FRIDGE_WHOLE } from '@yawar/shared/testing/coldChain';
import { describe, expect, it } from 'vitest';
import {
  chartExcursions,
  chartTitle,
  excursionLine,
  excursionsOf,
  hoursText,
  readingKind,
  DETAIL_RESOLUTION,
  windowStartOf,
} from './detailModel';

const at = (minutesBefore: number) => new Date(Date.parse(COLD_NOW) - minutesBefore * 60_000).toISOString();

describe('detailModel', () => {
  it('reads both periods as 5-minute buckets, so 6 hours are 2 pages and not one per 50 raw readings', () => {
    expect(DETAIL_RESOLUTION).toBe('5min');
  });

  it('starts the window from the server now, cut to the minute, and never from the device', () => {
    expect(windowStartOf('2026-12-14T15:00:42.900Z', 6)).toBe('2026-12-14T09:00:00.000Z');
    expect(windowStartOf('2026-12-14T15:00:42.900Z', 24)).toBe('2026-12-13T15:00:00.000Z');
  });

  it('words the period and titles the chart with the label of the server', () => {
    expect(hoursText(6)).toBe('las últimas 6 horas');
    expect(chartTitle(FRIDGE_PLASMA, 24)).toBe('Temperatura de Plasma 2, banco de sangre, las últimas 24 horas');
  });

  it('places a point against the range, a bucket can be on both sides, and a limit itself is in range', () => {
    const range = { tempMin: 2, tempMax: 6 };

    expect(readingKind({ min: 2, max: 6 }, range)).toBe('in');
    expect(readingKind({ min: 3, max: 6.1 }, range)).toBe('above');
    expect(readingKind({ min: 1.9, max: 5 }, range)).toBe('below');
    expect(readingKind({ min: 1.9, max: 6.1 }, range)).toBe('both');
  });

  describe('excursions', () => {
    const closed: ExcursionItem = { id: 'x1', startedAt: at(200), endedAt: at(170), durationSeconds: 1800, exceededAllowedTime: false, status: 'CLOSED', demo: false };

    it('keeps the ones that touch the window, newest first, and counts the open excursion of the fridge once', () => {
      const history: ExcursionItem[] = [
        closed,
        { id: FRIDGE_RED.openExcursion!.id, startedAt: FRIDGE_RED.openExcursion!.startedAt, durationSeconds: 3000, exceededAllowedTime: false, status: 'OPEN', demo: false },
        { id: 'old', startedAt: at(2000), endedAt: at(1900), durationSeconds: 6000, exceededAllowedTime: false, status: 'CLOSED', demo: false },
      ];

      const result = excursionsOf(FRIDGE_RED, history, at(360), COLD_NOW);

      expect(result.map((excursion) => excursion.id)).toEqual([FRIDGE_RED.openExcursion!.id, 'x1']);
      expect(result[0]).toMatchObject({ open: true, durationSeconds: 58 * 60 });
      expect(result[0].endedAt).toBeUndefined();
    });

    it('takes the open excursion of the fridge even when it began before the history window', () => {
      const result = excursionsOf(FRIDGE_WHOLE, [], at(360), COLD_NOW);

      expect(result).toHaveLength(1);
      expect(result[0]).toMatchObject({ open: true, exceededAllowedTime: true });
    });

    it('drops one that ended before the window starts and treats an item without end as open', () => {
      const ended: ExcursionItem = { ...closed, id: 'gone', startedAt: at(500), endedAt: at(400) };
      const noEnd: ExcursionItem = { ...closed, id: 'noend', endedAt: null, status: 'OPEN' };

      const result = excursionsOf(FRIDGE_PLASMA, [ended, noEnd], at(360), COLD_NOW);

      expect(result.map((excursion) => [excursion.id, excursion.open])).toEqual([['noend', true]]);
    });

    it('gives the chart the intervals as they are, an open one without an end', () => {
      const result = chartExcursions(excursionsOf(FRIDGE_RED, [closed], at(360), COLD_NOW));

      expect(result).toEqual([
        { startedAt: FRIDGE_RED.openExcursion!.startedAt, endedAt: undefined, open: true },
        { startedAt: closed.startedAt, endedAt: closed.endedAt, open: false },
      ]);
    });

    it('says in words since when, until when and for how long, in Ecuador time', () => {
      const [excursion] = excursionsOf(FRIDGE_PLASMA, [closed], at(360), COLD_NOW);

      expect(excursionLine(excursion, at(360), COLD_NOW)).toBe('Desde hoy 06:40 hasta hoy 07:10 (30 min)');
    });

    it('says «desde antes de» for one that began before the window, and «hasta ahora» for an open one', () => {
      const [excursion] = excursionsOf(FRIDGE_WHOLE, [], at(60), COLD_NOW);

      expect(excursionLine(excursion, at(60), COLD_NOW)).toBe('Desde antes de hoy 09:00 hasta ahora (abierta, 1 h 39 min). Superó el tiempo permitido');
    });
  });
});
