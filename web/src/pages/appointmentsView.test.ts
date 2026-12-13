import { ApiError } from '@yawar/shared';
import {
  APPOINTMENT_BOOKED,
  APPOINTMENT_BOOKED_SOUTH,
  APPOINTMENT_CANCELLED_BY_DONOR,
  APPOINTMENT_CANCELLED_POINT_CLOSED,
  APPOINTMENT_CANCELLED_RESCHEDULED,
  APPOINTMENT_COMPLETED,
  APPOINTMENT_NO_SHOW,
  APPOINTMENTS_PAGE_FIRST,
  APPOINTMENTS_PAGE_LAST,
  PROBLEM_APPOINTMENT_BUSY,
} from '@yawar/shared/testing/booking';
import { describe, expect, it } from 'vitest';
import {
  appointmentsErrorMessage,
  appointmentsOf,
  APPOINTMENTS_QUERY_KEY,
  groupAppointments,
  isUpcoming,
  statusLabel,
  whenLabel,
} from './appointmentsView';

/** Sunday 13 December 2026, 10:00 in Ecuador: the 14th, 08:00 slots are in the future. */
const BEFORE = Date.parse('2026-12-13T15:00:00Z');
/** Monday 14 December 2026, 10:00 in Ecuador: the 08:00 slot has started. */
const AFTER = Date.parse('2026-12-14T15:00:00Z');

describe('isUpcoming', () => {
  it('is true for a BOOKED appointment whose slot has not started', () => {
    expect(isUpcoming(APPOINTMENT_BOOKED, BEFORE)).toBe(true);
  });

  it('is false once the slot has started, and at the very instant it starts', () => {
    expect(isUpcoming(APPOINTMENT_BOOKED, AFTER)).toBe(false);
    expect(isUpcoming(APPOINTMENT_BOOKED, Date.parse(APPOINTMENT_BOOKED.startsAt))).toBe(false);
  });

  it.each([APPOINTMENT_CANCELLED_BY_DONOR, APPOINTMENT_COMPLETED, APPOINTMENT_NO_SHOW])('is false for a %#th appointment that is not BOOKED, whatever its date', (item) => {
    expect(isUpcoming({ ...item, startsAt: '2030-01-01T13:00:00Z' }, BEFORE)).toBe(false);
  });
});

describe('groupAppointments', () => {
  it('puts the BOOKED future ones first, the soonest first, and the rest in the order the API gave', () => {
    const later = { ...APPOINTMENT_BOOKED_SOUTH, startsAt: '2026-12-19T13:00:00Z' };
    const items = [later, APPOINTMENT_CANCELLED_BY_DONOR, APPOINTMENT_BOOKED, APPOINTMENT_COMPLETED];

    const { upcoming, history } = groupAppointments(items, BEFORE);

    expect(upcoming.map((item) => item.id)).toEqual([APPOINTMENT_BOOKED.id, later.id]);
    expect(history.map((item) => item.id)).toEqual([APPOINTMENT_CANCELLED_BY_DONOR.id, APPOINTMENT_COMPLETED.id]);
  });

  it('moves a BOOKED appointment whose slot has started to the history', () => {
    const { upcoming, history } = groupAppointments([APPOINTMENT_BOOKED], AFTER);

    expect(upcoming).toEqual([]);
    expect(history).toEqual([APPOINTMENT_BOOKED]);
  });

  it('does not change the list it is given', () => {
    const items = [APPOINTMENT_BOOKED_SOUTH, APPOINTMENT_BOOKED];

    groupAppointments(items, BEFORE);

    expect(items.map((item) => item.id)).toEqual([APPOINTMENT_BOOKED_SOUTH.id, APPOINTMENT_BOOKED.id]);
  });
});

describe('appointmentsOf', () => {
  it('joins the pages in order and lists an appointment that moved between pages once', () => {
    const pages = [APPOINTMENTS_PAGE_FIRST, { items: [APPOINTMENT_BOOKED, ...APPOINTMENTS_PAGE_LAST.items] }];

    const ids = appointmentsOf(pages).map((item) => item.id);

    expect(ids).toEqual([...APPOINTMENTS_PAGE_FIRST.items.map((item) => item.id), ...APPOINTMENTS_PAGE_LAST.items.map((item) => item.id)]);
  });
});

describe('statusLabel', () => {
  it.each([
    ['a future BOOKED appointment', APPOINTMENT_BOOKED, BEFORE, 'Reservada'],
    ['a BOOKED appointment whose hour has passed', APPOINTMENT_BOOKED, AFTER, 'Reservada, la hora ya pasó'],
    ['one cancelled by the donor', APPOINTMENT_CANCELLED_BY_DONOR, BEFORE, 'Cancelada por ti'],
    ['one cancelled because the point closed', APPOINTMENT_CANCELLED_POINT_CLOSED, BEFORE, 'Cancelada porque el punto cerró'],
    ['one cancelled by a reschedule', APPOINTMENT_CANCELLED_RESCHEDULED, BEFORE, 'Cancelada por reprogramación'],
    ['a completed one', APPOINTMENT_COMPLETED, BEFORE, 'Completada'],
    ['a no-show, in neutral words', APPOINTMENT_NO_SHOW, BEFORE, 'No asististe'],
  ])('says %s in Spanish', (_label, item, now, expected) => {
    expect(statusLabel(item, now)).toBe(expected);
  });

  it('says just "Cancelada" when the API gives no reason, and never shows a raw value it does not know', () => {
    expect(statusLabel({ ...APPOINTMENT_CANCELLED_BY_DONOR, cancelReason: null }, BEFORE)).toBe('Cancelada');
    expect(statusLabel({ ...APPOINTMENT_CANCELLED_BY_DONOR, cancelReason: undefined }, BEFORE)).toBe('Cancelada');
    expect(statusLabel({ ...APPOINTMENT_CANCELLED_BY_DONOR, cancelReason: 'SYSTEM' as 'DONOR' }, BEFORE)).toBe('Cancelada');
    expect(statusLabel({ ...APPOINTMENT_BOOKED, status: 'PENDING' as 'BOOKED' }, BEFORE)).toBe('Estado desconocido');
  });
});

describe('whenLabel', () => {
  it('gives the Ecuador day, year and hour of the slot', () => {
    expect(whenLabel('2026-12-14T13:00:00Z')).toBe('Lunes 14 de diciembre de 2026 a las 08:00');
  });

  it('keeps the Ecuador day for an evening slot that is already the next day in UTC', () => {
    expect(whenLabel('2026-12-19T00:30:00Z')).toBe('Viernes 18 de diciembre de 2026 a las 19:30');
  });

  it('is the same in any time zone of the device', () => {
    const original = process.env.TZ;
    try {
      for (const zone of ['Asia/Tokyo', 'America/Los_Angeles', 'UTC']) {
        process.env.TZ = zone;
        expect(whenLabel('2026-12-14T13:00:00Z'), zone).toBe('Lunes 14 de diciembre de 2026 a las 08:00');
      }
    } finally {
      process.env.TZ = original;
    }
  });
});

describe('appointmentsErrorMessage', () => {
  it.each([
    [new ApiError(401), 'Tu sesión expiró. Vuelve a ingresar.'],
    [new ApiError(403), 'Tu cuenta no tiene acceso al portal del donante.'],
    [new ApiError(429), 'Hiciste demasiadas solicitudes. Espera un minuto e inténtalo de nuevo.'],
    [new ApiError(503, PROBLEM_APPOINTMENT_BUSY, 2), 'El servicio está ocupado. Inténtalo de nuevo en unos segundos.'],
    [new ApiError(0), 'No pudimos cargar tus citas. El servicio no está disponible en este momento.'],
    [new ApiError(500), 'No pudimos cargar tus citas. El servicio no está disponible en este momento.'],
  ])('answers %#', (error, expected) => {
    expect(appointmentsErrorMessage(error)).toBe(expected);
  });
});

describe('APPOINTMENTS_QUERY_KEY', () => {
  it('is the key that booking, moving and cancelling invalidate', () => {
    expect([...APPOINTMENTS_QUERY_KEY]).toEqual(['appointments', 'me']);
  });
});
