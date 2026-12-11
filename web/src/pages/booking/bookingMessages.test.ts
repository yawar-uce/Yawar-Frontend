import type { AppointmentFailure } from '@yawar/shared';
import { describe, expect, it } from 'vitest';
import { failureView, refreshNotice, type FailureAction } from './bookingFailures';
import { bookedText, eligibleFromText, slotButtonName, slotWhen } from './bookingMessages';

describe('slotWhen and slotButtonName', () => {
  it('says the Ecuador day and hour of the slot', () => {
    expect(slotWhen('2026-12-14T13:00:00Z')).toBe('el lunes 14 de diciembre a las 08:00');
  });

  it('keeps the Ecuador day of an evening slot that is already the next day in UTC', () => {
    expect(slotWhen('2026-12-19T00:30:00Z')).toBe('el viernes 18 de diciembre a las 19:30');
  });

  it('names a slot button with the verb, the day, the hour and the places left', () => {
    expect(slotButtonName('Reservar', { startsAt: '2026-12-14T13:00:00Z', free: 3 })).toBe('Reservar el lunes 14 de diciembre a las 08:00, 3 cupos');
    expect(slotButtonName('Reservar', { startsAt: '2026-12-14T13:30:00Z', free: 1 })).toBe('Reservar el lunes 14 de diciembre a las 08:30, 1 cupo');
  });
});

describe('eligibleFromText', () => {
  it('writes the long date of a local date', () => {
    expect(eligibleFromText('2027-03-04')).toBe('Puedes donar desde el 4 de marzo de 2027.');
  });

  it('never moves the day: the first of January stays the first of January', () => {
    expect(eligibleFromText('2027-01-01')).toBe('Puedes donar desde el 1 de enero de 2027.');
    expect(eligibleFromText('2026-12-31')).toBe('Puedes donar desde el 31 de diciembre de 2026.');
  });
});

describe('failureView', () => {
  it.each<[AppointmentFailure, FailureAction, RegExp]>([
    [{ kind: 'slot-full' }, 'refresh', /^Ese cupo ya no está disponible\./],
    [{ kind: 'already-booked' }, 'my-appointments', /Ya tienes una cita activa/],
    [{ kind: 'not-eligible', nextEligibleDate: '2027-03-04' }, 'close', /^Puedes donar desde el 4 de marzo de 2027\.$/],
    [{ kind: 'not-eligible' }, 'close', /intervalo entre donaciones/],
    [{ kind: 'donor-not-ready' }, 'retry', /preparando tu cuenta/],
    [{ kind: 'busy' }, 'retry', /ocupado/],
    [{ kind: 'unreachable' }, 'retry', /no se reservará dos veces/],
    [{ kind: 'unavailable', status: 502 }, 'retry', /no se reservará dos veces/],
    [{ kind: 'too-many-requests' }, 'retry', /demasiadas solicitudes/],
    [{ kind: 'point-closed' }, 'refresh', /ya no recibe citas/],
    [{ kind: 'slot-in-the-past' }, 'refresh', /ya empezó/],
    [{ kind: 'slot-not-found' }, 'refresh', /ya no existe/],
    [{ kind: 'idempotency-key-reused' }, 'refresh', /Elige el horario de nuevo/],
    [{ kind: 'session-expired' }, 'sign-in', /sesión expiró/],
    [{ kind: 'forbidden' }, 'close', /no puede reservar/],
    [{ kind: 'invalid-request' }, 'close', /No pudimos reservar tu cita/],
    [{ kind: 'unknown', status: 418 }, 'close', /No pudimos reservar tu cita/],
  ])('says %j with the way on %s', (failure, action, text) => {
    const view = failureView(failure);

    expect(view.action).toBe(action);
    expect(view.text).toMatch(text);
  });

  it('never repeats the technical text of a problem and never gives clinical advice', () => {
    const kinds: AppointmentFailure[] = [{ kind: 'not-eligible' }, { kind: 'slot-full' }, { kind: 'unknown', status: 500 }];

    for (const failure of kinds) expect(failureView(failure).text).not.toMatch(/hemoglobina|medic|salud|HTTP|\b[45]\d\d\b/i);
  });

  it('tells, on a lost answer, that the reservation may exist and that repeating is safe', () => {
    expect(failureView({ kind: 'unreachable' }).text).toBe(
      'No recibimos respuesta, así que no sabemos si tu cita quedó reservada. Si reintentas, usamos la misma solicitud: no se reservará dos veces.',
    );
  });
});

describe('refreshNotice and bookedText', () => {
  it('names the point after a slot-full', () => {
    expect(refreshNotice({ kind: 'slot-full' }, 'Cruz Roja Quito')).toBe('Ese cupo ya no está disponible. Actualizamos los horarios de Cruz Roja Quito: elige otro.');
  });

  it('says a point that closed no longer takes appointments', () => {
    expect(refreshNotice({ kind: 'point-closed' }, 'Cruz Roja Quito')).toBe('Cruz Roja Quito ya no recibe citas. Actualizamos la lista de puntos.');
  });

  it('asks for another slot for the other reasons to refresh', () => {
    expect(refreshNotice({ kind: 'slot-in-the-past' }, 'Cruz Roja Quito')).toBe('Actualizamos los horarios de Cruz Roja Quito: elige otro.');
  });

  it('says where and when the appointment is, in Ecuador time', () => {
    expect(bookedText('Cruz Roja Quito', '2026-12-14T13:00:00Z')).toBe(
      'Tu cita quedó reservada en Cruz Roja Quito el lunes 14 de diciembre a las 08:00 (hora de Ecuador).',
    );
  });
});
