import { expect, test as base } from '@playwright/test';
import { takeViolations } from './contractGuard';

/**
 * The `test` of every mock spec (web, desktop and mobile). An automatic fixture asserts, after each test, that the simulated
 * backends served nothing that breaks the contracts of contracts/ (see contractGuard.ts), so no spec has to remember to ask.
 *
 * Two holes are closed. A route handler that is still running when the test body ends would report after the check: the
 * fixture removes the routes and waits for the handlers in flight (`unrouteAll` with `behavior: 'wait'`) before it looks.
 * And a violation that is already pending when a test STARTS (a late handler of the previous test in the same worker) fails
 * that test instead of being thrown away, so it cannot hide in the gap between two tests.
 */
export const test = base.extend<{ contractGuard: void }>({
  contractGuard: [
    async ({ page }, use) => {
      expect(takeViolations(), 'a violation was pending when the test started (a late request of the previous test)').toEqual([]);
      await use();
      await page.unrouteAll({ behavior: 'wait' });
      expect(takeViolations(), 'the simulated backend served something the contract does not allow').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
