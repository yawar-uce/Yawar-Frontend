// Promotion of production in parts (YAW-223): the branch-guard check of a release/production-<n> branch, and the
// rule that only the last part (qa -> production) gets a version, a tag and a Release.
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));
const scripts = join(root, '.github', 'scripts');
const workflow = (name) => readFileSync(join(root, '.github', 'workflows', name), 'utf8');

const identity = {
  GIT_AUTHOR_NAME: 'test',
  GIT_AUTHOR_EMAIL: 'test@example.test',
  GIT_COMMITTER_NAME: 'test',
  GIT_COMMITTER_EMAIL: 'test@example.test',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
};

let dir;
let repo;
let bin;

const git = (...args) => execFileSync('git', args, { cwd: repo, env: { ...process.env, ...identity }, encoding: 'utf8' }).trim();
const write = (name, content) => {
  mkdirSync(join(repo, name, '..'), { recursive: true });
  writeFileSync(join(repo, name), content);
};
const commit = (message) => {
  git('add', '-A');
  git('commit', '-q', '-m', message);
  return git('rev-parse', 'HEAD');
};

// A fake gh that prints what the test says GitHub answered (the --jq filter is GitHub's job, not the script's).
const run = (script, args, gh, extra = {}) =>
  spawnSync('bash', [join(scripts, script), ...args], {
    cwd: repo,
    encoding: 'utf8',
    env: {
      ...process.env,
      ...identity,
      PATH: `${bin}:${process.env.PATH}`,
      GITHUB_REPOSITORY: 'yawar-uce/Yawar-Frontend',
      QA_REF: 'qa',
      PRODUCTION_REF: 'production',
      GH_ANSWER: gh,
      ...extra,
    },
  });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'release-parts-'));
  repo = join(dir, 'repo');
  bin = join(dir, 'bin');
  mkdirSync(repo);
  mkdirSync(bin);
  writeFileSync(join(bin, 'gh'), '#!/bin/sh\nprintf "%s\\n" "$GH_ANSWER"\n');
  chmodSync(join(bin, 'gh'), 0o755);

  git('init', '-q', '-b', 'production');
  write('a.txt', 'a\n');
  write('b.txt', 'b\n');
  write('old.txt', 'old\n');
  write('dir/c.txt', 'c\n');
  commit('production');
  git('switch', '-q', '-c', 'qa');
  write('a.txt', 'a in qa\n');
  write('b.txt', 'b in qa\n');
  write('d.txt', 'd in qa\n');
  rmSync(join(repo, 'old.txt'));
  commit('qa moves on');
  git('switch', '-q', '-c', 'release/production-1', 'production');
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('check-release-part.sh', () => {
  const guard = (gh = 'completed success') => run('check-release-part.sh', [git('rev-parse', 'HEAD')], gh);

  it('passes with a subset of qa, deletions included', () => {
    git('checkout', 'qa', '--', 'a.txt', 'd.txt');
    git('rm', '-q', 'old.txt');
    commit('part 1');
    const result = guard();
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('All 3 changed files are identical to qa');
  });

  it('fails when a file differs from qa', () => {
    git('checkout', 'qa', '--', 'a.txt');
    write('b.txt', 'b edited by hand\n');
    commit('part 1');
    const result = guard();
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('b.txt is not identical to qa');
    expect(result.stdout).not.toContain('a.txt is not identical');
  });

  it('fails for a file that qa does not have', () => {
    write('extra.txt', 'not in qa\n');
    commit('extra');
    const result = guard();
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('extra.txt is not identical to qa');
  });

  it('fails for a file deleted here but still in qa', () => {
    git('rm', '-q', 'dir/c.txt');
    commit('delete');
    const result = guard();
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('dir/c.txt is not identical to qa');
  });

  it('fails when the branch changes nothing', () => {
    const result = guard();
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('does not change anything');
  });

  it.each(['completed failure', 'in_progress null', 'null null', ''])('fails when ci on qa is %j', (answer) => {
    git('checkout', 'qa', '--', 'a.txt');
    commit('part 1');
    const result = guard(answer);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('is not green');
  });
});

describe('promotion-kind.sh', () => {
  it.each([
    ['release/production-1', 'partial'],
    ['release/production-12', 'partial'],
    ['qa', 'full'],
    ['release/production-x', 'full'],
    ['feature/release/production-1', 'full'],
    ['release/production-1-extra', 'full'],
  ])('tells the branch %s apart: %s', (branch, kind) => {
    expect(run('promotion-kind.sh', ['pr', branch], '').stdout.trim()).toBe(kind);
  });

  it('asks GitHub for the pull request of a commit and fails when there is none', () => {
    expect(run('promotion-kind.sh', ['commit', 'abc'], 'release/production-2').stdout.trim()).toBe('partial');
    expect(run('promotion-kind.sh', ['commit', 'abc'], 'qa').stdout.trim()).toBe('full');
    expect(run('promotion-kind.sh', ['commit', 'abc'], '').status).toBe(1);
  });
});

describe('release-version.sh', () => {
  const version = (gh) => {
    git('switch', '-q', 'production');
    return run('release-version.sh', [git('rev-parse', 'HEAD')], gh);
  };

  it('gives no version, so no tag and no Release, to every part but the last', () => {
    expect(version('release/production-1').stdout.trim()).toBe('');
    expect(version('release/production-2').stdout.trim()).toBe('');
    expect(version('release/production-2').status).toBe(0);
  });

  it('gives v1.0.0 to the qa -> production promotion', () => {
    expect(version('qa').stdout.trim()).toBe('v1.0.0');
  });
});

describe('ci-plan.sh', () => {
  const plan = (env, gh = 'completed success') => {
    writeFileSync(join(bin, 'turbo'), '#!/bin/sh\nprintf \'{"packages":{"items":[{"name":"@yawar/desktop"}]}}\\n\'\n');
    chmodSync(join(bin, 'turbo'), 0o755);
    const result = run('ci-plan.sh', [], gh, { TURBO: join(bin, 'turbo'), ...env });
    const outputs = Object.fromEntries(
      result.stdout.split('\n').filter(Boolean).map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
    );
    return { result, outputs };
  };
  const release = (part) => ({ EVENT: 'pull_request', BASE_REF: 'production', HEAD_REF: `release/production-${part}` });

  // A part is a branch from production with some files: the plan reads the paths, not the number of the part.
  const part = (number, files, extra = {}) => {
    const base = git('rev-parse', 'production');
    git('switch', '-q', '-C', `release/production-${number}`, 'production');
    for (const file of files) write(file, `${file}\n`);
    commit(`part ${number}`);
    return plan({ ...release(number), BASE: base, ...extra });
  };

  const entries = (outputs, kind) => JSON.parse(outputs.suites).filter((entry) => entry.kind === kind);
  const suitesOf = (outputs) => entries(outputs, 'test').map((entry) => entry.suite);
  const buildsOf = (outputs) => entries(outputs, 'build').map((entry) => entry.suite);

  it('a part works on the commit of qa and builds the apps of the packages it touches', () => {
    const { result, outputs } = part(1, ['package.json', '.github/workflows/ci.yml', 'shared/src/a.ts', 'desktop/src/b.js']);
    expect(result.status, result.stderr).toBe(0);
    expect(outputs).toMatchObject({
      partial: 'true',
      part: '1',
      ref: git('rev-parse', 'qa'),
      desktop: 'true',
      mobile: 'false',
      build_desktop: 'true',
      build_android: 'false',
      turbo_args: '--filter=@yawar/shared --filter=@yawar/desktop',
    });
  });

  it('a part with web builds no app', () => {
    const { outputs } = part(3, ['web/src/a.ts', 'web/src/a.tsx']);
    expect(outputs).toMatchObject({ partial: 'true', part: '3', build_desktop: 'false', build_android: 'false', turbo_args: '--filter=@yawar/web' });
  });

  it('a part with only mobile builds the android app', () => {
    const { outputs } = part(4, ['mobile/src/a.ts']);
    expect(outputs).toMatchObject({ mobile: 'true', build_android: 'true', build_desktop: 'false', turbo_args: '--filter=@yawar/mobile' });
  });

  it('a part with only docs still builds the smallest workspace', () => {
    const { outputs } = part(2, ['docs/a.md']);
    expect(outputs).toMatchObject({ turbo_args: '--filter=@yawar/shared' });
  });

  it('a part with shared and desktop plans their tests and, for the app, the screens it shows and the load of the web it loads', () => {
    const { outputs } = part(1, ['package.json', 'shared/src/a.ts', 'desktop/src/b.js']);
    expect(suitesOf(outputs)).toEqual(['unit', 'functional', 'e2e-desktop', 'load']);
    const [unit, functional] = entries(outputs, 'test');
    expect(unit).toMatchObject({ flags: '--project shared --project desktop --project scripts', coverage: false });
    expect(functional.flags).toBe('--project web-screens --project shared-functional');
    expect(Object.keys(JSON.parse(outputs.not_applicable))).toEqual([]);
  });

  it('a part with web plans the web suites, and the load test only with the files of the web image', () => {
    const withoutImage = part(2, ['web/src/a.ts', 'web/src/a.tsx']);
    expect(suitesOf(withoutImage.outputs)).toEqual(['unit', 'functional', 'e2e-web']);
    expect(entries(withoutImage.outputs, 'test')[0].flags).toBe('--project web-logic');
    expect(JSON.parse(withoutImage.outputs.not_applicable).load).toContain('web/Dockerfile with web/nginx.conf');

    const withImage = part(3, ['web/Dockerfile', 'web/nginx.conf', 'web/src/a.ts']);
    expect(suitesOf(withImage.outputs)).toEqual(['unit', 'functional', 'e2e-web', 'load']);
    expect(JSON.parse(withImage.outputs.not_applicable)).toEqual({});
  });

  it('a part with only mobile plans the four kinds of tests: unit of mobile, the screens, the e2e of mobile and the load', () => {
    const { outputs } = part(4, ['mobile/src/a.ts']);
    expect(suitesOf(outputs)).toEqual(['unit', 'functional', 'e2e-mobile', 'load']);
    expect(entries(outputs, 'test')[0]).toMatchObject({ suite: 'unit', flags: '--project mobile', coverage: false });
    expect(entries(outputs, 'test')[1].flags).toBe('--project web-screens');
    expect(Object.keys(JSON.parse(outputs.not_applicable))).toEqual([]);
  });

  it('a part brings a build job only for the app it brings, on the system that builds it', () => {
    const withDesktop = part(1, ['desktop/src/a.js', 'shared/src/a.ts']).outputs;
    expect(buildsOf(withDesktop)).toEqual(['build-desktop']);
    expect(JSON.parse(withDesktop.suites).find((entry) => entry.suite === 'build-desktop').os).toBe('windows-latest');
    expect(buildsOf(part(2, ['web/src/a.ts']).outputs)).toEqual([]);
    expect(buildsOf(part(3, ['mobile/src/a.ts']).outputs)).toEqual(['build-android']);
    expect(buildsOf(part(4, ['desktop/src/a.js', 'mobile/src/a.ts']).outputs)).toEqual(['build-desktop', 'build-android']);
  });

  it('a part with only docs plans no test and no build, so no job is created', () => {
    const { outputs } = part(2, ['docs/a.md']);
    expect(outputs.suites).toBe('[]');
    expect(Object.keys(JSON.parse(outputs.not_applicable))).toEqual(['unit', 'functional', 'e2e', 'load']);
  });

  it('the plan names the kind of each suite so its check is "Results / <report>"', () => {
    const { outputs } = part(5, ['web/src/a.ts', 'desktop/src/a.js', 'mobile/src/a.ts']);
    expect(entries(outputs, 'test').map((entry) => entry.report)).toEqual(['unit', 'functional', 'e2e web', 'e2e desktop', 'e2e mobile', 'load (k6)']);
  });

  it('the last part (qa -> production) is a normal promotion that builds what it touches', () => {
    const base = git('rev-parse', 'production');
    git('switch', '-q', '-C', 'last', 'production');
    write('mobile/src/a.ts', 'm\n');
    write('web/src/a.ts', 'w\n');
    commit('last');
    const { outputs } = plan({ EVENT: 'pull_request', BASE_REF: 'production', HEAD_REF: 'qa', BASE: base });
    expect(outputs).toMatchObject({
      partial: 'false',
      ref: '',
      build_android: 'true',
      build_desktop: 'false',
      turbo_args: '--filter=@yawar/web --filter=@yawar/mobile',
    });
    expect(suitesOf(outputs)).toEqual(['unit', 'functional', 'e2e-web', 'e2e-mobile', 'load']);
  });

  it.each(['completed failure', 'in_progress null', 'null null', ''])('fails when a workflow of qa is %j', (answer) => {
    const { result } = plan(release(1), answer);
    expect(result.status, answer).toBe(1);
    expect(result.stderr).toContain('is not green');
  });

  it('fails when qa is unknown', () => {
    const unknown = plan({ ...release(1), QA_REF: 'no-such-branch' });
    expect(unknown.result.status).toBe(1);
    expect(unknown.result.stderr).toContain('Cannot find no-such-branch');
  });

  it('checks both the ci and the qa workflow of qa', () => {
    writeFileSync(join(bin, 'gh'), '#!/bin/sh\necho "$2" >> "$CALLS"\nprintf "completed success\\n"\n');
    const calls = join(dir, 'gh.log');
    plan({ ...release(1), CALLS: calls });
    expect(readFileSync(calls, 'utf8')).toMatch(/workflows\/ci\.yml\/runs[\s\S]*workflows\/qa\.yml\/runs/);
  });

  it('a change to dev or qa runs every suite with coverage, whatever it touches', () => {
    const { outputs } = plan({ EVENT: 'pull_request', BASE_REF: 'dev', HEAD_REF: 'feature', BASE: git('rev-parse', 'production') });
    expect(suitesOf(outputs)).toEqual(['unit', 'functional', 'e2e-web', 'e2e-desktop', 'e2e-mobile', 'load']);
    expect(entries(outputs, 'test').every((entry) => entry.coverage === true)).toBe(true);
    // The unit job of the whole regression runs every Vitest project that holds unit tests, mobile among them.
    expect(entries(outputs, 'test')[0].flags).toBe('--project shared --project desktop --project mobile --project scripts --project web-logic');
  });

  it('a normal pull request builds what changed and works on its own commit', () => {
    const base = git('rev-parse', 'production');
    const { outputs } = plan({ EVENT: 'pull_request', BASE_REF: 'dev', HEAD_REF: 'feature', BASE: base });
    expect(outputs).toMatchObject({
      partial: 'false',
      ref: '',
      desktop: 'true',
      mobile: 'false',
      build_desktop: 'true',
      build_android: 'false',
      turbo_args: '--affected',
      scm_base: base,
    });
  });

  it('does not build the apps in ci on a push to qa (qa.yml does it there) and runs every suite', () => {
    const { outputs } = plan({ EVENT: 'push', GITHUB_REF: 'refs/heads/qa', GITHUB_SHA: git('rev-parse', 'qa'), BASE: '0'.repeat(40) }, 'feature');
    expect(outputs).toMatchObject({ desktop: 'true', build_desktop: 'false', build_android: 'false', turbo_args: '' });
    expect(suitesOf(outputs)).toHaveLength(6);
    expect(buildsOf(outputs)).toEqual([]);
  });

  it('does not build the apps in ci on a push to production, and chooses its tests by the files like a pull request', () => {
    const { outputs } = plan({ EVENT: 'push', GITHUB_REF: 'refs/heads/production', GITHUB_SHA: git('rev-parse', 'qa'), BASE: '0'.repeat(40) }, 'feature');
    expect(outputs).toMatchObject({ partial: 'false', build_desktop: 'false', build_android: 'false' });
    expect(suitesOf(outputs)).toEqual([]);
  });
});

describe('release-part.sh', () => {
  const fill = (dir, count, ext = 'ts') => {
    for (let i = 1; i <= count; i++) write(`${dir}/f${String(i).padStart(2, '0')}.${ext}`, `${dir} ${i}\n`);
  };
  // qa with 159 files that production does not have: base 36, desktop 12, web 48, mobile 63.
  const qaWith = (name, build) => {
    git('switch', '-q', 'production');
    for (const branch of ['release/production-1', name]) {
      try {
        git('branch', '-q', '-D', branch);
      } catch {
        // not there yet
      }
    }
    git('switch', '-q', '-c', name, 'production');
    build();
    commit(name);
    git('switch', '-q', 'production');
  };
  const big = () => {
    for (let i = 1; i <= 9; i++) write(`root${i}.json`, `${i}\n`);
    fill('.github/workflows', 13, 'yml');
    write('docs/BRANCHING.md', 'docs\n');
    fill('scripts', 4, 'mjs');
    fill('shared/src', 9);
    fill('desktop/src', 12, 'js');
    fill('web/src', 48);
    fill('mobile/src', 63);
  };
  const script = (args, env = {}) =>
    spawnSync('bash', [join(root, 'scripts', 'release-part.sh'), ...args], {
      cwd: repo,
      encoding: 'utf8',
      env: { ...process.env, ...identity, QA_REF: 'big', PRODUCTION_REF: 'production', NO_FETCH: '1', MERGED_PARTS: '0', ...env },
    });

  it('cuts the 159 files into 3 parts, one per app: web, mobile and desktop, the last one', () => {
    qaWith('big', big);
    const result = script(['--list']);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout.trim().split('\n')).toEqual([
      'part 1 of 3: 84 files, web (CI and config, shared and web)',
      'part 2 of 3: 63 files, mobile',
      'part 3 of 3: 12 files, desktop (the qa -> production pull request)',
    ]);
  });

  it('keeps an app whole in its part, whatever its size, and other paths go with web', () => {
    qaWith('many', () => {
      fill('web/src', 120);
      write('load-tests/web.js', 'load\n');
      fill('mobile/src', 5);
    });
    expect(script(['--list'], { QA_REF: 'many' }).stdout.trim().split('\n')).toEqual([
      'part 1 of 2: 121 files, web (web and other files)',
      'part 2 of 2: 5 files, mobile (the qa -> production pull request)',
    ]);
  });

  it('numbers the parts after the ones already merged, and a late file of CI goes up with web', () => {
    qaWith('late', () => {
      write('late.json', 'late\n');
      fill('web/src', 3);
      fill('mobile/src', 2);
    });
    expect(script(['--list'], { QA_REF: 'late', MERGED_PARTS: '2' }).stdout.trim().split('\n')).toEqual([
      'part 3 of 4: 4 files, web (CI and config and web)',
      'part 4 of 4: 2 files, mobile (the qa -> production pull request)',
    ]);
  });

  it('prepares part 1: a branch from production with web, CI and shared, identical to qa', () => {
    qaWith('big', big);
    const result = script([]);
    expect(result.status, result.stderr).toBe(0);
    expect(git('branch', '--show-current')).toBe('release/production-1');
    const files = git('diff', '--name-only', 'production', 'HEAD').split('\n');
    expect(files).toHaveLength(84);
    expect(files.filter((file) => file.startsWith('web/'))).toHaveLength(48);
    expect(files.filter((file) => file.startsWith('shared/'))).toHaveLength(9);
    expect(files.filter((file) => file.startsWith('desktop/') || file.startsWith('mobile/'))).toHaveLength(0);
    expect(() => git('diff', '--quiet', 'big', 'HEAD', '--', ...files)).not.toThrow();
    const subject = git('log', '-1', '--format=%s');
    expect(subject).toBe('🚀 release(production): part 1 of 3 — web');
    expect([...subject].length).toBeLessThanOrEqual(72);
  });

  it('prepares the parts that are branches at the same time, and refuses the last one and a branch that exists', () => {
    qaWith('big', big);
    try {
      git('branch', '-q', '-D', 'release/production-2');
    } catch {
      // not there yet
    }
    expect(script(['3']).stderr).toContain('is the last one');
    expect(script(['7']).stderr).toContain('is not one of the parts left');
    const mobile = script(['2']);
    expect(mobile.status, mobile.stderr).toBe(0);
    expect(git('log', '-1', '--format=%s')).toBe('🚀 release(production): part 2 of 3 — mobile');
    const files = git('diff', '--name-only', 'production', 'HEAD').split('\n');
    expect(files).toHaveLength(63);
    expect(files.every((file) => file.startsWith('mobile/'))).toBe(true);
    expect(script([]).status).toBe(0);
    expect(git('branch', '--show-current')).toBe('release/production-1');
    git('switch', '-q', 'production');
    expect(script([]).stderr).toContain('already exists');
    git('branch', '-q', '-D', 'release/production-2');
  });

  it('with only one app left, everything is the qa -> production pull request', () => {
    qaWith('small', () => fill('mobile/src', 50));
    const result = script([], { QA_REF: 'small' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('is the last one');
    expect(script(['--list'], { QA_REF: 'small' }).stdout.trim()).toBe('part 1 of 1: 50 files, mobile (the qa -> production pull request)');
  });
});

describe('require-tests.sh', () => {
  const junit = (suites) => `<?xml version="1.0"?>\n<testsuites>\n${suites.join('\n')}\n</testsuites>\n`;
  const suite = (tests, failures = 0, errors = 0, skipped = 0) =>
    `  <testsuite name="a" tests="${tests}" failures="${failures}" errors="${errors}" skipped="${skipped}"></testsuite>`;
  const check = (xml, name = 'unit') => {
    const file = join(dir, 'report.xml');
    if (xml !== null) writeFileSync(file, xml);
    return spawnSync('bash', [join(scripts, 'require-tests.sh'), file, name], { encoding: 'utf8' });
  };

  it('passes and prints the totals of a report with tests', () => {
    const result = check(junit([suite(5, 0, 0, 1), suite(7)]));
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('unit: 12 tests, 0 failed, 0 errors, 1 skipped');
  });

  it('fails when the suite ran no test, so a job can not be green without running tests', () => {
    for (const xml of [junit([]), junit([suite(0)]), '<testsuites tests="0"></testsuites>']) {
      const result = check(xml, 'e2e');
      expect(result.status, xml).toBe(1);
      expect(result.stdout).toMatch(/e2e: .*(no test|no test report)/);
    }
  });

  it('fails when the report is missing or empty', () => {
    expect(check(null, 'functional').status).toBe(1);
    writeFileSync(join(dir, 'report.xml'), '');
    expect(check(null, 'functional').stdout).toContain('no test report');
  });

  it('fails when a test failed or errored, or when every test was skipped', () => {
    expect(check(junit([suite(3, 1)])).stdout).toContain('1 tests failed');
    expect(check(junit([suite(3, 0, 2)])).status).toBe(1);
    expect(check(junit([suite(3, 0, 0, 3)])).stdout).toContain('every test was skipped');
  });
});

describe('test-suites.sh', () => {
  const suites = (files) => {
    const result = spawnSync('bash', [join(scripts, 'test-suites.sh'), ...(files === null ? ['--all'] : [])], { encoding: 'utf8', input: files === null ? '' : `${files.join('\n')}\n` });
    expect(result.status, result.stderr).toBe(0);
    return JSON.parse(result.stdout);
  };
  const names = (plan) => plan.suites.map((entry) => entry.suite);

  it('runs every suite, with coverage, when asked for all', () => {
    const plan = suites(null);
    expect(names(plan)).toEqual(['unit', 'functional', 'e2e-web', 'e2e-desktop', 'e2e-mobile', 'load']);
    expect(plan.suites.every((entry) => entry.coverage)).toBe(true);
    expect(plan.suites.find((entry) => entry.suite === 'unit').flags).toBe('--project shared --project desktop --project mobile --project scripts --project web-logic');
    expect(plan.not_applicable).toEqual({});
  });

  it.each([
    [['shared/src/api.ts'], ['unit', 'functional'], '--project shared', '--project shared-functional'],
    [['contracts/ms-appointments.openapi.yaml'], ['unit'], '--project shared', undefined],
    [['desktop/src/main.js'], ['unit', 'functional', 'e2e-desktop', 'load'], '--project desktop', '--project web-screens'],
    [['scripts/target.mjs'], ['unit'], '--project scripts', undefined],
    [['.github/workflows/ci.yml'], ['unit'], '--project scripts', undefined],
    [['package.json'], ['unit'], '--project scripts', undefined],
    [['web/src/a.ts'], ['unit', 'functional', 'e2e-web'], '--project web-logic', '--project web-screens'],
    [['mobile/src/a.ts'], ['unit', 'functional', 'e2e-mobile', 'load'], '--project mobile', '--project web-screens'],
    [['mobile/shell/backButton.js', 'desktop/src/main.js'], ['unit', 'functional', 'e2e-desktop', 'e2e-mobile', 'load'], '--project desktop --project mobile', '--project web-screens'],
  ])('the code of %j asks only for %j', (files, expected, unitFlags, functionalFlags) => {
    const plan = suites(files);
    expect(names(plan)).toEqual(expected);
    if (unitFlags) expect(plan.suites.find((entry) => entry.suite === 'unit').flags).toBe(unitFlags);
    if (functionalFlags) expect(plan.suites.find((entry) => entry.suite === 'functional').flags).toBe(functionalFlags);
    expect(plan.suites.every((entry) => entry.coverage === false)).toBe(true);
  });

  it('needs both files of the web image for the load test, not one', () => {
    expect(names(suites(['web/Dockerfile']))).not.toContain('load');
    expect(names(suites(['web/nginx.conf']))).not.toContain('load');
    expect(names(suites(['web/Dockerfile', 'web/nginx.conf']))).toContain('load');
  });

  it.each([
    'web/docker/yawar-security-headers.inc',
    'web/docker/40-yawar-config.sh',
    'scripts/precompress.mjs',
    'scripts/check-web-image.sh',
    'load-tests/web.js',
  ])('plans the load test for a change to %s alone: it is part of the web image or of its test', (path) => {
    expect(names(suites([path]))).toContain('load');
  });

  it('does not plan the load test for files that look alike but are not the image', () => {
    for (const path of ['scripts/precompress.test.mjs', 'scripts/check-bundle-size.mjs', 'web/src/docker/a.ts', 'docs/load-tests/web.md']) {
      expect(names(suites([path]))).not.toContain('load');
    }
  });

  it('gives the reason of each kind of test that does not apply, and nothing runs for docs', () => {
    const plan = suites(['docs/BRANCHING.md']);
    expect(plan.suites).toEqual([]);
    expect(Object.keys(plan.not_applicable)).toEqual(['unit', 'functional', 'e2e', 'load']);
    for (const reason of Object.values(plan.not_applicable)) expect(reason).toMatch(/^the part /);
  });
});

describe('test-evidence.sh', () => {
  const evidence = (paths, results) => {
    writeFileSync(join(dir, 'paths.txt'), `${paths.join('\n')}\n`);
    const check_runs = Object.entries(results).map(([report, title]) => ({ name: `Results / ${report}`, output: { title } }));
    writeFileSync(join(dir, 'runs.json'), JSON.stringify({ check_runs }));
    const result = spawnSync('bash', [join(scripts, 'test-evidence.sh'), join(dir, 'paths.txt'), join(dir, 'runs.json')], { encoding: 'utf8' });
    expect(result.status, result.stderr).toBe(0);
    return result.stdout;
  };

  it('counts the tests that were executed and gives the reason of each kind that does not apply', () => {
    const table = evidence(['shared/src/api.ts', 'scripts/target.mjs'], {
      unit: '82 passed, 0 failed and 1 skipped',
      functional: '14 passed, 0 failed and 0 skipped',
    });
    expect(table).toContain('| unit | executed, 83 tests (0 failed, 1 skipped) |');
    expect(table).toContain('| functional | executed, 14 tests (0 failed, 0 skipped) |');
    expect(table).toMatch(/\| e2e \| not applicable: the part brings no web, desktop or mobile app/);
    expect(table).toMatch(/\| load \(k6\) \| not applicable: the part does not bring web\/Dockerfile with web\/nginx\.conf/);
  });

  it('lists the e2e of each app and says pending for a result that is not there yet', () => {
    const table = evidence(['web/src/a.ts', 'mobile/src/a.ts'], { 'e2e web': '7 passed, 0 failed and 0 skipped' });
    expect(table).toContain('| e2e | web: executed, 7 tests (0 failed, 0 skipped); mobile: pending (no result yet) |');
    expect(table).toContain('| unit | pending (no result yet) |');
  });

  it('says not applicable for everything when the part brings no code to test', () => {
    const table = evidence(['docs/a.md'], {});
    expect(table.match(/not applicable/g)).toHaveLength(4);
    expect(table).not.toContain('executed');
  });
});

describe('the JUnit report of k6', () => {
  const report = async (data) => {
    vi.doMock('k6/http', () => ({ default: {} }));
    vi.doMock('k6', () => ({ check: () => {}, sleep: () => {} }));
    globalThis.__ENV = {};
    const { junit } = await import('../load-tests/web.js');
    const file = join(dir, 'load.xml');
    writeFileSync(file, junit(data));
    return spawnSync('bash', [join(scripts, 'require-tests.sh'), file, 'load (k6)'], { encoding: 'utf8' });
  };
  const data = (overrides = {}) => ({
    metrics: {
      http_reqs: { values: { count: 1500 } },
      http_req_duration: { thresholds: { 'p(95)<500': { ok: true } } },
      http_req_failed: { thresholds: { 'rate==0': { ok: true } } },
      checks: { thresholds: { 'rate==1': { ok: true } } },
      ...overrides.metrics,
    },
    root_group: { checks: [{ name: 'index is 200', passes: 500, fails: 0 }, { name: 'config.js is 200', passes: 500, fails: 0 }] },
    ...overrides.root,
  });

  it('turns the requests, the thresholds and the checks into cases that pass', async () => {
    const result = await report(data());
    expect(result.status, result.stdout).toBe(0);
    expect(result.stdout).toContain('load (k6): 6 tests, 0 failed');
  });

  it('fails a threshold that was crossed, a check that failed and a run with no request', async () => {
    const slow = await report(data({ metrics: { http_req_duration: { thresholds: { 'p(95)<500': { ok: false } } } } }));
    expect(slow.status).toBe(1);
    const failed = await report(data({ root: { root_group: { checks: [{ name: 'index is 200', passes: 1, fails: 2 }] } } }));
    expect(failed.status).toBe(1);
    const idle = await report(data({ metrics: { http_reqs: { values: { count: 0 } } } }));
    expect(idle.status).toBe(1);
    expect(idle.stdout).toContain('1 tests failed');
  });
});

describe('check-web-image.sh', () => {
  const checker = join(root, 'scripts', 'check-web-image.sh');

  it('has a bound on every curl', () => {
    const lines = readFileSync(checker, 'utf8').split('\n').filter((line) => /\bcurl\b/.test(line) && !line.trimStart().startsWith('#'));
    // The only direct call is inside curl_, which adds the two bounds; every other request goes through curl_.
    expect(lines).toEqual([expect.stringContaining('--connect-timeout 3 --max-time 20')]);
    expect(readFileSync(checker, 'utf8')).toContain('curl_ -s');
  });

  it('writes its expectations as JUnit, and a failed one fails require-tests', () => {
    const file = join(dir, 'web-image.xml');
    // Nothing listens on port 1: the page cannot be read, which is one failed expectation.
    const run = spawnSync('bash', [checker, 'http://127.0.0.1:1'], { encoding: 'utf8', env: { ...process.env, JUNIT_FILE: file } });
    expect(run.status).toBe(1);
    const xml = readFileSync(file, 'utf8');
    expect(xml).toMatch(/<testsuite name="web image \(headers\)" tests="1" failures="1" errors="0" skipped="0">/);
    expect(xml).toContain('<failure message=');
    const report = spawnSync('bash', [join(scripts, 'require-tests.sh'), file, 'load (k6)'], { encoding: 'utf8' });
    expect(report.status).toBe(1);
    expect(report.stdout).toContain('load (k6): 1 tests, 1 failed');
  });
});

describe('web/nginx.conf', () => {
  const conf = readFileSync(join(root, 'web', 'nginx.conf'), 'utf8');

  it('sends the security headers from the server too, keeps them in every location and hides the .gz files', () => {
    const server = conf.replace(/^ {2}location [^\n]*\{[^}]*\}/gm, '');
    expect(server).toMatch(/^ {2}include \/etc\/nginx\/yawar-security-headers\.inc;$/m);
    for (const name of ['= /config.js', '/assets/', '/']) {
      const block = conf.split('\n  location ').find((part) => part.startsWith(`${name} {`)) ?? '';
      expect(block, name).toContain('include /etc/nginx/yawar-security-headers.inc;');
    }
    expect(conf).toMatch(/location ~ \\\.gz\$ \{\s*return 404;/);
  });

  it('redirects without the port of the container and does not claim that /config.js is compressed', () => {
    expect(conf).toMatch(/^ {2}absolute_redirect off;$/m);
    expect(conf).toContain('gzip_static on;');
    expect(conf).not.toMatch(/runtime \/config\.js\) is compressed on the fly/);
  });
});

describe('workflows', () => {
  const job = (text, name) => text.split(new RegExp(`^  ${name}:$`, 'm'))[1]?.split(/^ {2}[a-z-]+:$/m)[0] ?? '';

  it('release.yml tags and publishes only in the publish job, after a version that the parts before the last never get', () => {
    const text = workflow('release.yml');
    expect(text).toContain('.github/scripts/release-version.sh');
    expect(text).not.toContain('.github/scripts/next-version.sh');
    for (const name of ['desktop', 'android']) expect(job(text, name)).toContain("needs.version.outputs.version != ''");
    const publish = job(text, 'publish');
    expect(publish).toContain('needs: [version, desktop, android]');
    expect(publish).toContain('git tag -a');
    expect(publish).toContain('gh release create');
    expect(job(text, 'version')).not.toMatch(/git tag|gh release/);
  });

  it('ci.yml creates its jobs from the plan and has a gate named ci that needs all of them', () => {
    const text = workflow('ci.yml');
    for (const [id, name] of [['lint-and-security', 'lint and security']]) {
      expect(job(text, id), id).toContain(`name: ${name}\n`);
      expect(job(text, id), id).not.toMatch(/^ {4}if:/m);
    }
    // One job per entry of the plan, tests and builds, and none when the plan is empty: what does not apply is not created.
    const checks = job(text, 'checks');
    expect(checks).toContain('name: ${{ matrix.name }}');
    expect(checks).toContain("if: ${{ needs.plan.outputs.suites != '[]' }}");
    expect(checks).toContain('runs-on: ${{ matrix.os }}');
    expect(checks).toContain('include: ${{ fromJSON(needs.plan.outputs.suites) }}');
    for (const old of ['tests', 'unit', 'functional', 'e2e', 'load', 'build-desktop', 'build-android']) {
      expect(text, old).not.toMatch(new RegExp(`^ {2}${old}:$`, 'm'));
    }
    const gate = job(text, 'ci');
    expect(gate).toContain('needs: [plan, lint-and-security, checks]');
    expect(gate).toContain('if: ${{ always() }}');
    expect(gate).toContain('[ "$result" = success ]');
    expect(gate).toContain("[ \"$SUITES\" = '[]' ]");
  });

  it('ci.yml works on the commit of qa for a part, and publishes and deploys nothing', () => {
    const text = workflow('ci.yml');
    expect(job(text, 'checks')).toContain('ref: ${{ needs.plan.outputs.ref ||');
    expect(job(text, 'lint-and-security')).toContain('path: qa-src');
    expect(text).toContain('.github/scripts/ci-plan.sh');
    for (const forbidden of ['push-web-image', 'docker push', 'aws ', 'gh release', 'git tag', 'environment:']) {
      expect(text, forbidden).not.toContain(forbidden);
    }
    // A part never uploads an app.
    expect(text.match(/needs\.plan\.outputs\.partial != 'true'\s*}}\n\s+uses: actions\/upload-artifact/g).length).toBe(2);
  });

  it('a test job runs its suite, can not be green without tests and publishes its results', () => {
    const tests = job(workflow('ci.yml'), 'checks');
    expect(tests).toContain('run: bash .github/suites/${{ matrix.suite }}.sh');
    expect(tests).toContain('require-tests.sh "test-results/${{ matrix.suite }}.xml" "${{ matrix.name }}"');
    expect(tests).toContain("if: ${{ matrix.kind == 'test' }}");
    expect(tests).toMatch(/permissions:\n\s+contents: read\n\s+checks: write/);
    expect(tests).toContain('name: Results / ${{ matrix.report }}');
    expect(tests).toContain('path: test-results/${{ matrix.suite }}.xml');
    // Nothing in the job decides to skip the suite.
    expect(tests).not.toMatch(/needs\.plan\.outputs\.(e2e|unit_flags|functional_flags|coverage)/);
    const uses = workflow('ci.yml').match(/uses: dorny\/test-reporter@\S+/g);
    expect(uses.length).toBe(1);
    expect(uses[0]).toMatch(/@[0-9a-f]{40}\s+# v[\d.]+$|@[0-9a-f]{40}$/);
  });

  it.each([
    ['unit', 'vitest run', 'test-results/unit.xml'],
    ['functional', 'vitest run', 'test-results/functional.xml'],
    ['e2e-web', '@yawar/web', 'e2e-web.xml'],
    ['visual-web', 'VISUAL=1', 'test-results/visual-web.xml'],
    ['lighthouse-web', 'npm run lighthouse', 'npm run size'],
    ['e2e-desktop', 'xvfb-run', 'e2e-desktop.xml'],
    ['e2e-mobile', '@yawar/mobile', 'e2e-mobile.xml'],
    ['load', 'grafana/k6', 'test-results/load.xml'],
    ['build-desktop', 'dist:win:portable', 'verify-app.sh'],
    ['build-android', 'gradlew', 'verify-app.sh'],
  ])('the suite %s runs for real (and a test writes its JUnit report)', (suite, command, report) => {
    const script = readFileSync(join(root, '.github', 'suites', `${suite}.sh`), 'utf8');
    expect(script).toContain(command);
    expect(script).toContain(report);
    expect(script).toMatch(/^set -euo pipefail$/m);
  });

  it('load (k6) builds the web image, checks what it sends and runs load, stress and spike against it with a pinned k6', () => {
    const load = readFileSync(join(root, '.github', 'suites', 'load.sh'), 'utf8');
    expect(load).toContain('docker build -f web/Dockerfile');
    expect(load).toMatch(/k6_image=\$\{K6_IMAGE:-grafana\/k6:\d+\.\d+\.\d+@sha256:[0-9a-f]{64}\}/);
    expect(load).toContain('run /scripts/web.js');
    expect(load).toContain('scripts/check-web-image.sh');
    // Every curl of the suite has a bound, and the header check is merged into the same JUnit report as k6.
    for (const line of load.split('\n').filter((text) => /\bcurl\b/.test(text) && !text.trimStart().startsWith('#'))) {
      expect(line).toMatch(/--max-time/);
      expect(line).toMatch(/--connect-timeout/);
    }
    expect(load).toContain('JUNIT_FILE=load-results/web-image.xml');
    expect(load).toContain('WEB_CONTAINER=$name');
    expect(load).toContain('--cpus');
    expect(load).not.toContain('docker push');
    const script = readFileSync(join(root, 'load-tests', 'web.js'), 'utf8');
    for (const scenario of ['load', 'stress', 'spike']) {
      expect(script).toContain(`http_req_duration{scenario:\${name}}`);
      expect(script).toContain(`${scenario}: {`);
    }
    expect(script).toContain('vus: 50');
    expect(script).toContain('`http_req_failed{scenario:${name}}`');
    expect(script).toContain("'Accept-Encoding': 'gzip'");
  });

  it('qa.yml runs only on a push to qa and holds publish, app-target and the apps that point at qa', () => {
    const text = workflow('qa.yml');
    expect(text).toMatch(/on:\n {2}push:\n {4}branches: \[qa\]\n/);
    expect(text).not.toContain('pull_request');
    for (const id of ['publish', 'app-target', 'desktop', 'android']) expect(job(text, id), id).not.toBe('');
    expect(workflow('ci.yml')).not.toMatch(/^ {2}(publish|app-target):$/m);
  });

  it('branch-guard.yml accepts release/production-<n> only through the check against qa', () => {
    const text = workflow('branch-guard.yml');
    expect(text).toContain('^release/production-[0-9]+$');
    expect(text).toContain('.github/scripts/check-release-part.sh');
    expect(text).toContain("steps.flow.outputs.partial == 'true'");
    expect(text).not.toContain('continue-on-error');
  });
});
