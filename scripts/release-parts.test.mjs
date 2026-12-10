// Promotion of production in parts (YAW-223): the branch-guard check of a release/production-<n> branch, and the
// rule that only the last part (qa -> production) gets a version, a tag and a Release.
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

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

  it('plans no test: the suites do not depend on the files of the part', () => {
    const { outputs } = part(2, ['docs/a.md']);
    for (const name of ['unit_flags', 'functional_flags', 'e2e', 'coverage']) expect(outputs, name).not.toHaveProperty(name);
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

  it.each(['refs/heads/qa', 'refs/heads/production'])('does not build the apps in ci on a push to %s (qa.yml does it for qa)', (ref) => {
    const { outputs } = plan({ EVENT: 'push', GITHUB_REF: ref, GITHUB_SHA: git('rev-parse', 'qa'), BASE: '0'.repeat(40) }, 'feature');
    expect(outputs).toMatchObject({ desktop: 'true', build_desktop: 'false', build_android: 'false', turbo_args: '' });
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

  it('cuts the 159 files into parts of 40 to 50, the last one with the end of mobile', () => {
    qaWith('big', big);
    const result = script(['--list']);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout.trim().split('\n')).toEqual([
      'part 1 of 4: 40 files, CI and config, shared and desktop',
      'part 2 of 4: 40 files, desktop and web',
      'part 3 of 4: 40 files, web and mobile',
      'part 4 of 4: 39 files, mobile (the qa -> production pull request)',
    ]);
  });

  it('never makes a part of more than 50 files, whatever qa has', () => {
    for (const total of [51, 91, 100, 101, 150, 151, 199, 200, 251]) {
      qaWith('many', () => fill('web/src', total));
      const sizes = script(['--list'], { QA_REF: 'many' })
        .stdout.trim()
        .split('\n')
        .map((line) => Number(/: (\d+) files/.exec(line)[1]));
      expect(sizes.reduce((a, b) => a + b), `${total} files`).toBe(total);
      expect(Math.max(...sizes), `${total} files`).toBeLessThanOrEqual(50);
      expect(Math.min(...sizes.slice(0, -1)), `${total} files`).toBeGreaterThanOrEqual(40);
    }
  });

  it('prepares part 1: a branch from production with 40 files identical to qa', () => {
    qaWith('big', big);
    const result = script([]);
    expect(result.status, result.stderr).toBe(0);
    expect(git('branch', '--show-current')).toBe('release/production-1');
    const files = git('diff', '--name-only', 'production', 'HEAD').split('\n');
    expect(files).toHaveLength(40);
    expect(files.filter((file) => file.startsWith('desktop/'))).toHaveLength(4);
    expect(files.filter((file) => file.startsWith('web/') || file.startsWith('mobile/'))).toHaveLength(0);
    expect(() => git('diff', '--quiet', 'big', 'HEAD', '--', ...files)).not.toThrow();
    const subject = git('log', '-1', '--format=%s');
    expect(subject).toBe('🚀 release(production): part 1 of 4 — CI and config, shared and desktop');
    expect([...subject].length).toBeLessThanOrEqual(72);
  });

  it('refuses a part out of turn and a branch that exists', () => {
    qaWith('big', big);
    expect(script(['3']).stderr).toContain('part 3 is not next');
    expect(script([]).status).toBe(0);
    git('switch', '-q', 'production');
    expect(script([]).stderr).toContain('already exists');
  });

  it('with 50 files or less, everything is the qa -> production pull request', () => {
    qaWith('small', () => fill('mobile/src', 50));
    const result = script([], { QA_REF: 'small' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('is the last one');
    expect(script(['--list'], { QA_REF: 'small' }).stdout.trim()).toBe('part 1 of 1: 50 files, mobile (the qa -> production pull request)');
  });
});

describe('require-tests.sh and require-load.sh', () => {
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

  const load = (markdown) => {
    const file = join(dir, 'summary.md');
    if (markdown !== null) writeFileSync(file, markdown);
    return spawnSync('bash', [join(scripts, 'require-load.sh'), file], { encoding: 'utf8' });
  };
  const summary = (verdict, requests, checks) =>
    `### load (k6): ${verdict}\n\n50 users for 30 s against the web image: ${requests} requests, 0.00 % failed.\n\n| Metric | Value | Threshold |\n|---|---|---|\n| checks run | ${checks} | 0 failed |\n`;

  it('load passes with requests and checks, and fails without them', () => {
    expect(load(summary('passed', 1500, 6000)).status).toBe(0);
    expect(load(summary('passed', 0, 6000)).stdout).toContain('no request');
    expect(load(summary('passed', 1500, 0)).stdout).toContain('no check');
    expect(load(summary('FAILED', 1500, 6000)).stdout).toContain('thresholds failed');
    expect(load(null).status).toBe(0 + 1);
  });

  it('the load script writes the totals that require-load.sh reads', () => {
    const text = readFileSync(join(root, 'load-tests', 'web.js'), 'utf8');
    expect(text).toContain('| checks run |');
    expect(text).toMatch(/requests, /);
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

  it('ci.yml has one job per kind of test and a gate named ci that needs all of them', () => {
    const text = workflow('ci.yml');
    for (const [id, name] of [
      ['lint-and-security', 'lint and security'],
      ['unit', 'unit'],
      ['functional', 'functional'],
      ['e2e', 'e2e'],
      ['load', 'load (k6)'],
      ['build-desktop', 'build desktop'],
      ['build-android', 'build android'],
    ]) {
      expect(job(text, id), id).toContain(`name: ${name}\n`);
    }
    const gate = job(text, 'ci');
    expect(gate).toContain('needs: [plan, lint-and-security, unit, functional, e2e, load, build-desktop, build-android]');
    expect(gate).toContain('if: ${{ always() }}');
    expect(gate).toContain('[ "$result" = success ]');
    // The jobs never skip: the check list of a pull request has no "skipped" in it.
    for (const id of ['plan', 'lint-and-security', 'unit', 'functional', 'e2e', 'load', 'build-desktop', 'build-android']) {
      expect(job(text, id), id).not.toMatch(/^ {4}if:/m);
    }
  });

  it('ci.yml works on the commit of qa for a part, and publishes and deploys nothing', () => {
    const text = workflow('ci.yml');
    for (const id of ['unit', 'functional', 'e2e', 'load', 'build-desktop', 'build-android']) {
      expect(job(text, id), id).toContain('ref: ${{ needs.plan.outputs.ref ||');
    }
    expect(job(text, 'lint-and-security')).toContain('path: qa-src');
    expect(text).toContain('.github/scripts/ci-plan.sh');
    for (const forbidden of ['push-web-image', 'docker push', 'aws ', 'gh release', 'git tag', 'environment:']) {
      expect(text, forbidden).not.toContain(forbidden);
    }
    // A part never uploads an app.
    expect(text.match(/needs\.plan\.outputs\.partial != 'true'\s*}}\n\s+uses: actions\/upload-artifact/g).length).toBe(2);
  });

  it('every test job runs its full suite and can not be green without tests', () => {
    const text = workflow('ci.yml');
    const guards = { unit: 'require-tests.sh test-results/unit.xml unit', functional: 'require-tests.sh test-results/functional.xml functional', e2e: 'require-tests.sh test-results/e2e.xml e2e', load: 'require-load.sh load-results/summary.md' };
    for (const [name, guard] of Object.entries(guards)) {
      const body = job(text, name);
      expect(body, name).toContain(guard);
      // Nothing decides to skip the suite: the only conditions are on the reports, always().
      expect(body, name).not.toMatch(/needs\.plan\.outputs\.(e2e|unit_flags|functional_flags|coverage)/);
      expect(body, name).not.toMatch(/Nothing to test|Not in this part/);
    }
    expect(job(text, 'unit')).toContain('--project shared --project desktop --project scripts --project web-logic');
    expect(job(text, 'functional')).toContain('--project web-screens');
    expect(job(text, 'e2e')).toContain('npm run e2e:mock --workspace @yawar/web');
    expect(job(text, 'load')).toContain('grafana/k6');
  });

  it('the tests are published as checks with dorny/test-reporter pinned by SHA, even when they fail', () => {
    const text = workflow('ci.yml');
    const uses = text.match(/uses: dorny\/test-reporter@\S+/g);
    expect(uses.length).toBe(3);
    for (const line of uses) expect(line, line).toMatch(/@[0-9a-f]{40}\s+# v[\d.]+$|@[0-9a-f]{40}$/);
    for (const id of ['unit', 'functional', 'e2e']) {
      const body = job(text, id);
      expect(body).toMatch(/permissions:\n\s+contents: read\n\s+checks: write/);
      if (id !== 'e2e') expect(body).toContain('--reporter=junit');
      expect(body).toContain(`name: Results / ${id}\n`);
      expect(body).toContain("if: ${{ always() && hashFiles('test-results/");
    }
  });

  it('load (k6) builds the web image and runs 50 users against it, with a p95 threshold and no failed request', () => {
    const load = job(workflow('ci.yml'), 'load');
    expect(load).toContain('docker build -f web/Dockerfile');
    expect(load).toMatch(/grafana\/k6:\d+\.\d+\.\d+ run \/scripts\/web\.js/);
    expect(load).toContain('require-load.sh load-results/summary.md');
    expect(load).not.toContain('docker push');
    const script = readFileSync(join(root, 'load-tests', 'web.js'), 'utf8');
    expect(script).toContain('vus: 50');
    expect(script).toContain("http_req_duration: ['p(95)<500']");
    expect(script).toContain("http_req_failed: ['rate==0']");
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
