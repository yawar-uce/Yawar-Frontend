import type { BloodType } from '@yawar/shared';
import type { BloodTypeFailureKind } from '@yawar/shared/bloodTypeStaff';
import type { AlertTone } from '../../ui';

/** «positivo» or «negativo»: the sign in words, so it is never told apart by a small mark alone. */
export const signText = (type: BloodType) => (type.endsWith('+') ? 'positivo' : 'negativo');

/** «B positivo», what a screen reader says without swallowing the sign. */
export const spokenType = (type: BloodType) => `${type.slice(0, -1)} ${signText(type)}`;

export const questionText = (type: BloodType) => `Vas a confirmar ${type}. Después el donante no podrá cambiarlo.`;

/** Prefix of the query of the correction requests: a confirmation closes the donor's one. */
export const CORRECTIONS_QUERY_KEY = ['blood-type-corrections'] as const;

export const CORRECTIONS_PATH = '/staff/blood-type-corrections';
export const TITLE_CORRECTIONS = 'Correcciones de tipo de sangre';

export const SENDING_TEXT = 'Guardando…';
/** Says nothing about the type: once saved, the screen keeps it nowhere. */
export const CONFIRMED_TEXT = 'Tipo de sangre confirmado. Desde ahora el donante no puede cambiarlo.';

export interface FailureView {
  text: string;
  tone: AlertTone;
  /** `retry` keeps the choice; the others drop it. */
  action: 'retry' | 'sign-in' | 'close';
}

export const FAILURE_VIEWS: Readonly<Record<BloodTypeFailureKind, FailureView>> = {
  'donor-not-found': {
    text: 'No existe un donante con ese identificador: la cita o la solicitud puede ser de una cuenta eliminada. No se guardó nada.',
    tone: 'warning',
    action: 'close',
  },
  'changed-meanwhile': {
    text: 'El perfil del donante cambió al mismo tiempo y no se guardó nada. Vuelve a intentarlo.',
    tone: 'warning',
    action: 'retry',
  },
  'too-many-requests': {
    text: 'Hiciste demasiadas solicitudes y no se guardó nada. Espera un minuto e inténtalo de nuevo.',
    tone: 'warning',
    action: 'retry',
  },
  unanswered: {
    text: 'No tuvimos respuesta del servicio, así que no sabemos si se guardó. Repetir la misma confirmación es seguro.',
    tone: 'danger',
    action: 'retry',
  },
  'session-expired': { text: 'Tu sesión expiró y no se guardó nada. Vuelve a ingresar.', tone: 'warning', action: 'sign-in' },
  forbidden: {
    text: 'Tu cuenta no tiene permiso para confirmar el tipo de sangre: solo lo hace el personal de reclutamiento.',
    tone: 'danger',
    action: 'close',
  },
  'invalid-request': {
    text: 'El servicio rechazó la confirmación y no se guardó nada. Cierra y vuelve a empezar; si se repite, avisa al equipo técnico.',
    tone: 'danger',
    action: 'close',
  },
  unknown: { text: 'No pudimos confirmar el tipo de sangre. Cierra e inténtalo de nuevo.', tone: 'danger', action: 'close' },
};
