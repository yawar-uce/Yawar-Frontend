import type { IntakeFailure } from '@yawar/shared/intakeFailure';
import { describe, expect, it } from 'vitest';
import { eligibleFromText, failureView, recordedText, refreshNotice } from './recordFailures';

describe('failureView', () => {
  it('shows a donation a colleague already recorded as information, not as an error, and refreshes the list', () => {
    const view = failureView({ kind: 'donation-already-recorded' });

    expect(view.tone).toBe('info');
    expect(view.action).toBe('refresh');
    expect(view.text).toContain('ya estaba registrada');
    expect(view.text).toContain('No se registró dos veces');
  });

  it.each([
    [{ kind: 'appointment-not-bookable-state' }, 'refresh', 'ya no está reservada'],
    [{ kind: 'appointment-not-today' }, 'refresh', 'solo se registra el día de la cita'],
    [{ kind: 'appointment-not-found' }, 'refresh', 'ya no existe'],
    [{ kind: 'profile-incomplete' }, 'close', 'Faltan datos obligatorios del perfil del donante'],
    [{ kind: 'donor-not-ready' }, 'retry', 'todavía no llegaron al sistema'],
    [{ kind: 'busy' }, 'retry', 'El servicio está ocupado'],
    [{ kind: 'unreachable' }, 'retry', 'no sabemos si la donación quedó registrada'],
    [{ kind: 'unavailable', status: 502 }, 'retry', 'no se registrará dos veces'],
    [{ kind: 'too-many-requests' }, 'retry', 'demasiadas solicitudes'],
    [{ kind: 'session-expired' }, 'sign-in', 'Tu sesión expiró'],
    [{ kind: 'forbidden' }, 'close', 'solo lo hace el personal de reclutamiento'],
    [{ kind: 'idempotency-key-reused' }, 'close', 'error de la aplicación'],
    [{ kind: 'invalid-request' }, 'close', 'error de la aplicación'],
    [{ kind: 'unknown', status: 418 }, 'close', 'No pudimos registrar la donación'],
  ] as const)('says %j with the way on "%s"', (failure, action, text) => {
    const view = failureView(failure as IntakeFailure);

    expect(view.action).toBe(action);
    expect(view.text).toContain(text);
    expect(view.tone).toBe('danger');
  });

  it('tells the date the donor can donate from, as a local date that never shifts a day, when the API gives it', () => {
    const view = failureView({ kind: 'not-eligible', nextEligibleDate: '2027-03-04' });

    expect(view.text).toContain('Puede donar desde el 4 de marzo de 2027.');
    expect(view.text).toContain('No se registró nada.');
    expect(view.action).toBe('close');
  });

  it('says it without a date when the API does not know it', () => {
    const view = failureView({ kind: 'not-eligible' });

    expect(view.text).toBe('El donante todavía no puede donar: no se cumple el intervalo entre donaciones. No se registró nada.');
    expect(view.text).not.toContain('Puede donar desde');
  });

  it('blames the date of the device, in the words of the server clock, when the device still said the appointment is today', () => {
    const view = failureView({ kind: 'appointment-not-today' }, true);

    expect(view.text).toContain('La fecha de este dispositivo no coincide con la del servidor.');
    expect(view.text).toContain('No se registró la donación');
    expect(view.action).toBe('refresh');
    expect(failureView({ kind: 'appointment-not-today' }, false).text).not.toContain('dispositivo');
  });

  it('explains the profile case for HU-03 scenario 3: the donor completes the profile, then the staff member tries again', () => {
    const { text } = failureView({ kind: 'profile-incomplete' });

    expect(text).toContain('«Mi perfil»');
    expect(text).toContain('Mientras tanto no se registra nada.');
  });
});

describe('texts', () => {
  it('words the date of eligibility', () => {
    expect(eligibleFromText('2027-01-01')).toBe('Puede donar desde el 1 de enero de 2027.');
  });

  it('words the notice that follows a refresh by what happened', () => {
    expect(refreshNotice({ kind: 'donation-already-recorded' })).toBe('La donación de esta cita ya estaba registrada. Actualizamos la lista.');
    expect(refreshNotice({ kind: 'appointment-not-today' })).toContain('La cita no es de hoy');
    expect(refreshNotice({ kind: 'appointment-not-found' })).toContain('La cita cambió desde que cargaste la lista');
  });

  it('says the device date does not match the server when the device believed the line was today', () => {
    const text = refreshNotice({ kind: 'appointment-not-today' }, true);

    expect(text).toContain('La fecha de este dispositivo no coincide con la del servidor.');
    expect(text).not.toContain('La cita no es de hoy');
  });

  it('words the success with the reference and the hour, and no personal data', () => {
    expect(recordedText('a 1 b 2 c 3', '08:00')).toBe('Donación registrada: código a 1 b 2 c 3, 08:00. La cita quedó completada.');
  });
});
