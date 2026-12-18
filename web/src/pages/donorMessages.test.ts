import { ApiError } from '@yawar/shared';
import { describe, expect, it } from 'vitest';
import {
  consentErrorMessage,
  correctionErrorMessage,
  deleteErrorMessage,
  donorFailureOf,
  exportErrorMessage,
  profileErrorMessage,
  saveErrorMessage,
} from './donorMessages';

const problem = (status: number, code: string) =>
  new ApiError(status, { type: `https://yawar.ec/problems/${code}`, title: code, status, detail: code });

describe('donorFailureOf', () => {
  it('keeps the status and the code of a problem', () => {
    expect(donorFailureOf(problem(422, 'blood-type-confirmed'))).toEqual({ status: 422, code: 'blood-type-confirmed' });
  });

  it('has no code for an answer without a problem body', () => {
    expect(donorFailureOf(new ApiError(503))).toEqual({ status: 503, code: undefined });
  });

  it('reads anything that is not an answer as an unreachable service', () => {
    expect(donorFailureOf(new Error('boom'))).toEqual({ status: 0, code: undefined });
    expect(donorFailureOf('boom')).toEqual({ status: 0, code: undefined });
  });
});

describe('texts by code', () => {
  it('tells the 422 answers of a save apart', () => {
    const confirmed = saveErrorMessage(donorFailureOf(problem(422, 'blood-type-confirmed')));
    const consent = saveErrorMessage(donorFailureOf(problem(422, 'consent-required')));
    const unknown = saveErrorMessage({ status: 422 });
    expect(confirmed).toContain('ya confirmó tu tipo de sangre');
    expect(consent).toContain('consentimiento');
    expect(unknown).toBe('No pudimos guardar: revisa que los datos sean válidos.');
    expect(new Set([confirmed, consent, unknown]).size).toBe(3);
  });

  it('gives a code the same text on every screen', () => {
    const failure = { status: 422, code: 'consent-required' };
    const text = profileErrorMessage(failure);
    expect(saveErrorMessage(failure)).toBe(text);
    expect(correctionErrorMessage(failure)).toBe(text);
    expect(consentErrorMessage(failure)).toBe(text);
    expect(deleteErrorMessage(failure)).toBe(text);
    expect(exportErrorMessage(failure)).toBe(text);
  });

  it.each([
    ['blood-type-not-confirmed', 422, correctionErrorMessage, 'aún no está confirmado'],
    ['consent-not-revocable', 422, consentErrorMessage, 'no se puede retirar aquí'],
    ['email-not-confirmed', 422, deleteErrorMessage, 'No pudimos confirmar el correo'],
    ['account-not-deletable', 403, deleteErrorMessage, 'no se puede eliminar desde Yawar'],
    ['identity-unavailable', 503, deleteErrorMessage, 'No pudimos comprobar tu cuenta'],
    ['account-deleted', 410, profileErrorMessage, 'fue eliminada'],
    ['profile-not-found', 404, exportErrorMessage, 'Todavía no tienes perfil'],
  ] as const)('%s', (code, status, message, text) => {
    expect(message({ status, code })).toContain(text);
  });

  it('falls back to the text of the status for a code it does not know', () => {
    expect(saveErrorMessage({ status: 409, code: 'concurrent-change' })).toBe(saveErrorMessage({ status: 409 }));
    expect(deleteErrorMessage({ status: 409, code: 'something-new' })).toBe('Nada se eliminó. Inténtalo de nuevo.');
    expect(profileErrorMessage({ status: 500, code: 'internal-error' })).toContain('no está disponible');
  });

  it('never takes a text from a property of Object', () => {
    expect(saveErrorMessage({ status: 422, code: 'constructor' })).toBe('No pudimos guardar: revisa que los datos sean válidos.');
    expect(saveErrorMessage({ status: 422, code: 'toString' })).toBe('No pudimos guardar: revisa que los datos sean válidos.');
  });
});
