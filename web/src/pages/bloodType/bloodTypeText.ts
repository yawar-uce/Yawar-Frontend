import type { BloodType } from '@yawar/shared';

/** «positivo» or «negativo»: the sign in words, so it is never told apart by a small mark alone. */
export const signText = (type: BloodType) => (type.endsWith('+') ? 'positivo' : 'negativo');

/** «B positivo», what a screen reader says without swallowing the sign. */
export const spokenType = (type: BloodType) => `${type.slice(0, -1)} ${signText(type)}`;

/** Prefix of the query of the correction requests: a confirmation closes the donor's one. */
export const CORRECTIONS_QUERY_KEY = ['blood-type-corrections'] as const;

export const SENDING_TEXT = 'Guardando…';
/** Says nothing about the type: once saved, the screen keeps it nowhere. */
export const CONFIRMED_TEXT = 'Tipo de sangre confirmado. Desde ahora el donante no puede cambiarlo.';

export const NOT_FOUND_TEXT =
  'No existe un donante con ese identificador: la cita o la solicitud puede ser de una cuenta eliminada. No se guardó nada.';

export const CONFLICT_TEXT = 'El perfil del donante cambió al mismo tiempo y no se guardó nada. Vuelve a intentarlo.';

export const questionText = (type: BloodType) => `Vas a confirmar ${type}. Después el donante no podrá cambiarlo.`;
