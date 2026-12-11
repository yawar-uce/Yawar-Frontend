import { ApiError } from '@yawar/shared';
import { POINT_FIXED, POINT_SECOND_PAGE, POINT_TEMPORARY } from '@yawar/shared/testing';
import { describe, expect, it } from 'vitest';
import {
  capitalizeFirst,
  directionsUrl,
  MAX_RETRY_DELAY_SECONDS,
  oldestDataAge,
  pointsErrorMessage,
  pointsOf,
  POINTS_STALE_TIME_MS,
  retryDelayMs,
  seatsLabel,
  validityLabel,
} from './pointsView';

describe('seatsLabel', () => {
  it.each([
    [3, '3 cupos'],
    [2, '2 cupos'],
    [1, '1 cupo'],
    [0, 'Sin cupos'],
    [-1, 'Sin cupos'],
  ])('writes %i as "%s"', (free, label) => {
    expect(seatsLabel(free)).toBe(label);
  });
});

describe('validityLabel', () => {
  it('gives the start and end of a temporary point', () => {
    expect(validityLabel(POINT_TEMPORARY)).toBe('Del 14 de diciembre de 2026 al 18 de diciembre de 2026');
  });

  it('says nothing for a fixed point, even if the API sent dates', () => {
    expect(validityLabel(POINT_FIXED)).toBeUndefined();
    expect(validityLabel({ type: 'FIXED', validFrom: '2026-12-14', validTo: '2026-12-18' })).toBeUndefined();
  });

  it('copes with a temporary point that has only one date, or none', () => {
    expect(validityLabel({ type: 'TEMPORARY', validTo: '2026-12-18' })).toBe('Hasta el 18 de diciembre de 2026');
    expect(validityLabel({ type: 'TEMPORARY', validFrom: '2026-12-14', validTo: null })).toBe('Desde el 14 de diciembre de 2026');
    expect(validityLabel({ type: 'TEMPORARY' })).toBeUndefined();
  });
});

describe('directionsUrl', () => {
  it('is a plain https link to OpenStreetMap with the coordinates', () => {
    expect(directionsUrl(-0.2102, -78.5043)).toBe(
      'https://www.openstreetmap.org/?mlat=-0.2102&mlon=-78.5043#map=17/-0.2102/-78.5043',
    );
  });

  it.each([
    [Number.NaN, 0],
    [0, Number.POSITIVE_INFINITY],
    [91, 0],
    [0, -181],
  ])('gives no link for the coordinates (%s, %s)', (lat, lon) => {
    expect(directionsUrl(lat, lon)).toBeUndefined();
  });
});

describe('pointsOf', () => {
  it('joins the pages in order and lists a repeated point once', () => {
    const points = pointsOf([{ items: [POINT_FIXED, POINT_TEMPORARY] }, { items: [POINT_TEMPORARY, POINT_SECOND_PAGE] }]);

    expect(points.map((point) => point.name)).toEqual([POINT_FIXED.name, POINT_TEMPORARY.name, POINT_SECOND_PAGE.name]);
  });

  it('gives nothing for no pages', () => {
    expect(pointsOf([])).toEqual([]);
  });
});

describe('oldestDataAge', () => {
  it('is the largest age, ignoring pages served fresh', () => {
    expect(oldestDataAge([undefined, 12, 40, undefined])).toBe(40);
  });

  it('is undefined when no page is degraded or the header was not a number', () => {
    expect(oldestDataAge([undefined, undefined])).toBeUndefined();
    expect(oldestDataAge([Number.NaN])).toBeUndefined();
    expect(oldestDataAge([])).toBeUndefined();
  });
});

describe('pointsErrorMessage', () => {
  const problem = (status: number, code?: string) =>
    new ApiError(status, code ? { type: `https://yawar.ec/problems/${code}` } : undefined);

  it('asks for a new sign-in on 401', () => {
    expect(pointsErrorMessage(problem(401))).toBe('Tu sesión expiró. Vuelve a ingresar.');
  });

  it('asks to wait on 429', () => {
    expect(pointsErrorMessage(problem(429))).toContain('demasiadas solicitudes');
  });

  it('branches on the problem code: busy-try-again is "ocupado", whatever its text says', () => {
    expect(pointsErrorMessage(problem(503, 'busy-try-again'))).toContain('ocupado');
    expect(pointsErrorMessage(new ApiError(503, { title: 'busy-try-again' }))).toContain('no está disponible');
  });

  it('is generic for an unreachable gateway and for anything unknown', () => {
    expect(pointsErrorMessage(new ApiError(0))).toContain('no está disponible');
    expect(pointsErrorMessage(problem(500, 'something-new'))).toContain('no está disponible');
    expect(pointsErrorMessage(new Error('boom'))).toContain('no está disponible');
  });
});

describe('retryDelayMs', () => {
  it('waits what Retry-After says', () => {
    expect(retryDelayMs(0, new ApiError(503, { type: 'https://yawar.ec/problems/busy-try-again' }, 3))).toBe(3000);
    expect(retryDelayMs(1, new ApiError(503, undefined, 0))).toBe(0);
  });

  it('never waits more than the cap, however long the gateway asks', () => {
    expect(MAX_RETRY_DELAY_SECONDS).toBe(10);
    expect(retryDelayMs(0, new ApiError(503, undefined, 10))).toBe(10_000);
    expect(retryDelayMs(0, new ApiError(503, undefined, 120))).toBe(10_000);
  });

  it('doubles from one second, up to 30 s, when there is no Retry-After', () => {
    expect(retryDelayMs(0, new ApiError(503))).toBe(1000);
    expect(retryDelayMs(1, new ApiError(0))).toBe(2000);
    expect(retryDelayMs(2, new TypeError('offline'))).toBe(4000);
    expect(retryDelayMs(9, new ApiError(503))).toBe(30_000);
  });
});

describe('POINTS_STALE_TIME_MS', () => {
  it('is 30 seconds', () => {
    expect(POINTS_STALE_TIME_MS).toBe(30_000);
  });
});

describe('capitalizeFirst', () => {
  it.each([
    ['lunes 14 de diciembre', 'Lunes 14 de diciembre'],
    ['lunes a jueves', 'Lunes a jueves'],
    ['sábado y domingo', 'Sábado y domingo'],
    ['miércoles', 'Miércoles'],
    ['Viernes', 'Viernes'],
    ['', ''],
  ])('writes "%s" as "%s"', (text, expected) => {
    expect(capitalizeFirst(text)).toBe(expected);
  });
});
