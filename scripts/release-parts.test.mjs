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

describe('part-build.sh', () => {
  it('gives the commit of qa only when its ci is green', () => {
    const green = run('part-build.sh', ['qa-sha'], 'completed success');
    expect(green.status).toBe(0);
    expect(green.stdout.trim()).toBe(git('rev-parse', 'qa'));
    for (const answer of ['completed failure', 'in_progress null', 'null null', '']) {
      const red = run('part-build.sh', ['qa-sha'], answer);
      expect(red.status, answer).toBe(1);
      expect(red.stderr).toContain('is not green');
    }
  });

  it('fails when qa is unknown', () => {
    const result = run('part-build.sh', ['qa-sha'], 'completed success', { QA_REF: 'no-such-branch' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Cannot find no-such-branch');
  });

  it.each([
    ['1', ['--filter=@yawar/shared', '--filter=@yawar/desktop']],
    ['2', ['--filter=@yawar/web']],
  ])('part %s builds only its workspaces', (part, filters) => {
    expect(run('part-build.sh', ['filters', part], '').stdout.trim().split('\n')).toEqual(filters);
    writeFileSync(join(bin, 'turbo'), '#!/bin/sh\necho "$@" > "$TURBO_LOG"\n');
    chmodSync(join(bin, 'turbo'), 0o755);
    const log = join(dir, 'turbo.log');
    const built = run('part-build.sh', ['build', part], '', { TURBO: join(bin, 'turbo'), TURBO_LOG: log });
    expect(built.status).toBe(0);
    expect(readFileSync(log, 'utf8').trim()).toBe(`run build ${filters.join(' ')}`);
  });

  it.each(['3', '', 'x'])('has no build for part %j', (part) => {
    const result = run('part-build.sh', ['build', part], '');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('has no build defined');
  });

  it('prints its usage', () => {
    expect(run('part-build.sh', [], '').status).toBe(2);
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

  it('ci.yml builds, targets and publishes nothing for a partial promotion', () => {
    const text = workflow('ci.yml');
    for (const name of ['desktop', 'android', 'app-target', 'publish']) {
      expect(job(text, name), name).toContain("needs.ci.outputs.partial != 'true'");
    }
    expect(text).toContain('.github/scripts/promotion-kind.sh pr');
    expect(text).toMatch(/Build the touched workspaces \(Turborepo\)\n\s+if: steps\.kind\.outputs\.partial != 'true'/);
  });

  it('ci.yml builds the part of a release pull request from the green commit of qa and publishes nothing', () => {
    const ci = job(workflow('ci.yml'), 'ci');
    expect(ci).toMatch(/Commit of qa with a green ci\n\s+id: qa\n\s+if: \$\{\{ steps\.kind\.outputs\.partial == 'true' && github\.event_name == 'pull_request' \}\}/);
    expect(ci).toContain('.github/scripts/part-build.sh qa-sha');
    expect(ci).toContain('ref: ${{ steps.qa.outputs.sha }}');
    expect(ci).toContain('part-build.sh build "$PART"');
    expect(ci).toContain("part=${HEAD_REF#release/production-}");
    // After lint, tests, gitleaks and Trivy of the files of the pull request, and nothing that publishes or deploys.
    expect(ci.indexOf('Trivy filesystem scan')).toBeLessThan(ci.indexOf('Build the part from qa'));
    for (const forbidden of ['push-web-image', 'docker push', 'aws ', 'gh release', 'git tag', 'environment:']) {
      expect(ci, forbidden).not.toContain(forbidden);
    }
  });

  it('test-report runs even when a job failed and can comment only on the pull request of this repository', () => {
    const text = workflow('ci.yml');
    const report = job(text, 'test-report');
    expect(report).toContain('needs: [ci, publish, app-target, desktop, android]');
    expect(report).toContain('if: ${{ always() }}');
    expect(report).toContain('pull-requests: write');
    expect(report).toContain('node scripts/test-report.mjs');
    expect(report).toContain('>> "$GITHUB_STEP_SUMMARY"');
    expect(report).toMatch(/github\.event\.pull_request\.head\.repo\.full_name == github\.repository/);
    expect(job(text, 'ci')).toContain('--outputFile.json=test-results/vitest.json');
  });

  it('branch-guard.yml accepts release/production-<n> only through the check against qa', () => {
    const text = workflow('branch-guard.yml');
    expect(text).toContain('^release/production-[0-9]+$');
    expect(text).toContain('.github/scripts/check-release-part.sh');
    expect(text).toContain("steps.flow.outputs.partial == 'true'");
    expect(text).not.toContain('continue-on-error');
  });
});
