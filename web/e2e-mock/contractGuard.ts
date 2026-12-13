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
