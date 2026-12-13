import {
  toUpdateRequest,
  type DonorResponse,
  type PreferredChannel,
  type Sex,
  type UpdateDonorRequest,
} from '@yawar/shared';

/** What the donor types, as text, so a half-typed value is never lost. */
export interface ProfileFormValues {
  birthDate: string;
  sex: Sex | '';
  weightKg: string;
  phone: string;
  telegramUsername: string;
  preferredChannel: PreferredChannel | '';
  /** The id of the preferred donation point; '' for none. The selector never blocks the rest of the profile. */
  preferredPointId: string;
}

export type FieldName = keyof ProfileFormValues;
export type ProfileFormErrors = Partial<Record<FieldName, string>>;

/** Order of the fields on screen: the first one with an error gets the focus. */
export const FIELD_ORDER: readonly FieldName[] = [
  'birthDate',
  'sex',
  'weightKg',
  'phone',
  'telegramUsername',
  'preferredChannel',
  'preferredPointId',
];

const PHONE = /^\+?[0-9]{7,15}$/;
const TELEGRAM = /^@?[A-Za-z][A-Za-z0-9_]{4,31}$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function valuesFromProfile(profile: DonorResponse): ProfileFormValues {
  return {
    birthDate: profile.birthDate ?? '',
    sex: profile.sex ?? '',
    weightKg: profile.weightKg === null ? '' : String(profile.weightKg),
    phone: profile.phone ?? '',
    telegramUsername: profile.telegramUsername ?? '',
    preferredChannel: profile.preferredChannel ?? '',
    preferredPointId: profile.preferredPointId ?? '',
  };
}

/**
 * What the donor changed and has not saved: the fields of `values` that differ from the loaded `profile`. After a 412 the form
 * starts again from the fresh profile with these on top, so neither the typed text nor the chosen point is lost, while every
 * field the donor did not touch shows what changed elsewhere.
 */
export function editedFields(profile: DonorResponse, values: ProfileFormValues): Partial<ProfileFormValues> {
  const loaded = valuesFromProfile(profile);
  return Object.fromEntries(FIELD_ORDER.filter((name) => values[name] !== loaded[name]).map((name) => [name, values[name]]));
}

/** Local calendar date as yyyy-mm-dd (never UTC: a donor at night would get tomorrow). */
export function isoDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function isRealDate(value: string): boolean {
  const match = DATE.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

/** Weight as typed ("62,5" is accepted); NaN when it is not a number. */
export function parseWeight(value: string): number {
  const text = value.trim().replace(',', '.');
  return /^\d+(\.\d{1,2})?$/.test(text) ? Number(text) : Number.NaN;
}

/**
 * Messages never repeat what was typed. Nothing is mandatory to save (RF-03, RN-11; the contract of `PUT /donors/me` says
 * "Nothing is mandatory to save"): a donor who signed up with Google must be able to save any part of the profile. Birth date
 * and sex are needed only to record the first donation, and the form says so; here only the format of what was typed is
 * checked. The server stays the authority on what it accepts.
 */
export function validate(
  values: ProfileFormValues,
  today: Date = new Date(),
  /**
   * `birthDateBadInput`: the date control holds a partial or impossible entry. A date input reports '' for it, which looks
   * like "no date": saving would send null and wipe the stored date, so it is an error instead.
   */
  flags: { birthDateBadInput?: boolean } = {},
): ProfileFormErrors {
  const errors: ProfileFormErrors = {};

  if (flags.birthDateBadInput) errors.birthDate = 'Escribe una fecha válida.';
  else if (values.birthDate) {
    if (!isRealDate(values.birthDate)) errors.birthDate = 'Escribe una fecha válida.';
    else if (values.birthDate > isoDate(today)) {
      errors.birthDate = 'La fecha de nacimiento no puede estar en el futuro.';
    }
  }

  if (values.weightKg.trim()) {
    const weight = parseWeight(values.weightKg);
    if (Number.isNaN(weight) || weight < 1 || weight > 499.99) {
      errors.weightKg = 'Escribe un peso entre 1 y 499,99 kg.';
    }
  }

  if (values.phone.trim() && !PHONE.test(values.phone.trim())) {
    errors.phone = 'Escribe solo dígitos, con un + al inicio si quieres (de 7 a 15 dígitos).';
  }

  if (values.telegramUsername.trim() && !TELEGRAM.test(values.telegramUsername.trim())) {
    errors.telegramUsername =
      'Usa de 5 a 32 letras, números o guion bajo, empezando por una letra.';
  }

  return errors;
}

/**
 * Body of the PUT: the loaded profile with the edited fields replaced. The blood type travels untouched
 * because the API clears whatever is left out. The preferred point is the one of the selector: its id to
 * choose or keep it (also one that is no longer listed, so saving the rest never erases it), null to clear.
 */
export function toRequest(profile: DonorResponse, values: ProfileFormValues): UpdateDonorRequest {
  const phone = values.phone.trim();
  const telegram = values.telegramUsername.trim().replace(/^@/, '');
  return {
    ...toUpdateRequest(profile),
    // An empty field is null, not '': the API clears what is null, and '' is not a date.
    birthDate: values.birthDate || null,
    sex: values.sex || null,
    weightKg: values.weightKg.trim() ? parseWeight(values.weightKg) : null,
    phone: phone || null,
    telegramUsername: telegram || null,
    preferredChannel: values.preferredChannel || null,
    preferredPointId: values.preferredPointId || null,
  };
}
