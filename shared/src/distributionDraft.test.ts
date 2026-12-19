import { describe, expect, it } from 'vitest';
import { EMPTY_REQUEST_DRAFT, toCreateRequest, validateRequestDraft } from './distributionDraft';

const VALID = { hospitalCode: '', bloodType: 'O_NEG', component: 'RBC', quantity: '2', priority: 'URGENT' };

describe('validateRequestDraft', () => {
  it('asks for every field of an empty form, the hospital only when logistics fills it', () => {
    expect(Object.keys(validateRequestDraft(EMPTY_REQUEST_DRAFT, false))).toEqual(['bloodType', 'component', 'quantity', 'priority']);
    expect(Object.keys(validateRequestDraft(EMPTY_REQUEST_DRAFT, true))).toEqual(['hospitalCode', 'bloodType', 'component', 'quantity', 'priority']);
  });

  it('accepts a whole number from 1 to 50 and nothing else', () => {
    for (const quantity of ['1', ' 50 ', '07']) expect(validateRequestDraft({ ...VALID, quantity }, false), quantity).toEqual({});
    for (const quantity of ['0', '51', '1.5', '-1', '1e1', 'dos', '']) {
      expect(validateRequestDraft({ ...VALID, quantity }, false), quantity).toEqual({ quantity: 'Escribe un número entero de 1 a 50.' });
    }
  });

  it('accepts only a hospital of the list', () => {
    expect(validateRequestDraft({ ...VALID, hospitalCode: 'quito-hcam' }, true)).toEqual({});
    expect(validateRequestDraft({ ...VALID, hospitalCode: 'otro' }, true)).toEqual({ hospitalCode: 'Elige el hospital.' });
  });
});

describe('toCreateRequest', () => {
  it('builds the body, with the hospital only for logistics', () => {
    const body = { bloodType: 'O_NEG', component: 'RBC', quantity: 2, priority: 'URGENT' };

    expect(toCreateRequest(VALID, false)).toEqual(body);
    expect(toCreateRequest({ ...VALID, hospitalCode: 'quito-hcam' }, true)).toEqual({ ...body, hospitalCode: 'quito-hcam' });
    // A hospital never names one, whatever the form holds.
    expect(toCreateRequest({ ...VALID, hospitalCode: 'quito-hcam' }, false)).toEqual(body);
  });

  it('refuses an invalid form', () => {
    expect(() => toCreateRequest(EMPTY_REQUEST_DRAFT, false)).toThrow(RangeError);
  });
});
