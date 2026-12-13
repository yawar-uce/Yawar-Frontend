// What the simulated backends serve must match the OpenAPI snapshots of contracts/. Each backend (mockBackend.ts,
// appointmentsBackend.ts) validates every body it serves and reports what does not match here; `fixtures.ts` asserts, after
// EVERY test of every mock spec (web, desktop and mobile), that nothing was reported. A spec cannot forget to check, and a
// field the contract does not know fails the test that served it, whoever wrote it.

const reported: string[] = [];

/** A body that did not match its schema: `where` says which operation served it. */
export function reportViolation(contract: string, where: string, problem: string): void {
  reported.push(`${contract} ${where}: ${problem}`);
}

/** The violations since the last call (the fixture empties the list before and after each test). */
export function takeViolations(): string[] {
  return reported.splice(0);
}

/** The slice of an OpenAPI document the check below reads. */
interface SchemaHolder {
  components?: { schemas?: Record<string, { properties?: Record<string, { enum?: unknown[] }> } | undefined> };
}

/**
 * The snapshot of ms-donors types sex, preferredChannel and bloodType as ["string", "null"] but leaves null out of their `enum`
 * (contracts/README.md, ms-donors question 4), so a strict reading refuses a profile that has not been completed. The mock
 * lets that one known gap through. This throws as soon as the snapshot lists null in any of those enums, so the filter cannot
 * outlive the gap: the person who vendors the fixed contract is told to delete it.
 */
export function assertEnumNullGapStillOpen(document: SchemaHolder, schema: string, members: readonly string[]): void {
  const fixed = members.filter((member) => document.components?.schemas?.[schema]?.properties?.[member]?.enum?.includes(null));
  if (fixed.length > 0) {
    throw new Error(
      `The snapshot of ms-donors now lists null in the enum of ${schema}.${fixed.join(', ')}: the gap is closed. ` +
        'Delete isEnumNullGap in mockBackend.ts and its uses (and the note in contracts/README.md), so the mock is strict again.',
    );
  }
}
