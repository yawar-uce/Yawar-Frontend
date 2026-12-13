import type { AppointmentFailure } from '@yawar/shared';
import { describe, expect, it } from 'vitest';
import { canChange, canReschedule } from './appointmentActions';
import { cancelFailureView, cancelledText, rescheduledText, rescheduleFailureView, type ChangeAction } from './changeFailures';

const NOW = Date.parse('2026-12-13T15:00:00Z');
const BOOKED = { status: 'BOOKED', startsAt: '2026-12-14T13:00:00Z', etag: '"0"' } as const;

describe('canChange and canReschedule', () => {
  it('offers both actions on a booked appointment that has not started', () => {
    expect(canChange(BOOKED, NOW)).toBe(true);
    expect(canReschedule(BOOKED, NOW)).toBe(true);
  });

  it('offers neither once the slot has started, at the very second included', () => {
    expect(canChange(BOOKED, Date.parse(BOOKED.startsAt))).toBe(false);
    expect(canChange(BOOKED, Date.parse(BOOKED.startsAt) + 1)).toBe(false);
    expect(canReschedule(BOOKED, Date.parse(BOOKED.startsAt) + 1)).toBe(false);
  });

  it.each(['CANCELLED', 'COMPLETED', 'NO_SHOW'] as const)('offers neither on a %s appointment', (status) => {
    expect(canChange({ ...BOOKED, status }, NOW)).toBe(false);
    expect(canReschedule({ ...BOOKED, status }, NOW)).toBe(false);
  });

  it('lets the donor only cancel when the list item has no version to send in If-Match', () => {
    expect(canChange({ status: 'BOOKED', startsAt: BOOKED.startsAt }, NOW)).toBe(true);
    expect(canReschedule({ status: 'BOOKED', startsAt: BOOKED.startsAt }, NOW)).toBe(false);
    expect(canReschedule({ ...BOOKED, etag: '' }, NOW)).toBe(false);
  });
});

describe('cancelFailureView', () => {
  it.each<[AppointmentFailure, ChangeAction, RegExp]>([
    [{ kind: 'appointment-not-bookable-state' }, 'refresh', /ya no está reservada/],
    [{ kind: 'slot-in-the-past' }, 'refresh', /^Esta cita ya empezó, por eso no se puede cancelar\./],
    [{ kind: 'appointment-not-found' }, 'refresh', /No encontramos esta cita/],
    [{ kind: 'busy' }, 'retry', /tu cita no cambió/],
    [{ kind: 'unreachable' }, 'retry', /no sabemos si ya se aplicó/],
    [{ kind: 'unavailable', status: 502 }, 'retry', /sin riesgo/],
    [{ kind: 'too-many-requests' }, 'retry', /demasiadas solicitudes/],
    [{ kind: 'session-expired' }, 'sign-in', /sesión expiró/],
    [{ kind: 'forbidden' }, 'close', /no puede cambiar citas/],
    [{ kind: 'unknown', status: 418 }, 'close', /No pudimos cancelar tu cita/],
  ])('says %j and offers %s', (failure, action, text) => {
    const view = cancelFailureView(failure);

    expect(view.action).toBe(action);
    expect(view.text).toMatch(text);
  });
});

describe('rescheduleFailureView', () => {
  it.each<[AppointmentFailure, ChangeAction, RegExp]>([
    [{ kind: 'slot-full' }, 'pick', /^Ese cupo ya no está disponible\./],
    [{ kind: 'already-booked' }, 'pick', /Ya tienes una cita para ese día/],
    [{ kind: 'point-closed' }, 'pick', /ya no recibe citas/],
    [{ kind: 'slot-in-the-past' }, 'pick', /ya no está disponible/],
    [{ kind: 'slot-not-found' }, 'pick', /ya no está disponible/],
    [{ kind: 'not-eligible', nextEligibleDate: '2027-03-04' }, 'pick', /^Puedes donar desde el 4 de marzo de 2027\. Elige un horario desde ese día\.$/],
    [{ kind: 'not-eligible' }, 'pick', /intervalo entre donaciones\. Elige una fecha posterior\.$/],
    [{ kind: 'stale-appointment' }, 'reload', /cambió desde otro dispositivo/],
    [{ kind: 'appointment-not-bookable-state' }, 'refresh', /ya no se puede reprogramar/],
    [{ kind: 'appointment-not-found' }, 'refresh', /No encontramos esta cita/],
    [{ kind: 'busy' }, 'retry', /tu cita no cambió/],
    [{ kind: 'unreachable' }, 'retry', /no sabemos si ya se aplicó/],
    [{ kind: 'session-expired' }, 'sign-in', /sesión expiró/],
    [{ kind: 'if-match-required' }, 'close', /No pudimos reprogramar tu cita/],
  ])('says %j and offers %s', (failure, action, text) => {
    const view = rescheduleFailureView(failure);

    expect(view.action).toBe(action);
    expect(view.text).toMatch(text);
  });

  it('never moves the day of the next eligible date', () => {
    expect(rescheduleFailureView({ kind: 'not-eligible', nextEligibleDate: '2027-01-01' }).text).toBe(
      'Puedes donar desde el 1 de enero de 2027. Elige un horario desde ese día.',
    );
  });

  it('asks for another slot only where the dialog can offer one: every "pick" text tells the donor to choose', () => {
    const kinds: AppointmentFailure[] = [
      { kind: 'slot-full' },
      { kind: 'already-booked' },
      { kind: 'point-closed' },
      { kind: 'slot-in-the-past' },
      { kind: 'not-eligible' },
      { kind: 'not-eligible', nextEligibleDate: '2027-03-04' },
    ];

    for (const failure of kinds) {
      const view = rescheduleFailureView(failure);
      expect(view.action, failure.kind).toBe('pick');
      expect(view.text, failure.kind).toMatch(/Elige /);
    }
  });
});

describe('cancelledText and rescheduledText', () => {
  it('says what was cancelled in Ecuador time and that the place is free', () => {
    expect(cancelledText({ pointName: 'Cruz Roja Quito', startsAt: '2026-12-14T13:00:00Z' })).toBe(
      'Cancelaste tu cita en Cruz Roja Quito el lunes 14 de diciembre a las 08:00 (hora de Ecuador). El cupo quedó libre.',
    );
  });

  it('says the new day and hour in Ecuador time, also late in the evening', () => {
    expect(rescheduledText('Cruz Roja Quito', '2026-12-19T00:30:00Z')).toBe(
      'Tu cita se reprogramó para Cruz Roja Quito el viernes 18 de diciembre a las 19:30 (hora de Ecuador).',
    );
  });
});
