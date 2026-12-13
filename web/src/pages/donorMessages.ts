import { ApiError, parseProblem } from '@yawar/shared';

export const statusOf = (error: Error) => (error instanceof ApiError ? error.status : 0);

/** What a failed call to ms-donors tells the texts: the status and, when the service sent a problem, its code. */
export interface DonorFailure {
  status: number;
  code?: string;
}

export function donorFailureOf(error: unknown): DonorFailure {
  const { status, code } = parseProblem(error);
  return { status, code };
}

/**
 * Texts of the ms-donors codes that mean the same on every screen. Several of them share a status (six are 422), so the
 * status alone cannot tell them apart. A code that is not here, and an answer without a code, get the text of the status.
 */
const TEXT_BY_CODE: Readonly<Record<string, string>> = {
  'consent-required': 'No tenemos tu consentimiento para tratar tus datos, así que no guardamos tu perfil.',
  'blood-type-confirmed':
    'El personal ya confirmó tu tipo de sangre y no se puede cambiar aquí. Si no es correcto, pide una corrección.',
  'blood-type-not-confirmed': 'Tu tipo de sangre aún no está confirmado por el personal, así que puedes editarlo tú.',
  'consent-not-revocable':
    'El consentimiento para tratar tus datos no se puede retirar aquí: retirarlo significa eliminar tu cuenta.',
  'email-not-confirmed': 'No pudimos confirmar el correo. Revisa que sea el de tu cuenta.',
  'account-not-deletable': 'Esta cuenta no se puede eliminar desde Yawar. Contacta al personal.',
  'identity-unavailable': 'No pudimos comprobar tu cuenta, así que no cambiamos nada. Inténtalo de nuevo en unos minutos.',
  'account-deleted': 'Tu cuenta fue eliminada después de iniciar esta sesión. Vuelve a ingresar.',
  'profile-not-found': 'Todavía no tienes perfil: abre Mi perfil primero y vuelve a intentarlo.',
};

const textOfCode = (code: string | undefined): string | undefined =>
  code !== undefined && Object.hasOwn(TEXT_BY_CODE, code) ? TEXT_BY_CODE[code] : undefined;

/** Only failures that may pass on their own are worth repeating. */
export const isTransient = (status: number) => status === 0 || status === 429 || status >= 500;

/** Spanish text for a failed read of the donor profile. */
export function profileErrorMessage({ status, code }: DonorFailure): string {
  const known = textOfCode(code);
  if (known) return known;
  if (status === 401) return 'Tu sesión expiró. Vuelve a ingresar.';
  if (status === 403) return 'Tu cuenta no tiene acceso al portal del donante.';
  if (status === 410) {
    return 'Tu cuenta fue eliminada después de iniciar esta sesión. Vuelve a ingresar.';
  }
  if (status === 422) {
    return 'No tenemos tu consentimiento para tratar tus datos, así que no guardamos tu perfil.';
  }
  if (status === 429) {
    return 'Hiciste demasiadas solicitudes. Espera un minuto e inténtalo de nuevo.';
  }
  return 'No pudimos cargar tu perfil. El servicio no está disponible en este momento.';
}

/** Statuses after which signing in again is the way forward. */
export const needsNewSignIn = (status: number) => status === 401 || status === 410;

/** Shown after a 412 on save: the page reloads the current version of the profile. */
export const STALE_PROFILE_MESSAGE =
  'Tus datos cambiaron en otro lugar; recargamos la versión actual. Revisa los datos y guarda de nuevo.';

/** Spanish text for a failed save of the profile (412 is handled apart). Never repeats typed values. */
export function saveErrorMessage({ status, code }: DonorFailure): string {
  const known = textOfCode(code);
  if (known) return known;
  if (status === 400 || status === 422) {
    return 'No pudimos guardar: revisa que los datos sean válidos.';
  }
  if (status === 409) {
    return 'Tus datos se estaban modificando al mismo tiempo. Inténtalo de nuevo.';
  }
  if (status === 401) return 'Tu sesión expiró. Vuelve a ingresar.';
  if (status === 403) return 'Tu cuenta no tiene acceso al portal del donante.';
  if (status === 410) {
    return 'Tu cuenta fue eliminada después de iniciar esta sesión. Vuelve a ingresar.';
  }
  if (status === 429) {
    return 'Hiciste demasiadas solicitudes. Espera un minuto e inténtalo de nuevo.';
  }
  return 'No pudimos guardar tus cambios. El servicio no está disponible en este momento.';
}

/** Spanish text for a failed blood type correction request. */
export function correctionErrorMessage({ status, code }: DonorFailure): string {
  const known = textOfCode(code);
  if (known) return known;
  if (status === 422) {
    return 'Tu tipo de sangre aún no está confirmado por el personal, así que puedes editarlo tú.';
  }
  if (status === 409) return 'Tus datos se estaban modificando. Inténtalo de nuevo.';
  if (status === 401 || status === 410) return 'Tu sesión expiró. Vuelve a ingresar.';
  if (status === 403) return 'Tu cuenta no tiene acceso al portal del donante.';
  return 'No pudimos enviar la solicitud. Inténtalo de nuevo más tarde.';
}

/** Spanish text for a failed consent change. */
export function consentErrorMessage({ status, code }: DonorFailure): string {
  const known = textOfCode(code);
  if (known) return known;
  if (status === 422) {
    return 'El consentimiento para tratar tus datos no se puede retirar aquí: retirarlo significa eliminar tu cuenta.';
  }
  if (status === 409) {
    return 'Tus datos se estaban modificando al mismo tiempo. Inténtalo de nuevo.';
  }
  if (status === 400) return 'No pudimos registrar tu decisión. Inténtalo de nuevo.';
  if (status === 401) return 'Tu sesión expiró. Vuelve a ingresar.';
  if (status === 403) return 'Tu cuenta no tiene acceso al portal del donante.';
  if (status === 410) {
    return 'Tu cuenta fue eliminada después de iniciar esta sesión. Vuelve a ingresar.';
  }
  if (status === 429) {
    return 'Hiciste demasiadas solicitudes. Espera un minuto e inténtalo de nuevo.';
  }
  return 'No pudimos registrar tu decisión. El servicio no está disponible en este momento.';
}

/**
 * Spanish text for a failed account deletion. Never repeats or hints at the email: a 422 only says
 * it could not be confirmed. Repeating the DELETE is safe, so 409 and 503 invite to try again.
 */
export function deleteErrorMessage({ status, code }: DonorFailure): string {
  const known = textOfCode(code);
  if (known) return known;
  if (status === 422) return 'No pudimos confirmar el correo. Revisa que sea el de tu cuenta.';
  if (status === 403) return 'Esta cuenta no se puede eliminar desde Yawar. Contacta al personal.';
  if (status === 409 || status === 503) return 'Nada se eliminó. Inténtalo de nuevo.';
  if (status === 401) return 'Tu sesión expiró. Vuelve a ingresar.';
  if (status === 410) {
    return 'Tu cuenta fue eliminada después de iniciar esta sesión. Vuelve a ingresar.';
  }
  if (status === 429) {
    return 'Hiciste demasiadas solicitudes. Espera un minuto e inténtalo de nuevo.';
  }
  return 'No pudimos completar la eliminación. Inténtalo de nuevo.';
}

/** Spanish text for a failed download of the donor's data. */
export function exportErrorMessage({ status, code }: DonorFailure): string {
  const known = textOfCode(code);
  if (known) return known;
  if (status === 404) {
    return 'Todavía no tienes perfil: abre Mi perfil primero y vuelve a intentarlo.';
  }
  if (status === 401) return 'Tu sesión expiró. Vuelve a ingresar.';
  if (status === 403) return 'Tu cuenta no tiene acceso al portal del donante.';
  if (status === 410) {
    return 'Tu cuenta fue eliminada después de iniciar esta sesión. Vuelve a ingresar.';
  }
  if (status === 429) {
    return 'Hiciste demasiadas solicitudes. Espera un minuto e inténtalo de nuevo.';
  }
  return 'No pudimos preparar la descarga. El servicio no está disponible en este momento.';
}
