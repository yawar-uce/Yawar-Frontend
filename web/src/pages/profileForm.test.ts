import type { DonorResponse } from '@yawar/shared';
import { describe, expect, it } from 'vitest';
import {
  editedFields,
  isoDate,
  parseWeight,
  toRequest,
  validate,
  valuesFromProfile,
  type ProfileFormValues,
} from './profileForm';

const today = new Date(2026, 11, 8, 23, 30);

const valid: ProfileFormValues = {
  birthDate: '1995-03-07',
  sex: 'FEMALE',
  weightKg: '',
  phone: '',
  telegramUsername: '',
  preferredChannel: '',
  preferredPointId: '',
};

const profile: DonorResponse = {
  id: '1',
  birthDate: null,
  sex: null,
  weightKg: null,
  phone: null,
  telegramUsername: null,
  preferredChannel: null,
  preferredPointId: '7d444840-9dc0-11d1-b245-5ffdce74fad2',
  bloodType: 'A-',
  bloodTypeConfirmed: true,
  profileComplete: false,
  missingFields: ['birthDate', 'sex'],
  nextEligibleDate: null,
  consents: [],
};

describe('validate', () => {
  it('accepts birth date and sex alone: weight, phone, Telegram and channel are optional', () => {
    expect(validate(valid, today)).toEqual({});
  });

  it('does not require birth date or sex to save (RF-03, RN-11): they are needed only for the first donation', () => {
    expect(validate({ ...valid, birthDate: '', sex: '' }, today)).toEqual({});
    expect(validate({ ...valid, birthDate: '1995-03-07', sex: '' }, today)).toEqual({});
    expect(validate({ ...valid, birthDate: '', sex: 'FEMALE' }, today)).toEqual({});
  });

  it('accepts a form that is completely empty', () => {
    expect(validate(valuesFromProfile(profile), today)).toEqual({});
  });

  it.each(['1995-13-01', '1995-02-30', '07/03/1995', 'abc'])('rejects the date %s', (birthDate) => {
    expect(validate({ ...valid, birthDate }, today).birthDate).toBe('Escribe una fecha válida.');
  });

  it('reports a partial entry of the date control as invalid instead of an empty date', () => {
    expect(validate({ ...valid, birthDate: '' }, today, { birthDateBadInput: true }).birthDate).toBe('Escribe una fecha válida.');
    expect(validate({ ...valid, birthDate: '' }, today, { birthDateBadInput: false })).toEqual({});
  });

  it('rejects a birth date in the future but accepts today, by the local calendar', () => {
    expect(validate({ ...valid, birthDate: '2026-12-09' }, today).birthDate).toContain('futuro');
    expect(validate({ ...valid, birthDate: '2026-12-08' }, today).birthDate).toBeUndefined();
  });

  it.each(['0', '0.99', '500', '499.995', 'abc', '-3', '6 2'])('rejects the weight %s', (weightKg) => {
    expect(validate({ ...valid, weightKg }, today).weightKg).toBeDefined();
  });

  it.each(['1', '62.5', '62,5', '499.99'])('accepts the weight %s', (weightKg) => {
    expect(validate({ ...valid, weightKg }, today).weightKg).toBeUndefined();
  });

  it.each(['123456', '+1234567890123456', '0999-000-000', 'abc1234567', '++5939900000'])(
    'rejects the phone %s',
    (phone) => {
      expect(validate({ ...valid, phone }, today).phone).toBeDefined();
    },
  );

  it.each(['+593990000000', '0990000000', '1234567'])('accepts the phone %s', (phone) => {
    expect(validate({ ...valid, phone }, today).phone).toBeUndefined();
  });

  it.each(['ab', '1abcde', 'abc def', 'a'.repeat(33), '@ab'])(
    'rejects the Telegram user %s',
    (telegramUsername) => {
      expect(validate({ ...valid, telegramUsername }, today).telegramUsername).toBeDefined();
    },
  );

  it.each(['yawar_donor', '@yawar_donor', 'Abcde'])('accepts the Telegram user %s', (user) => {
    expect(validate({ ...valid, telegramUsername: user }, today).telegramUsername).toBeUndefined();
  });

  it('never repeats the typed value in a message', () => {
    const errors = validate({ ...valid, phone: '99887', weightKg: '7777x' }, today);

    expect(JSON.stringify(errors)).not.toContain('99887');
    expect(JSON.stringify(errors)).not.toContain('7777x');
  });
});

describe('parseWeight', () => {
  it('reads a comma or a dot and gives NaN for anything else', () => {
    expect(parseWeight(' 62,5 ')).toBe(62.5);
    expect(parseWeight('70')).toBe(70);
    expect(parseWeight('7e1')).toBeNaN();
  });
});

describe('isoDate', () => {
  it('uses the local calendar day', () => {
    expect(isoDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
});

describe('valuesFromProfile', () => {
  it('turns nulls into empty text and keeps the saved point', () => {
    expect(valuesFromProfile(profile)).toEqual({
      birthDate: '',
      sex: '',
      weightKg: '',
      phone: '',
      telegramUsername: '',
      preferredChannel: '',
      preferredPointId: '7d444840-9dc0-11d1-b245-5ffdce74fad2',
    });
  });

  it('has no point for a profile without one', () => {
    expect(valuesFromProfile({ ...profile, preferredPointId: null }).preferredPointId).toBe('');
  });
});

describe('editedFields', () => {
  it('lists only what differs from the loaded profile, the point included', () => {
    const base = valuesFromProfile(profile);

    expect(editedFields(profile, base)).toEqual({});
    expect(editedFields(profile, { ...base, phone: '+593990000000', preferredPointId: '11111111-2222-4333-8444-555555555555' })).toEqual({
      phone: '+593990000000',
      preferredPointId: '11111111-2222-4333-8444-555555555555',
    });
  });

  it('includes a field the donor emptied', () => {
    const loaded = { ...profile, phone: '+593990000000' };

    expect(editedFields(loaded, { ...valuesFromProfile(loaded), phone: '' })).toEqual({ phone: '' });
  });
});

describe('toRequest', () => {
  it('replaces the edited fields and keeps the blood type and the point of the form', () => {
    const body = toRequest(profile, {
      birthDate: '1995-03-07',
      sex: 'FEMALE',
      weightKg: '62,5',
      phone: ' +593990000000 ',
      telegramUsername: '@yawar_donor',
      preferredChannel: 'PUSH',
      preferredPointId: '7d444840-9dc0-11d1-b245-5ffdce74fad2',
    });

    expect(body).toEqual({
      birthDate: '1995-03-07',
      sex: 'FEMALE',
      weightKg: 62.5,
      phone: '+593990000000',
      telegramUsername: 'yawar_donor',
      preferredChannel: 'PUSH',
      preferredPointId: '7d444840-9dc0-11d1-b245-5ffdce74fad2',
      bloodType: 'A-',
    });
  });

  it('sends null, never an empty string, for a birth date and sex left empty', () => {
    expect(toRequest(profile, { ...valid, birthDate: '', sex: '' })).toMatchObject({ birthDate: null, sex: null });
  });

  it('sends null for the optional fields left empty so the API clears them', () => {
    expect(toRequest(profile, valid)).toMatchObject({
      weightKg: null,
      phone: null,
      telegramUsername: null,
      preferredChannel: null,
      preferredPointId: null,
    });
  });

  it('sends the chosen point, another one, or null to clear it, whatever the profile had', () => {
    const other = 'a0000000-0000-4000-8000-000000000002';

    expect(toRequest(profile, { ...valid, preferredPointId: other }).preferredPointId).toBe(other);
    expect(toRequest({ ...profile, preferredPointId: null }, { ...valid, preferredPointId: other }).preferredPointId).toBe(other);
    expect(toRequest(profile, { ...valid, preferredPointId: '' }).preferredPointId).toBeNull();
  });

  it('never asks for the point: an empty selector is a valid profile', () => {
    expect(validate({ ...valid, preferredPointId: '' }, today)).toEqual({});
  });
});
