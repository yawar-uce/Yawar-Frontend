import { ApiError } from '@yawar/shared';
import { appointmentReference, referencesOf } from '@yawar/shared/appointmentReference';
import { INTAKE_BOOKED, INTAKE_COMPLETED, INTAKE_NO_SHOW, INTAKE_PAGE_FIRST, INTAKE_PAGE_LAST } from '@yawar/shared/testing/intake';
import { describe, expect, it } from 'vitest';
import {
  canRetryList,
  dayHeading,
  DAY_KEYS,
  DAY_LABEL,
  flagsOf,
  hourLabel,
  intakeLinesOf,
  intakeListErrorMessage,
  intakePointsErrorMessage,
  lineIsToday,
  markRecorded,
  pointOptionLabel,
  recordAvailability,
  resultSummary,
  STATUS_LABEL,
} from './intakeView';

describe('flagsOf', () => {
  it('flags a booked line with an incomplete profile and one that cannot donate today, each with its words', () => {
    expect(flagsOf({ status: 'BOOKED', profileComplete: true, eligibleToday: true })).toEqual([]);
    expect(flagsOf({ status: 'BOOKED', profileComplete: false, eligibleToday: true })).toEqual(['profile-incomplete']);
    expect(flagsOf({ status: 'BOOKED', profileComplete: true, eligibleToday: false })).toEqual(['not-eligible-today']);
    expect(flagsOf({ status: 'BOOKED', profileComplete: false, eligibleToday: false })).toEqual(['profile-incomplete', 'not-eligible-today']);
  });

  it('flags nothing on a closed line: a donor who has just donated is not eligible any more, and that is no warning', () => {
    expect(flagsOf({ status: 'COMPLETED', profileComplete: true, eligibleToday: false })).toEqual([]);
    expect(flagsOf({ status: 'NO_SHOW', profileComplete: false, eligibleToday: false })).toEqual([]);
  });
});

describe('the codes of the lines of a day', () => {
  it('tells apart the lines of the fixtures', () => {
    const lines = [...INTAKE_PAGE_FIRST.items, ...INTAKE_PAGE_LAST.items];

    expect(new Set([...referencesOf(lines.map((line) => line.appointmentId)).values()]).size).toBe(lines.length);
  });

  it('is the same code a donor reads in «Mis citas»', () => {
    const [line] = INTAKE_PAGE_FIRST.items;

    expect(referencesOf([line.appointmentId]).get(line.appointmentId)).toBe(appointmentReference(line.appointmentId));
  });
});

describe('intakePointsErrorMessage', () => {
  const failure = (status: number) => new ApiError(status);

  it('says the account has no permission for a 403, and branches on the status, not on the text', () => {
    expect(intakePointsErrorMessage(failure(403))).toContain('no tiene permiso');
  });

  it('uses the words of the donor points for the rest', () => {
    expect(intakePointsErrorMessage(failure(401))).toBe('Tu sesión expiró. Vuelve a ingresar.');
    expect(intakePointsErrorMessage(failure(500))).toContain('No pudimos cargar los puntos');
  });
});

describe('hourLabel', () => {
  it('shows the Ecuador hour of the UTC instant', () => {
    expect(hourLabel({ startsAt: '2026-12-14T13:00:00Z' })).toBe('08:00');
    expect(hourLabel({ startsAt: '2026-12-15T00:30:00Z' })).toBe('19:30');
  });
});

describe('intakeLinesOf', () => {
  it('joins the pages in order and lists a repeated line once', () => {
    const repeated = { items: [INTAKE_BOOKED, INTAKE_COMPLETED] };

    expect(intakeLinesOf([INTAKE_PAGE_FIRST, repeated]).map((line) => line.appointmentId)).toEqual([
      INTAKE_PAGE_FIRST.items[0].appointmentId,
      INTAKE_PAGE_FIRST.items[1].appointmentId,
      INTAKE_COMPLETED.appointmentId,
    ]);
    expect(intakeLinesOf([])).toEqual([]);
  });
});

describe('labels', () => {
  it('words the three days and the three statuses', () => {
    expect(DAY_KEYS.map((key) => DAY_LABEL[key])).toEqual(['Ayer', 'Hoy', 'Mañana']);
    expect(STATUS_LABEL).toEqual({ BOOKED: 'Reservada', COMPLETED: 'Donación registrada', NO_SHOW: 'No asistió' });
    expect(INTAKE_NO_SHOW.status).toBe('NO_SHOW');
  });

  it('titles the list with the local date, and counts the lines for the live region', () => {
    expect(dayHeading('2026-12-14')).toBe('Citas del 14 de diciembre de 2026');
    expect(resultSummary(0, 'today')).toBe('No hay citas para hoy.');
    expect(resultSummary(1, 'yesterday')).toBe('1 cita para ayer.');
    expect(resultSummary(3, 'tomorrow')).toBe('3 citas para mañana.');
    expect(resultSummary(20, 'today', true)).toBe('20 citas para hoy; hay más por cargar.');
  });

  it('adds the address to a point only when another one has the same name', () => {
    const points = [
      { id: 'a', name: 'Cruz Roja', address: 'Quito' },
      { id: 'b', name: 'Cruz Roja', address: 'Cuenca' },
      { id: 'c', name: 'Hospital', address: 'Quito' },
    ];

    expect(pointOptionLabel(points[0], points)).toBe('Cruz Roja (Quito)');
    expect(pointOptionLabel(points[1], points)).toBe('Cruz Roja (Cuenca)');
    expect(pointOptionLabel(points[2], points)).toBe('Hospital');
  });
});

describe('lineIsToday', () => {
  const line = { startsAt: '2026-12-14T13:00:00Z' }; // 08:00 of Monday 14 December in Ecuador

  it('compares the Ecuador day of the line with the Ecuador day of now, whatever day is selected on the screen', () => {
    expect(lineIsToday(line, '2026-12-14T15:00:00Z')).toBe(true);
    expect(lineIsToday(line, new Date('2026-12-15T15:00:00Z'))).toBe(false);
    expect(lineIsToday(line, '2026-12-13T15:00:00Z')).toBe(false);
  });

  it('counts the day in Ecuador, not in UTC: 22:00 there is already the next day in UTC', () => {
    expect(lineIsToday({ startsAt: '2026-12-14T23:30:00Z' }, '2026-12-15T02:00:00Z')).toBe(true);
    expect(lineIsToday({ startsAt: '2026-12-15T01:00:00Z' }, '2026-12-14T15:00:00Z')).toBe(true);
  });

  it('turns false at the midnight of Ecuador (05:00 UTC), not a second before', () => {
    expect(lineIsToday(line, '2026-12-15T04:59:59Z')).toBe(true);
    expect(lineIsToday(line, '2026-12-15T05:00:00Z')).toBe(false);
  });
});

describe('recordAvailability', () => {
  const booked = { status: 'BOOKED', profileComplete: true, eligibleToday: true } as const;

  it('offers the button for a booked line of today whose service flags are clear', () => {
    expect(recordAvailability(booked, true)).toEqual({ kind: 'available' });
  });

  it('offers nothing for a line that is already closed, on any day', () => {
    for (const status of ['COMPLETED', 'NO_SHOW'] as const) {
      expect(recordAvailability({ ...booked, status }, true)).toEqual({ kind: 'none' });
      expect(recordAvailability({ ...booked, status }, false)).toEqual({ kind: 'none' });
    }
  });

  it('says the donation is recorded on the day of the appointment for a booked line of yesterday or tomorrow', () => {
    expect(recordAvailability(booked, false)).toEqual({ kind: 'other-day', text: 'La donación se registra el día de la cita.' });
    expect(recordAvailability({ ...booked, profileComplete: false }, false).kind).toBe('other-day');
  });

  it('says why a flagged line has no button, instead of a disabled one', () => {
    expect(recordAvailability({ ...booked, profileComplete: false }, true)).toEqual({
      kind: 'blocked',
      text: 'No se puede registrar la donación. El donante debe completar su perfil en Yawar («Mi perfil»).',
    });
    expect(recordAvailability({ ...booked, eligibleToday: false }, true)).toEqual({
      kind: 'blocked',
      text: 'No se puede registrar la donación. El donante todavía no cumple el intervalo entre donaciones.',
    });
    expect(recordAvailability({ ...booked, profileComplete: false, eligibleToday: false }, true).kind).toBe('blocked');
  });
});

describe('markRecorded', () => {
  const cache = {
    pages: [
      { status: 200, data: INTAKE_PAGE_FIRST },
      { status: 200, data: INTAKE_PAGE_LAST },
    ],
    pageParams: [0, 1],
  };

  it('completes the line and gives it its donation, in whatever page it is', () => {
    const next = markRecorded(cache, INTAKE_BOOKED.appointmentId, 'e1000000-0000-4000-8000-000000000099');

    expect(next.pages[0].data.items[0]).toMatchObject({ appointmentId: INTAKE_BOOKED.appointmentId, status: 'COMPLETED', donationId: 'e1000000-0000-4000-8000-000000000099' });
    expect(next.pageParams).toEqual([0, 1]);
  });

  it('leaves every other line, and the pages without the line, as the same objects', () => {
    const next = markRecorded(cache, INTAKE_BOOKED.appointmentId, 'e1000000-0000-4000-8000-000000000099');

    expect(next.pages[0].data.items[1]).toBe(INTAKE_PAGE_FIRST.items[1]);
    expect(next.pages[1]).toBe(cache.pages[1]);
    expect(INTAKE_BOOKED.status).toBe('BOOKED');
  });

  it('changes nothing for an appointment that is not in the cache', () => {
    const next = markRecorded(cache, 'unknown', 'e1000000-0000-4000-8000-000000000099');

    expect(next.pages).toEqual(cache.pages);
  });
});

describe('intakeListErrorMessage', () => {
  it.each([
    [{ kind: 'session-expired' }, 'Tu sesión expiró. Vuelve a ingresar.'],
    [{ kind: 'forbidden' }, 'Tu cuenta no tiene permiso para ver las citas del día: solo lo hace el personal de reclutamiento.'],
    [{ kind: 'point-not-found' }, 'Ese punto ya no existe o no está disponible. Elige otro punto.'],
    [{ kind: 'invalid-date' }, 'Esa fecha ya no se puede consultar: solo están ayer, hoy y mañana. Actualiza los días e inténtalo de nuevo.'],
    [{ kind: 'too-many-requests' }, 'Hiciste demasiadas solicitudes. Espera un minuto e inténtalo de nuevo.'],
    [{ kind: 'busy' }, 'El servicio está ocupado. Inténtalo de nuevo en unos segundos.'],
    [{ kind: 'unreachable' }, 'No pudimos cargar las citas. El servicio no está disponible en este momento.'],
    [{ kind: 'unavailable', status: 502 }, 'No pudimos cargar las citas. El servicio no está disponible en este momento.'],
  ] as const)('says %j in Spanish', (failure, text) => {
    expect(intakeListErrorMessage(failure)).toBe(text);
  });

  it('offers to repeat only what may pass by repeating', () => {
    expect(canRetryList({ kind: 'unreachable' })).toBe(true);
    expect(canRetryList({ kind: 'busy' })).toBe(true);
    expect(canRetryList({ kind: 'invalid-date' })).toBe(true);
    expect(canRetryList({ kind: 'forbidden' })).toBe(false);
    expect(canRetryList({ kind: 'point-not-found' })).toBe(false);
    expect(canRetryList({ kind: 'session-expired' })).toBe(false);
  });
});
