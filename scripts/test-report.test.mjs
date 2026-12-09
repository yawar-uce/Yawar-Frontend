// The test report of a ci run (YAW-223): jobs with their reason, skipped Vitest tests one by one, e2e not executed in CI.
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MARKER, cli, listE2e, parseVitest, renderReport, skipReason } from './test-report.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
let dir;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'test-report-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const write = (name, content) => {
  mkdirSync(join(dir, name, '..'), { recursive: true });
  writeFileSync(join(dir, name), typeof content === 'string' ? content : JSON.stringify(content));
  return join(dir, name);
};

const vitestReport = {
  numTotalTests: 4,
  numPassedTests: 2,
  numFailedTests: 0,
  testResults: [
    {
      name: '/repo/shared/src/api.test.ts',
      assertionResults: [
        { fullName: 'api adds the token', title: 'adds the token', status: 'passed' },
        { fullName: 'api retries once', title: 'retries once', status: 'skipped' },
      ],
    },
    {
      name: '/repo/web/src/App.test.tsx',
      assertionResults: [
        { fullName: 'App renders', title: 'renders', status: 'passed' },
        { fullName: 'App later', title: 'later', status: 'todo' },
      ],
    },
  ],
};

describe('parseVitest', () => {
  it('lists every skipped and todo test with its file, one by one', () => {
    const result = parseVitest(vitestReport, '/repo');
    expect(result).toMatchObject({ total: 4, passed: 2, failed: 0 });
    expect(result.skipped).toEqual([
      { file: 'shared/src/api.test.ts', name: 'api retries once', status: 'skipped' },
      { file: 'web/src/App.test.tsx', name: 'App later', status: 'todo' },
    ]);
  });

  it('is null without a report and tolerates an empty one', () => {
    expect(parseVitest(null)).toBeNull();
    expect(parseVitest({})).toEqual({ total: 0, passed: 0, failed: 0, skipped: [] });
    expect(parseVitest({ testResults: [{ name: 'a.test.ts', assertionResults: [{ title: 'only title', status: 'pending' }] }] }).skipped[0]).toMatchObject({
      file: 'a.test.ts',
      name: 'only title',
    });
  });
});

describe('listE2e', () => {
  it('reads the title of every Playwright test of the repository', () => {
    const specs = listE2e(root);
    expect(specs.map((spec) => spec.file)).toEqual(expect.arrayContaining(['web/e2e/donor.spec.ts', 'desktop/e2e/login.spec.ts', 'mobile/e2e/login.spec.ts']));
    const web = specs.find((spec) => spec.file === 'web/e2e/donor.spec.ts');
    expect(web.tests.length).toBeGreaterThan(5);
    expect(web.tests.some((title) => title.startsWith('hu01_sc1'))).toBe(true);
  });

  it('ignores folders without e2e and files that are not specs', () => {
    write('a/e2e/x.spec.ts', "test('first', async () => {});\ntest.skip(\"second\", async () => {});\ntest.describe.configure({ mode: 'serial' });\n");
    write('a/e2e/helper.ts', "test('not a spec', () => {});");
    write('b/readme.md', 'x');
    write('loose.txt', 'x');
    expect(listE2e(dir)).toEqual([{ workspace: 'a', file: 'a/e2e/x.spec.ts', tests: ['first', 'second'] }]);
  });
});

describe('skipReason', () => {
  const base = { event: 'push', ref: 'refs/heads/dev', partial: false, outputs: { desktop: 'true', mobile: 'true' }, results: { ci: 'success' } };

  it.each([
    ['publish', base, 'runs only on a push to qa'],
    ['app-target', base, 'runs only on a push to qa'],
    ['publish', { ...base, ref: 'refs/heads/qa' }, 'condition of the job not met'],
    ['desktop', { ...base, partial: true }, 'partial promotion'],
    ['android', { ...base, results: { ci: 'failure' } }, 'ci did not succeed'],
    ['desktop', { ...base, ref: 'refs/heads/production' }, 'production is not built'],
    ['desktop', { ...base, outputs: { desktop: 'false' } }, 'the desktop workspace is not affected'],
    ['android', { ...base, outputs: { mobile: 'false' } }, 'the mobile workspace is not affected'],
    ['android', { ...base, results: { ci: 'success', 'app-target': 'failure' } }, 'app-target failed'],
    ['android', base, 'condition of the job not met'],
  ])('%s: %j', (name, ctx, expected) => {
    expect(skipReason(name, ctx)).toContain(expected);
  });
});

describe('renderReport', () => {
  const jobs = [
    { name: 'ci', conclusion: 'failure', steps: [{ name: 'Install, lint and test', conclusion: 'failure' }, { name: 'Trivy', conclusion: 'skipped' }] },
    { name: 'publish', conclusion: 'skipped', steps: [] },
    { name: 'desktop', conclusion: 'success', steps: [] },
    { name: 'android', conclusion: 'cancelled', steps: [] },
    { name: 'app-target', conclusion: null, status: 'in_progress', steps: [] },
    { name: 'test-report', conclusion: null, steps: [] },
  ];
  const ctx = { event: 'pull_request', ref: 'refs/pull/1/merge', partial: false, outputs: {}, results: { ci: 'failure' } };
  const e2e = [{ workspace: 'web', file: 'web/e2e/donor.spec.ts', tests: ['one', 'two'] }];

  it('says what ran, what was skipped and why, what failed and where', () => {
    const text = renderReport({ jobs, ctx, vitest: parseVitest(vitestReport, '/repo'), e2e, sha: 'abcdef1234', runUrl: 'https://example.test/run' });
    expect(text.startsWith(MARKER)).toBe(true);
    expect(text).toContain('Jobs: 1 ran and passed, 1 skipped, 1 failed');
    expect(text).toContain('| `ci` | ❌ failed | failed step: Install, lint and test |');
    expect(text).toContain('| `publish` | ⏭️ skipped | ci did not succeed |');
    expect(text).toContain('| `android` | 🚫 cancelled | the run was cancelled |');
    expect(text).toContain('| `app-target` | in_progress |  |');
    expect(text).not.toContain('`test-report`');
    expect(text).toContain('Skipped steps of `ci`:\n- Trivy');
    expect(text).toContain('Commit `abcdef1` · [run](https://example.test/run)');
  });

  it('lists the skipped Vitest tests one by one', () => {
    const text = renderReport({ jobs, ctx, vitest: parseVitest(vitestReport, '/repo'), e2e });
    expect(text).toContain('2 passed, 0 failed, 2 skipped of 4 tests.');
    expect(text).toContain('- `shared/src/api.test.ts` › api retries once (skipped)');
    expect(text).toContain('- `web/src/App.test.tsx` › App later (todo)');
  });

  it('says so when no test was skipped or Vitest did not run', () => {
    const none = parseVitest({ numTotalTests: 1, numPassedTests: 1, testResults: [] });
    expect(renderReport({ jobs, ctx, vitest: none, e2e })).toContain('No skipped tests.');
    expect(renderReport({ jobs, ctx, vitest: null, e2e })).toContain('No Vitest report: the test step did not run');
  });

  it('lists every Playwright test as not executed in CI', () => {
    const text = renderReport({ jobs, ctx, vitest: null, e2e });
    expect(text).toContain('### Playwright end-to-end tests: not executed in CI');
    expect(text).toContain('2 tests in 1 specs');
    expect(text).toContain('- `web/e2e/donor.spec.ts`\n  - one: not executed in CI\n  - two: not executed in CI');
  });

  it('explains a partial promotion', () => {
    const text = renderReport({ jobs, ctx: { ...ctx, partial: true, part: '2' }, vitest: null, e2e });
    expect(text).toContain('Partial promotion to production (part 2): gitleaks');
    expect(renderReport({ jobs, ctx: { ...ctx, partial: true }, vitest: null, e2e })).toContain('Partial promotion to production: gitleaks');
  });
});

describe('cli', () => {
  it('builds the report from the files of the workflow', () => {
    const jobs = write('jobs.json', [{ name: 'ci', conclusion: 'success', steps: [] }, { name: 'publish', conclusion: 'skipped', steps: [] }]);
    const needs = write('needs.json', { ci: { result: 'success', outputs: { partial: 'true', part: '1' } }, publish: { result: 'skipped', outputs: {} } });
    const vitest = write('vitest.json', { ...vitestReport, testResults: [{ name: join(dir, 'x.test.ts'), assertionResults: [{ fullName: 'x skipped', status: 'skipped' }] }] });
    write('web/e2e/a.spec.ts', "test('one', async () => {});");
    const text = cli(['--jobs', jobs, '--needs', needs, '--vitest', vitest, '--root', dir, '--event', 'pull_request', '--ref', 'refs/pull/9/merge', '--sha', 'abc1234', '--run-url', 'u']);
    expect(text).toContain('| `publish` | ⏭️ skipped | partial promotion to production');
    expect(text).toContain('Partial promotion to production (part 1)');
    expect(text).toContain('- `x.test.ts` › x skipped (skipped)');
    expect(text).toContain('- `web/e2e/a.spec.ts`');
  });

  it('copes with missing files', () => {
    const text = cli(['--root', dir, '--jobs', join(dir, 'missing.json')]);
    expect(text).toContain('No Vitest report');
    expect(text).toContain('0 tests in 0 specs');
  });
});

describe('post-report.sh', () => {
  const script = join(root, '.github', 'scripts', 'post-report.sh');
  const post = (answer, file) => {
    const bin = join(dir, 'bin');
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, 'gh'), '#!/bin/sh\necho "$@" >> "$GH_LOG"\nprintf "%s\\n" "$GH_ANSWER"\n');
    chmodSync(join(bin, 'gh'), 0o755);
    const log = join(dir, 'gh.log');
    writeFileSync(log, '');
    const result = spawnSync('bash', [script, '7', file], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, GITHUB_REPOSITORY: 'yawar-uce/Yawar-Frontend', GH_ANSWER: answer, GH_LOG: log },
    });
    return { ...result, calls: readFileSync(log, 'utf8') };
  };

  it('creates the comment the first time and updates the same one afterwards', () => {
    const file = write('report.md', `${MARKER}\n## Test report\n`);
    const first = post('', file);
    expect(first.status).toBe(0);
    expect(first.calls).toContain('-X POST repos/yawar-uce/Yawar-Frontend/issues/7/comments');
    const again = post('4242', file);
    expect(again.status).toBe(0);
    expect(again.calls).toContain('-X PATCH repos/yawar-uce/Yawar-Frontend/issues/comments/4242');
    expect(again.calls).not.toContain('-X POST');
  });

  it('refuses a file without the marker', () => {
    const result = post('', write('plain.md', 'no marker'));
    expect(result.status).toBe(1);
    expect(result.calls).toBe('');
  });
});
