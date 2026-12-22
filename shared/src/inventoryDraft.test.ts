import { describe, expect, it } from 'vitest';
import {
  discardOf,
  draftOfThresholds,
  EMPTY_DISCARD_DRAFT,
  EMPTY_RELEASE_DRAFT,
  isThresholdsValid,
  minimumOf,
  namedFields,
  releaseNeedsBloodType,
  toReleaseRequest,
  toThresholdsRequest,
  validateDiscard,
  validateRelease,
  validateThresholds,
  type ThresholdsDraft,
} from './inventoryDraft';
import { BANK_ESPEJO, BANK_QUITO, FRIDGE_ID, INVENTORY_THRESHOLDS, UNIT_QUARANTINE_TYPED, UNIT_UNTYPED } from './testing/inventoryFixtures';

describe('the discard form', () => {
  it('requires the reason (HU-19)', () => {
    expect(validateDiscard(EMPTY_DISCARD_DRAFT)).toEqual({ reason: 'Elige el motivo del descarte.' });
    expect(validateDiscard({ reason: 'EXPIRED', note: '' }).reason).toBeDefined();
    expect(validateDiscard({ reason: 'DAMAGED', note: '' })).toEqual({});
  });

  it('accepts a note of 200 characters and refuses one of 201, counted without the spaces around', () => {
    expect(validateDiscard({ reason: 'OTHER', note: 'x'.repeat(200) })).toEqual({});
    expect(validateDiscard({ reason: 'OTHER', note: `  ${'x'.repeat(200)}  ` })).toEqual({});
    expect(validateDiscard({ reason: 'OTHER', note: 'x'.repeat(201) })).toEqual({ note: 'La nota admite como máximo 200 caracteres.' });
  });

  it('gives the reason and the trimmed note, and no note when it is empty', () => {
    expect(discardOf({ reason: 'CONTAMINATED', note: '  Bolsa turbia ' })).toEqual({ reason: 'CONTAMINATED', note: 'Bolsa turbia' });
    expect(discardOf({ reason: 'OTHER', note: '   ' })).toEqual({ reason: 'OTHER' });
    expect(() => discardOf(EMPTY_DISCARD_DRAFT)).toThrow(RangeError);
  });
});

describe('the release form', () => {
  it('requires the blood type only when the unit has none yet', () => {
    expect(releaseNeedsBloodType(UNIT_UNTYPED)).toBe(true);
    expect(releaseNeedsBloodType(UNIT_QUARANTINE_TYPED)).toBe(false);
    expect(validateRelease(EMPTY_RELEASE_DRAFT, UNIT_UNTYPED)).toEqual({ bloodType: 'Confirma el tipo de sangre: la unidad aún no lo tiene.' });
    expect(validateRelease(EMPTY_RELEASE_DRAFT, UNIT_QUARANTINE_TYPED)).toEqual({});
    expect(validateRelease({ bloodType: 'O_NEG', fridgeId: '' }, UNIT_UNTYPED)).toEqual({});
  });

  it('refuses a blood type that is not in the list and a fridge that is not an id', () => {
    expect(validateRelease({ bloodType: 'O-', fridgeId: '' }, UNIT_UNTYPED).bloodType).toBe('Elige un tipo de sangre de la lista.');
    expect(validateRelease({ bloodType: 'O_NEG', fridgeId: 'nevera 3' }, UNIT_UNTYPED)).toEqual({ fridgeId: 'El identificador del refrigerador no es válido.' });
    expect(validateRelease({ bloodType: 'O_NEG', fridgeId: ` ${FRIDGE_ID} ` }, UNIT_UNTYPED)).toEqual({});
  });

  it('builds {} from an untouched form, and only what was set otherwise', () => {
    expect(toReleaseRequest(EMPTY_RELEASE_DRAFT)).toEqual({});
    expect(toReleaseRequest({ bloodType: 'AB_POS', fridgeId: '' })).toEqual({ bloodType: 'AB_POS' });
    expect(toReleaseRequest({ bloodType: '', fridgeId: ` ${FRIDGE_ID.toUpperCase()} ` })).toEqual({ fridgeId: FRIDGE_ID });
  });
});

describe('the thresholds form', () => {
  const draft = (): ThresholdsDraft => draftOfThresholds(INVENTORY_THRESHOLDS);

  it('opens with the stored configuration, a rule for every bank with an empty bank', () => {
    expect(draft()).toEqual({
      defaultMinimum: '5',
      rules: [
        { key: 'rule-0', bankId: '', bloodType: 'O_NEG', minimum: '10' },
        { key: 'rule-1', bankId: BANK_QUITO, bloodType: 'O_NEG', minimum: '15' },
      ],
    });
    expect(draftOfThresholds(INVENTORY_THRESHOLDS, (index) => `k${index + 7}`).rules.map((rule) => rule.key)).toEqual(['k7', 'k8']);
  });

  it('reads a minimum as an integer from 0 to 10000 typed with digits only', () => {
    expect(minimumOf('0')).toBe(0);
    expect(minimumOf(' 15 ')).toBe(15);
    expect(minimumOf('10000')).toBe(10_000);
    for (const bad of ['', '-1', '1.5', '1e3', '10001', 'diez', '123456']) expect(minimumOf(bad), bad).toBeUndefined();
  });

  it('is valid as stored, and builds the whole configuration for the PUT', () => {
    const errors = validateThresholds(draft());

    expect(isThresholdsValid(errors)).toBe(true);
    expect(toThresholdsRequest(draft())).toEqual({
      defaultMinimum: 5,
      rules: [
        { bloodType: 'O_NEG', minimum: 10 },
        { bankId: BANK_QUITO, bloodType: 'O_NEG', minimum: 15 },
      ],
    });
  });

  it('marks a default and a rule whose minimum is not a number in range', () => {
    const edited = draft();
    edited.defaultMinimum = '';
    edited.rules[0].minimum = '10001';

    const errors = validateThresholds(edited);

    expect(errors.defaultMinimum).toBe('Escribe un número entero de 0 a 10000.');
    expect(errors.rules).toEqual({ 'rule-0': { minimum: 'Escribe un número entero de 0 a 10000.' } });
    expect(isThresholdsValid(errors)).toBe(false);
    expect(() => toThresholdsRequest(edited)).toThrow(RangeError);
  });

  it('marks BOTH rules of a duplicate: the same bank and blood type, or the same blood type for every bank', () => {
    const sameBank = draft();
    sameBank.rules.push({ key: 'rule-2', bankId: BANK_QUITO.toUpperCase(), bloodType: 'O_NEG', minimum: '20' });
    const everyBank = draft();
    everyBank.rules.push({ key: 'rule-2', bankId: '', bloodType: 'O_NEG', minimum: '3' });

    expect(Object.keys(validateThresholds(sameBank).rules)).toEqual(['rule-1', 'rule-2']);
    expect(validateThresholds(sameBank).rules['rule-1'].bloodType).toBe('Ya hay otra regla para este banco y tipo de sangre.');
    expect(Object.keys(validateThresholds(everyBank).rules)).toEqual(['rule-0', 'rule-2']);
  });

  it('does not call a duplicate the same blood type in two banks, or two blood types in one bank', () => {
    const edited = draft();
    edited.rules.push({ key: 'rule-2', bankId: BANK_ESPEJO, bloodType: 'O_NEG', minimum: '8' }, { key: 'rule-3', bankId: BANK_QUITO, bloodType: 'A_POS', minimum: '4' });

    expect(isThresholdsValid(validateThresholds(edited))).toBe(true);
  });

  it('marks a new rule without a blood type and a bank that is not an id', () => {
    const edited = draft();
    edited.rules.push({ key: 'rule-2', bankId: 'quito', bloodType: '', minimum: '1' });

    expect(validateThresholds(edited).rules['rule-2']).toEqual({ bankId: 'El banco no es válido.', bloodType: 'Elige el tipo de sangre.' });
  });

  it('refuses more than 500 rules', () => {
    const many: ThresholdsDraft = { defaultMinimum: '1', rules: [] };
    const hex = (index: number) => index.toString(16).padStart(12, '0');
    for (let index = 0; index < 501; index += 1) many.rules.push({ key: `r${index}`, bankId: `9a000000-0000-4000-8000-${hex(index)}`, bloodType: 'O_NEG', minimum: '1' });

    const errors = validateThresholds(many);

    expect(errors.form).toBe('Hay demasiadas reglas: el máximo es 500.');
    expect(errors.rules).toEqual({});
    expect(isThresholdsValid(errors)).toBe(false);
  });

  it('allows an empty list of rules and a minimum of zero', () => {
    const none: ThresholdsDraft = { defaultMinimum: '0', rules: [] };

    expect(isThresholdsValid(validateThresholds(none))).toBe(true);
    expect(toThresholdsRequest(none)).toEqual({ defaultMinimum: 0, rules: [] });
  });
});

describe('the fields a 400 names', () => {
  it('matches a field by its last word, however a member of a list is written', () => {
    expect(namedFields(['note'], ['reason', 'note'])).toEqual(['note']);
    expect(namedFields(['rules[2].minimum', 'defaultMinimum'], ['defaultMinimum', 'minimum'])).toEqual(['defaultMinimum', 'minimum']);
    expect(namedFields(['rules.bloodType'], ['bloodType', 'fridgeId'])).toEqual(['bloodType']);
    expect(namedFields(['size'], ['reason', 'note'])).toEqual([]);
    expect(namedFields([], ['reason'])).toEqual([]);
  });
});
