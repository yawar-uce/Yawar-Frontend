import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

// The mock specs must take `test` from the fixtures file (web/e2e-mock/fixtures.ts), which asserts the contract guard after
// each test. Every other way of importing Playwright's own `test` has to be refused by the lint rule of eslint.config.js.
const eslint = new ESLint({ cwd: new URL('..', import.meta.url).pathname });

async function messages(filePath, code) {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter((message) => message.ruleId === 'no-restricted-imports');
}

describe('the mock specs import test from the fixtures', () => {
  it.each([
    ["import { test } from '@playwright/test';"],
    ["import { test as base, expect } from '@playwright/test';"],
    ["import test from '@playwright/test';"],
    ["import * as playwright from '@playwright/test';"],
  ])('refuses %s in a mock spec', async (code) => {
    expect(await messages('web/e2e-mock/example.mock.spec.ts', code)).toHaveLength(1);
    expect(await messages('desktop/e2e-mock/example.mock.spec.ts', code)).toHaveLength(1);
    expect(await messages('mobile/e2e-mock/example.mock.spec.ts', code)).toHaveLength(1);
  });

  it('accepts the types, expect and the fixtures file', async () => {
    expect(await messages('web/e2e-mock/example.mock.spec.ts', "import { expect, type Page } from '@playwright/test';\nvoid expect; void (0 as unknown as Page);")).toEqual([]);
    expect(await messages('web/e2e-mock/example.mock.spec.ts', "import { test } from './fixtures';\nvoid test;")).toEqual([]);
  });

  it('leaves the fixtures file and scratch files alone', async () => {
    expect(await messages('web/e2e-mock/fixtures.ts', "import { test as base } from '@playwright/test';\nvoid base;")).toEqual([]);
    expect(await messages('web/e2e-mock/zz-shots.tmp.spec.ts', "import { test } from '@playwright/test';\nvoid test;")).toEqual([]);
  });
});
