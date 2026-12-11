import { describe, expect, it } from 'vitest';
import {
  componentName,
  countText,
  formatDegrees,
  formatDuration,
  formatSince,
  formatTemperature,
  isOutOfRange,
  rangeText,
  silenceNote,
  statusText,
  updatedText,
} from './coldChainView';
import { COLD_NOW, FRIDGE_PLASMA, FRIDGE_PLATELETS, FRIDGE_RED, FRIDGE_WHOLE } from './testing/coldChainFixtures';

describe('how a fridge is written', () => {
  it('names the four components and shows an unknown code as it came', () => {
    expect(componentName('RED_CELLS')).toBe('Glóbulos rojos');
    expect(componentName('WHOLE_BLOOD')).toBe('Sangre total');
    expect(componentName('PLATELETS')).toBe('Plaquetas');
    expect(componentName('PLASMA')).toBe('Plasma');
    expect(componentName('CRYO')).toBe('CRYO');
  });

  it('words the three statuses of the server and shows an unknown one as it came', () => {
    expect(statusText('IN_RANGE')).toBe('En rango');
    expect(statusText('EXCURSION')).toBe('En excursión');
    expect(statusText('NO_DATA')).toBe('Sin datos');
    expect(statusText('MAINTENANCE')).toBe('MAINTENANCE');
  });

  it('writes the allowed range with a decimal comma and no thousands separator', () => {
    expect(rangeText(FRIDGE_RED)).toBe('2 a 6 °C');
    expect(rangeText(FRIDGE_PLASMA)).toBe('-30 a -18 °C');
    expect(rangeText({ tempMin: 1.5, tempMax: 10 })).toBe('1,5 a 10 °C');
  });

  it('marks a point outside the range, a limit itself being in range', () => {
    expect(isOutOfRange(6, FRIDGE_RED)).toBe(false);
    expect(isOutOfRange(2, FRIDGE_RED)).toBe(false);
    expect(isOutOfRange(6.1, FRIDGE_RED)).toBe(true);
    expect(isOutOfRange(1.9, FRIDGE_RED)).toBe(true);
  });

  it('counts a list that is not whole as "N de M"', () => {
    expect(countText(20, 50)).toBe('20 de 50');
    expect(countText(4, 4)).toBe('4');
    expect(countText(0, 0)).toBe('0');
  });
});

describe('silenceNote', () => {
  it('is a separate note of a silent sensor, with the last reading in Ecuador time', () => {
    expect(silenceNote(FRIDGE_PLATELETS, COLD_NOW)).toBe('sin lecturas desde hoy 09:20');
  });

  it('keeps the status of an open excursion and adds the note: an open excursion wins over silence', () => {
    expect(FRIDGE_WHOLE.status).toBe('EXCURSION');
    expect(silenceNote(FRIDGE_WHOLE, COLD_NOW)).toBe('sin lecturas desde hoy 09:20');
  });

  it('says only "sin lecturas" when the fridge never reported, and nothing when the sensor is not silent', () => {
    expect(silenceNote({ silent: true }, COLD_NOW)).toBe('sin lecturas');
    expect(silenceNote(FRIDGE_RED, COLD_NOW)).toBeUndefined();
  });
});

describe('formatting', () => {
  it('writes a temperature with one decimal, a comma and a no-break space before °C', () => {
    expect(formatTemperature(4.5)).toBe('4,5 °C');
    expect(formatTemperature(-21)).toBe('-21,0 °C');
    expect(formatTemperature(-18)).toBe('-18,0 °C');
    expect(formatTemperature(8.25)).toBe('8,3 °C');
    expect(formatDegrees(4)).toBe('4,0');
  });

  it.each([
    [0, '0 s'],
    [59.9, '59 s'],
    [60, '1 min'],
    [45 * 60, '45 min'],
    [3600, '1 h'],
    [2 * 3600 + 15 * 60 + 59, '2 h 15 min'],
    [-5, '0 s'],
  ])('writes %s seconds as %s', (value, text) => {
    expect(formatDuration(value)).toBe(text);
  });

  it('writes the time of an instant in Ecuador, relative to the Ecuador day of now', () => {
    // 15:00Z is 10:00 in Ecuador (UTC-5); 04:59Z of the 14th is 23:59 of the 13th there.
    expect(formatSince('2026-12-14T14:02:00Z', COLD_NOW)).toBe('hoy 09:02');
    expect(formatSince('2026-12-14T04:59:00Z', COLD_NOW)).toBe('ayer 23:59');
    expect(formatSince('2026-12-13T02:10:00Z', COLD_NOW)).toBe('sábado 12 de diciembre 21:10');
  });

  it('counts the Ecuador day, not the day of UTC, so it does not depend on the device', () => {
    // 01:00Z on the 15th is 20:00 of the 14th in Ecuador.
    expect(formatSince('2026-12-15T01:00:00Z', '2026-12-15T02:00:00Z')).toBe('hoy 20:00');
  });

  it.each([
    [0, 'Actualizado hace 0 s'],
    [12.7, 'Actualizado hace 12 s'],
    [60, 'Actualizado hace 1 min'],
    [3599, 'Actualizado hace 59 min'],
    [7200, 'Actualizado hace 2 h'],
    [-3, 'Actualizado hace 0 s'],
  ])('says %s seconds of age as «%s»', (age, text) => {
    expect(updatedText(age)).toBe(text);
  });
});
