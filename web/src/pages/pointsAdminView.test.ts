import { ApiError } from '@yawar/shared';
import { POINT_CLOSED, POINT_FIXED, POINT_TEMPORARY } from '@yawar/shared/testing';
import { describe, expect, it } from 'vitest';
import {
  CLOSE_DIALOG_TITLE,
  closeDescription,
  closeFailureMessage,
  CLOSED_NOT_LISTED,
  editPointPath,
  NEW_POINT_PATH,
  NOTICE_TEXT,
  noticeOf,
  scheduleLines,
  STAFF_POINTS_PATH,
  staffPointsErrorMessage,
  validitySummary,
} from './pointsAdminView';

describe('the routes', () => {
  it('names the list, the new point and the edit of a point, with the id encoded', () => {
    expect(STAFF_POINTS_PATH).toBe('/staff/points');
    expect(NEW_POINT_PATH).toBe('/staff/points/new');
    expect(editPointPath('abc')).toBe('/staff/points/abc/edit');
    expect(editPointPath('../x')).toBe('/staff/points/..%2Fx/edit');
  });
});

describe('the words of the screen', () => {
  it('says closed points and drives that have ended are not listed', () => {
    expect(CLOSED_NOT_LISTED).toBe('Los puntos cerrados y las jornadas que ya terminaron no aparecen en esta lista.');
  });

  it('has a notice text for each notice', () => {
    expect(Object.keys(NOTICE_TEXT).sort()).toEqual(['closed', 'created', 'updated']);
    for (const text of Object.values(NOTICE_TEXT)) expect(text).toMatch(/\.$/);
  });
});

describe('noticeOf', () => {
  it.each(['created', 'updated', 'closed'] as const)('reads %s from the router state', (notice) => {
    expect(noticeOf({ notice })).toBe(notice);
  });

  it.each([null, undefined, {}, { notice: 'deleted' }, { notice: 3 }, 'created'])('ignores %j', (state) => {
    expect(noticeOf(state)).toBeUndefined();
  });
});

describe('validitySummary', () => {
  it('says a fixed point is permanent, even if it carries dates', () => {
    expect(validitySummary(POINT_FIXED)).toBe('Permanente');
    expect(validitySummary({ type: 'FIXED', validFrom: '2026-12-14', validTo: '2026-12-18' })).toBe('Permanente');
  });

  it('gives the dates of a temporary point, or says there are none', () => {
    expect(validitySummary(POINT_TEMPORARY)).toBe('Del 14 de diciembre de 2026 al 18 de diciembre de 2026');
    expect(validitySummary({ type: 'TEMPORARY', validFrom: null, validTo: null })).toBe('Sin fechas');
  });
});

describe('scheduleLines', () => {
  it('writes one line per group of days, with a capital, in week order', () => {
    expect(scheduleLines(POINT_FIXED)).toEqual([
      'Lunes a jueves: 08:00 a 12:00',
      'Viernes: 08:00 a 12:00, 14:00 a 20:00',
      'Sábado: 09:00 a 13:00',
    ]);
  });

  it('is empty for a point without schedule', () => {
    expect(scheduleLines({ schedules: [] })).toEqual([]);
    expect(scheduleLines(POINT_CLOSED)).toEqual(['Martes: 08:00 a 12:00']);
  });
});

describe('staffPointsErrorMessage', () => {
  it('tells a 403 apart and leaves the rest to the points messages', () => {
    expect(staffPointsErrorMessage(new ApiError(403))).toBe('Tu cuenta no tiene permiso para gestionar puntos de donación.');
    expect(staffPointsErrorMessage(new ApiError(401))).toBe('Tu sesión expiró. Vuelve a ingresar.');
    expect(staffPointsErrorMessage(new ApiError(0))).toContain('El servicio no está disponible');
  });
});

describe('closing', () => {
  it('names the point, says the booked appointments are cancelled and seen in «Mis citas», and promises no message', () => {
    expect(CLOSE_DIALOG_TITLE).toBe('¿Cerrar este punto?');
    const text = closeDescription('Cruz Roja Quito');

    expect(text).toContain('«Cruz Roja Quito»');
    expect(text).toContain('Es definitivo');
    expect(text).toContain('ya no se ofrece a los donantes');
    expect(text).toContain('no se puede editar ni volver a abrir');
    expect(text).toContain('Las citas ya reservadas en este punto se cancelarán');
    expect(text).toContain('cada donante lo verá en «Mis citas»');
    // There is no notifications service yet: no message, notice or e-mail is promised.
    expect(text).not.toMatch(/notific|mensaje|aviso|correo|avisar|respet/i);
  });

  it.each([
    [{ status: 412, code: 'stale-point' }, 'Otra persona modificó este punto mientras lo cerrabas.'],
    [{ status: 409, code: 'concurrent-change' }, 'No se cerró nada: vuelve a intentarlo.'],
    [{ status: 400, code: 'invalid-request' }, 'No se pudo cerrar: el punto tiene datos que el servidor no acepta. Edítalo y vuelve a intentarlo.'],
    [{ status: 422, code: 'invalid-point' }, 'No se pudo cerrar: el punto tiene datos que el servidor no acepta. Edítalo y vuelve a intentarlo.'],
    [{ status: 404, code: 'point-not-found' }, 'Este punto ya no existe.'],
    [{ status: 403 }, 'no tiene permiso para cerrar puntos'],
    [{ status: 401 }, 'Tu sesión expiró.'],
    [{ status: 429 }, 'demasiadas solicitudes'],
    [{ status: 503 }, 'No pudimos cerrar el punto.'],
    [{ status: 0 }, 'No pudimos cerrar el punto.'],
    [{ status: 409, code: 'other' }, 'No pudimos cerrar el punto.'],
  ])('words %j', (problem, text) => {
    expect(closeFailureMessage(problem)).toContain(text);
  });
});
