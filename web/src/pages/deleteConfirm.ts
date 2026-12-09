/** Lowercase and trimmed, so "  ANA@Example.test " matches "ana@example.test". */
export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/** True when the typed email is the account's, ignoring case and surrounding spaces. */
export function emailMatches(typed: string, expected: string | undefined): boolean {
  const wanted = normalizeEmail(expected ?? '');
  return wanted !== '' && normalizeEmail(typed) === wanted;
}
