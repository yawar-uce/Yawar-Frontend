import { expect, test as base } from '@playwright/test';
import { takeViolations } from './contractGuard';

/** How long the teardown waits for handlers in flight before it gives up on the ones that never settle. */
const SETTLE_MS = 2000;

/**
 * The `test` of every mock spec (web, desktop and mobile). An automatic fixture asserts, after each test, that the simulated
 * backends served nothing that breaks the contracts of contracts/ (see contractGuard.ts), so no spec has to remember to ask.
 *
 * Three holes are closed. A route handler that is still running when the test body ends would report after the check: the
 * fixture removes the routes and waits for the handlers in flight (`unrouteAll` with `behavior: 'wait'`, bounded to 2 s because a handler stuck on
 * purpose never settles) before it looks.
 * A violation that is already pending when a test STARTS (a late handler of the previous test in the same worker) fails
 * that test instead of being thrown away, so it cannot hide in the gap between two tests.
 * And a violation that arrives after the LAST test of a worker has no next test to fail: a worker-scoped fixture looks once more
 * when the worker shuts down, so it is not lost either.
 */
export const test = base.extend<{ contractGuard: void }, { lastViolations: void }>({
  lastViolations: [
    // Playwright reads the fixtures a callback needs from its first parameter, which must be a destructuring pattern.
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      await use();
      expect(takeViolations(), 'a violation arrived after the last test of the worker (a late request)').toEqual([]);
    },
    { scope: 'worker', auto: true },
  ],
  contractGuard: [
    async ({ page }, use) => {
      expect(takeViolations(), 'a violation was pending when the test started (a late request of the previous test)').toEqual([]);
      await use();
      // A handler that is stuck on purpose (a Keycloak that never answers) never settles: waiting for it would hang the
      // teardown, so the wait is bounded and the routes are then removed without waiting.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), SETTLE_MS);
      });
      const settled = await Promise.race([page.unrouteAll({ behavior: 'wait' }).then(() => true), timeout]);
      clearTimeout(timer);
      if (!settled) await page.unrouteAll({ behavior: 'ignoreErrors' });
      expect(takeViolations(), 'the simulated backend served something the contract does not allow').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
