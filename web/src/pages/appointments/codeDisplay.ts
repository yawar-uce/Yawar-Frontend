import { REFERENCE_LENGTH } from '@yawar/shared/appointmentReference';

// How the code of an appointment is shown and read, on the donor screens and on the reception list alike. The code itself comes
// from @yawar/shared/appointmentReference (lower case, the end of the id); these helpers only decide how it is written for the
// eye and for a screen reader. Lower case is the one case on every screen: it is how the code is derived, and what staff compares.

/** Said next to the code when another line of the same list ends the same way and the code had to be extended. */
export const COLLISION_NOTE = 'Otra cita termina igual: confirma también la hora.';

/** A code longer than the default was extended because another line of the list ends the same way. */
export const isExtended = (code: string): boolean => code.length > REFERENCE_LENGTH;

/** The part of the code a donor reads out: always its last characters, whatever the length of the code on the list. */
export const donorPart = (code: string): string => code.slice(-REFERENCE_LENGTH);

/** Groups of three from the end, so the six characters of a donor are always the last two groups: «0a1 b2c», «ff 0a1 b2c». */
export function groupCode(code: string): string {
  const groups: string[] = [];
  for (let end = code.length; end > 0; end -= 3) groups.unshift(code.slice(Math.max(0, end - 3), end));
  return groups.join(' ');
}

/** One character at a time, so a screen reader does not read «0a1b2c» as a word or a number: «0 a 1 b 2 c». */
export const spellCode = (code: string): string => [...code].join(' ');

/** The accessible name of a code, with no ellipsis: «Código de cita: 0 a 1 b 2 c». */
export const codeName = (code: string): string => `Código de cita: ${spellCode(code)}`;
