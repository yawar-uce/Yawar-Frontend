import { ApiError } from '@yawar/shared';

export const statusOf = (error: Error) => (error instanceof ApiError ? error.status : 0);

/** Only failures that may pass on their own are worth repeating. */
export const isTransient = (status: number) => status === 0 || status === 429 || status >= 500;

/** Spanish text for a failed read of the donor profile. */
export function profileErrorMessage(status: number): string {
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
