// The code that links the person at the door with a line of the intake list. The API gives staff no names (HU-11), so the donor
// reads this code from their own appointment («Mis citas», the booking confirmation) and staff finds it on the line. Both screens
// derive it with the functions below from the appointment id, so they can never disagree. It is part of the id, not personal
// data, and says nothing about the donor.

/** How many characters of the id a donor reads out: the last 6, e.g. "a1b2c3". */
export const REFERENCE_LENGTH = 6;

/** How many characters are added at a time when two lines share a code: 6, 8, 10... */
const REFERENCE_STEP = 2;

const compact = (appointmentId: string) => appointmentId.replace(/-/g, '').toLowerCase();

/** The code of an appointment: the last `length` characters of its id without hyphens, lower case. */
export function appointmentReference(appointmentId: string, length = REFERENCE_LENGTH): string {
  return compact(appointmentId).slice(-length);
}

/** "Cita …a1b2c3": the code with the word that tells what it is. */
export function referenceLabel(appointmentId: string, length = REFERENCE_LENGTH): string {
  return `Cita …${appointmentReference(appointmentId, length)}`;
}

/**
 * The code of every appointment of a list. Normally the last 6 characters; when two different appointments of the list share
 * them, both are extended to 8, and again to 10... until they differ, so on that screen no code names two lines. A code that
 * is not shared stays short, and the short code a donor reads is always the end of the longer one staff sees. The result is
 * keyed by the ids as given.
 */
export function referencesOf(appointmentIds: readonly string[]): Map<string, string> {
  const unique = [...new Set(appointmentIds.map(compact))];
  const longest = unique.reduce((max, id) => Math.max(max, id.length), REFERENCE_LENGTH);
  const taken = new Map<number, Map<string, number>>();
  const usage = (length: number) => {
    let counts = taken.get(length);
    if (counts === undefined) {
      counts = new Map();
      for (const id of unique) counts.set(id.slice(-length), (counts.get(id.slice(-length)) ?? 0) + 1);
      taken.set(length, counts);
    }
    return counts;
  };

  const lengthOf = new Map<string, number>();
  for (const id of unique) {
    let length = REFERENCE_LENGTH;
    while (length < longest && (usage(length).get(id.slice(-length)) ?? 0) > 1) length += REFERENCE_STEP;
    lengthOf.set(id, length);
  }
  return new Map(appointmentIds.map((id) => [id, appointmentReference(id, lengthOf.get(compact(id)))]));
}
