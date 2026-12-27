import type { BloodType } from '@yawar/shared';

/** «positivo» or «negativo»: the sign in words, so it is never told apart by a small mark alone. */
export const signText = (type: BloodType) => (type.endsWith('+') ? 'positivo' : 'negativo');

/** «B positivo», what a screen reader says without swallowing the sign. */
export const spokenType = (type: BloodType) => `${type.slice(0, -1)} ${signText(type)}`;

export const questionText = (type: BloodType) => `Vas a confirmar ${type}. Después el donante no podrá cambiarlo.`;
