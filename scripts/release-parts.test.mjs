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

  it('gives no version, so no tag and no Release, to parts 1 and 2', () => {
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

  it('part 1 works on the commit of qa: shared, desktop and the scripts, with the desktop app and no screens', () => {
    const { result, outputs } = plan(release(1));
    expect(result.status, result.stderr).toBe(0);
    expect(outputs).toMatchObject({
      partial: 'true',
      part: '1',
      ref: git('rev-parse', 'qa'),
      build_desktop: 'true',
      build_android: 'false',
      e2e: 'false',
      turbo_args: '--filter=@yawar/shared --filter=@yawar/desktop',
      unit_flags: '--project shared --project desktop --project scripts',
      functional_flags: '',
    });
  });

  it('part 2 works on the commit of qa: the web logic and the web screens, no apps', () => {
    const { outputs } = plan(release(2));
    expect(outputs).toMatchObject({
      partial: 'true',
      part: '2',
      ref: git('rev-parse', 'qa'),
      build_desktop: 'false',
      build_android: 'false',
      e2e: 'true',
      turbo_args: '--filter=@yawar/web',
      unit_flags: '--project web-logic',
      functional_flags: '--project web-screens',
    });
  });

  it.each(['completed failure', 'in_progress null', 'null null', ''])('fails when a workflow of qa is %j', (answer) => {
    const { result } = plan(release(1), answer);
    expect(result.status, answer).toBe(1);
    expect(result.stderr).toContain('is not green');
  });

  it('fails for a part that is not prepared, and when qa is unknown', () => {
    expect(plan(release(3)).result.stderr).toContain('has no plan');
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

  it('a normal pull request tests everything, builds what changed and works on its own commit', () => {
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
      unit_flags: '--project shared --project desktop --project scripts --project web-logic',
      functional_flags: '--project web-screens',
    });
  });

  it.each(['refs/heads/qa', 'refs/heads/production'])('does not build the apps in ci on a push to %s (qa.yml does it for qa)', (ref) => {
    const { outputs } = plan({ EVENT: 'push', GITHUB_REF: ref, GITHUB_SHA: git('rev-parse', 'qa'), BASE: '0'.repeat(40) }, 'feature');
    expect(outputs).toMatchObject({ desktop: 'true', build_desktop: 'false', build_android: 'false', turbo_args: '' });
  });
});

describe('workflows', () => {
  const job = (text, name) => text.split(new RegExp(`^  ${name}:$`, 'm'))[1]?.split(/^ {2}[a-z-]+:$/m)[0] ?? '';

  it('release.yml tags and publishes only in the publish job, after a version that parts 1 and 2 never get', () => {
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
    expect(load).toContain('>> "$GITHUB_STEP_SUMMARY"');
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
