import { expect, test as base } from '@playwright/test';
import { takeViolations } from './contractGuard';

/**
 * The `test` of every mock spec (web, desktop and mobile). An automatic fixture asserts, after each test, that the simulated
 * backends served nothing that breaks the contracts of contracts/ (see contractGuard.ts), so no spec has to remember to ask.
 */
export const test = base.extend<{ contractGuard: void }>({
  contractGuard: [
    // eslint-disable-next-line no-empty-pattern -- Playwright reads the fixtures a fixture needs from the destructuring.
    async ({}, use) => {
      takeViolations();
      await use();
      expect(takeViolations(), 'the simulated backend served something the contract does not allow').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
