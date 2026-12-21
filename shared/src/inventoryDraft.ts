import {
  BLOOD_TYPES,
  DISCARD_NOTE_MAX_LENGTH,
  STAFF_DISCARD_REASONS,
  THRESHOLD_MINIMUM_MAX,
  THRESHOLD_RULES_MAX,
  type BloodType,
  type ReleaseUnitRequest,
  type StaffDiscardReason,
  type Thresholds,
  type ThresholdsRequest,
  type Unit,
} from './inventory';

/**
 * The forms of the inventory as plain values: what the person typed (strings), the Spanish message of each invalid field and
 * the request built from a valid form. The limits are the ones of contracts/ms-inventory.openapi.yaml; the service validates
 * again. Staff code: import it from `@yawar/shared/inventoryDraft`.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isBloodType = (value: string): value is BloodType => (BLOOD_TYPES as readonly string[]).includes(value);
const isReason = (value: string): value is StaffDiscardReason => (STAFF_DISCARD_REASONS as readonly string[]).includes(value);

/* ---------------------------------------------------------------- discard */

export interface DiscardDraft {
  /** '' until the person chooses one. */
  reason: string;
  note: string;
}

export const EMPTY_DISCARD_DRAFT: DiscardDraft = { reason: '', note: '' };

export type DiscardErrors = Partial<Record<keyof DiscardDraft, string>>;

/** The reason is mandatory (HU-19) and the note has at most 200 characters. */
export function validateDiscard(draft: DiscardDraft): DiscardErrors {
  const errors: DiscardErrors = {};
  if (!isReason(draft.reason)) errors.reason = 'Elige el motivo del descarte.';
  if (draft.note.trim().length > DISCARD_NOTE_MAX_LENGTH) errors.note = `La nota admite como máximo ${DISCARD_NOTE_MAX_LENGTH} caracteres.`;
  return errors;
}

/** The reason and the trimmed note of a valid draft; the note is undefined when empty. */
export function discardOf(draft: DiscardDraft): { reason: StaffDiscardReason; note?: string } {
  if (!isReason(draft.reason)) throw new RangeError('The discard draft has no valid reason');
  const note = draft.note.trim();
  return note === '' ? { reason: draft.reason } : { reason: draft.reason, note };
}

/* ---------------------------------------------------------------- release */

export interface ReleaseDraft {
  /** '' = not chosen. */
  bloodType: string;
  fridgeId: string;
}

export const EMPTY_RELEASE_DRAFT: ReleaseDraft = { bloodType: '', fridgeId: '' };

export type ReleaseErrors = Partial<Record<keyof ReleaseDraft, string>>;

/** True when the release must confirm the blood type: the unit has none yet. */
export const releaseNeedsBloodType = (unit: Pick<Unit, 'bloodType'>): boolean => unit.bloodType === null || unit.bloodType === undefined;

/** The blood type is mandatory when the unit has none; the fridge, when given, is an id (UUID). */
export function validateRelease(draft: ReleaseDraft, unit: Pick<Unit, 'bloodType'>): ReleaseErrors {
  const errors: ReleaseErrors = {};
  if (draft.bloodType === '') {
    if (releaseNeedsBloodType(unit)) errors.bloodType = 'Confirma el tipo de sangre: la unidad aún no lo tiene.';
  } else if (!isBloodType(draft.bloodType)) {
    errors.bloodType = 'Elige un tipo de sangre de la lista.';
  }
  const fridge = draft.fridgeId.trim();
  if (fridge !== '' && !UUID.test(fridge)) errors.fridgeId = 'El identificador del refrigerador no es válido.';
  return errors;
}

/** The body of the release: only what was set, so an untouched form sends `{}`. */
export function toReleaseRequest(draft: ReleaseDraft): ReleaseUnitRequest {
  const request: ReleaseUnitRequest = {};
  if (isBloodType(draft.bloodType)) request.bloodType = draft.bloodType;
  const fridge = draft.fridgeId.trim();
  if (fridge !== '') request.fridgeId = fridge.toLowerCase();
  return request;
}

/* ------------------------------------------------------------- thresholds */

export interface ThresholdRuleDraft {
  /** Stable key of the row in the form (never sent). */
  key: string;
  /** '' = every bank without a rule of its own. */
  bankId: string;
  /** '' until chosen. */
  bloodType: string;
  minimum: string;
}

export interface ThresholdsDraft {
  defaultMinimum: string;
  rules: ThresholdRuleDraft[];
}

export interface ThresholdRuleErrors {
  bankId?: string;
  bloodType?: string;
  minimum?: string;
}

export interface ThresholdsErrors {
  defaultMinimum?: string;
  /** By the key of the row. */
  rules: Record<string, ThresholdRuleErrors>;
  /** About the form as a whole (too many rules). */
  form?: string;
}

/** The stored thresholds as a form. `keyOf` names the rows (the screen passes a counter; the default is the position). */
export function draftOfThresholds(thresholds: Pick<Thresholds, 'defaultMinimum' | 'rules'>, keyOf: (index: number) => string = (index) => `rule-${index}`): ThresholdsDraft {
  return {
    defaultMinimum: String(thresholds.defaultMinimum),
    rules: thresholds.rules.map((rule, index) => ({
      key: keyOf(index),
      bankId: rule.bankId ?? '',
      bloodType: rule.bloodType,
      minimum: String(rule.minimum),
    })),
  };
}

/** An integer from 0 to 10000 typed as digits only; undefined for anything else. */
export function minimumOf(text: string): number | undefined {
  const trimmed = text.trim();
  if (!/^\d{1,5}$/.test(trimmed)) return undefined;
  const value = Number(trimmed);
  return value <= THRESHOLD_MINIMUM_MAX ? value : undefined;
}

const MINIMUM_ERROR = `Escribe un número entero de 0 a ${THRESHOLD_MINIMUM_MAX}.`;

/** What identifies a rule: its bank (or none) and its blood type. Two rules with the same pair are a duplicate. */
const pairOf = (rule: Pick<ThresholdRuleDraft, 'bankId' | 'bloodType'>) => `${rule.bankId.trim().toLowerCase()}|${rule.bloodType}`;

/**
 * Every minimum is an integer from 0 to 10000, every rule has a blood type, a bank (when given) is an id, there is at most
 * one rule per bank and blood type (the API answers 422 `invalid-thresholds` otherwise) and at most 500 rules.
 */
export function validateThresholds(draft: ThresholdsDraft): ThresholdsErrors {
  const errors: ThresholdsErrors = { rules: {} };
  if (minimumOf(draft.defaultMinimum) === undefined) errors.defaultMinimum = MINIMUM_ERROR;
  if (draft.rules.length > THRESHOLD_RULES_MAX) errors.form = `Hay demasiadas reglas: el máximo es ${THRESHOLD_RULES_MAX}.`;

  const seen = new Map<string, number>();
  for (const rule of draft.rules) if (isBloodType(rule.bloodType)) seen.set(pairOf(rule), (seen.get(pairOf(rule)) ?? 0) + 1);

  for (const rule of draft.rules) {
    const problems: ThresholdRuleErrors = {};
    const bank = rule.bankId.trim();
    if (bank !== '' && !UUID.test(bank)) problems.bankId = 'El banco no es válido.';
    if (!isBloodType(rule.bloodType)) problems.bloodType = 'Elige el tipo de sangre.';
    else if ((seen.get(pairOf(rule)) ?? 0) > 1) problems.bloodType = 'Ya hay otra regla para este banco y tipo de sangre.';
    if (minimumOf(rule.minimum) === undefined) problems.minimum = MINIMUM_ERROR;
    if (Object.keys(problems).length > 0) errors.rules[rule.key] = problems;
  }
  return errors;
}

/** True when the form has no error at all. */
export function isThresholdsValid(errors: ThresholdsErrors): boolean {
  return errors.defaultMinimum === undefined && errors.form === undefined && Object.keys(errors.rules).length === 0;
}

/** The PUT body of a VALID draft: the whole configuration, a rule for every bank without `bankId`. */
export function toThresholdsRequest(draft: ThresholdsDraft): ThresholdsRequest {
  const defaultMinimum = minimumOf(draft.defaultMinimum);
  if (defaultMinimum === undefined) throw new RangeError('The thresholds draft is not valid');
  return {
    defaultMinimum,
    rules: draft.rules.map((rule) => {
      const minimum = minimumOf(rule.minimum);
      if (!isBloodType(rule.bloodType) || minimum === undefined) throw new RangeError('The thresholds draft is not valid');
      const bank = rule.bankId.trim().toLowerCase();
      return bank === '' ? { bloodType: rule.bloodType, minimum } : { bankId: bank, bloodType: rule.bloodType, minimum };
    }),
  };
}

/* ------------------------------------------------- fields the server names */

/**
 * The fields of a form that a 400 `invalid-request` names (`fields` of the problem), so the form can mark them. The contract
 * lists names without saying how a member of a list is written, so a name is matched by its last word: `note`,
 * `rules[2].minimum` and `rules.minimum` all mark `minimum`.
 */
export function namedFields<Name extends string>(fields: readonly string[], known: readonly Name[]): Name[] {
  const lastWords = fields.map((field) => field.split(/[.[\]]/).filter(Boolean).pop() ?? '');
  return known.filter((name) => lastWords.includes(name));
}

/** The message under a field the SERVER rejected, when the form itself found nothing wrong with it. */
export const SERVER_FIELD_ERROR = 'El servicio no aceptó este dato. Revísalo.';
