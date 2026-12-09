// Test report of a ci run (YAW-223): which jobs ran, were skipped or failed and why, the Vitest tests that were skipped one
// by one, and the Playwright end-to-end tests, which ci never runs. The workflow prints it to the Summary and posts it as
// the one fixed comment of the pull request (.github/scripts/post-report.sh).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

export const MARKER = '<!-- yawar-test-report -->';

const PUBLISHING = ['publish', 'app-target'];
const SKIPPED_TEST = new Set(['skipped', 'pending', 'todo']);

/** Counts and the skipped tests of a Vitest JSON report (reporter json); null when there is no report. */
export function parseVitest(report, root = '') {
  if (!report) return null;
  const skipped = [];
  for (const file of report.testResults ?? []) {
    for (const test of file.assertionResults ?? []) {
      if (SKIPPED_TEST.has(test.status)) {
        skipped.push({ file: root ? relative(root, file.name) : file.name, name: test.fullName ?? test.title, status: test.status });
      }
    }
  }
  return {
    total: report.numTotalTests ?? 0,
    passed: report.numPassedTests ?? 0,
    failed: report.numFailedTests ?? 0,
    skipped,
  };
}

/** The Playwright specs of every workspace (<workspace>/e2e/*.spec.ts) and the title of each test. */
export function listE2e(root) {
  const specs = [];
  for (const workspace of readdirSync(root, { withFileTypes: true })) {
    const dir = join(root, workspace.name, 'e2e');
    if (!workspace.isDirectory() || !existsSync(dir)) continue;
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.spec.ts')).sort()) {
      const source = readFileSync(join(dir, file), 'utf8');
      const tests = [...source.matchAll(/^\s*test(?:\.[a-z]+)?\(\s*(['"`])(.+?)\1/gm)].map((match) => match[2]);
      specs.push({ workspace: workspace.name, file: `${workspace.name}/e2e/${file}`, tests });
    }
  }
  return specs.sort((a, b) => a.file.localeCompare(b.file));
}

/** Why a job did not run. ctx: event, ref, partial, outputs (web, desktop, mobile), results (job -> result). */
export function skipReason(name, ctx) {
  const onQa = ctx.event === 'push' && ctx.ref === 'refs/heads/qa';
  const onProduction = ctx.event === 'push' && ctx.ref === 'refs/heads/production';
  if (ctx.results?.ci && ctx.results.ci !== 'success') return 'ci did not succeed';
  if (ctx.partial) return 'partial promotion to production: it is only verified, nothing is built or published';
  if (PUBLISHING.includes(name)) return onQa ? 'condition of the job not met' : 'runs only on a push to qa';
  if (name === 'desktop' || name === 'android') {
    if (onProduction) return 'production is not built (its environment needs the approval of the professor)';
    const workspace = name === 'android' ? 'mobile' : 'desktop';
    if (ctx.outputs?.[workspace] !== 'true') return `the ${workspace} workspace is not affected by this change (Turborepo)`;
    if (ctx.results?.['app-target'] === 'failure') return 'app-target failed';
  }
  return 'condition of the job not met';
}

const RESULT = {
  success: '✅ ran and passed',
  failure: '❌ failed',
  skipped: '⏭️ skipped',
  cancelled: '🚫 cancelled',
};

function jobRow(job, ctx) {
  const result = RESULT[job.conclusion] ?? `${job.status ?? 'unknown'}`;
  let reason = '';
  if (job.conclusion === 'failure') {
    const failed = (job.steps ?? []).filter((step) => step.conclusion === 'failure').map((step) => step.name);
    reason = failed.length > 0 ? `failed step: ${failed.join(', ')}` : 'a step failed';
  } else if (job.conclusion === 'skipped') {
    reason = skipReason(job.name, ctx);
  } else if (job.conclusion === 'cancelled') {
    reason = 'the run was cancelled';
  }
  return `| \`${job.name}\` | ${result} | ${reason} |`;
}

/** The markdown of the report. jobs: GitHub's jobs of the run; vitest: parseVitest(); e2e: listE2e(). */
export function renderReport({ jobs, ctx, vitest, e2e, sha = '', runUrl = '' }) {
  const shown = jobs.filter((job) => job.name !== 'test-report');
  const lines = [MARKER, '## Test report', ''];
  if (sha || runUrl) lines.push(`Commit \`${sha.slice(0, 7)}\`${runUrl ? ` · [run](${runUrl})` : ''}`, '');

  const count = (conclusion) => shown.filter((job) => job.conclusion === conclusion).length;
  lines.push(`### Jobs: ${count('success')} ran and passed, ${count('skipped')} skipped, ${count('failure')} failed`, '');
  lines.push('| Job | Result | Reason |', '|---|---|---|', ...shown.map((job) => jobRow(job, ctx)), '');
  if (ctx.partial) {
    const part = ctx.part ? ` (part ${ctx.part})` : '';
    lines.push(`Partial promotion to production${part}: gitleaks, lint, Vitest and Trivy, plus the build of the part from the green commit of qa. Nothing is published.`, '');
  }
  const skippedSteps = shown.filter((job) => job.name === 'ci').flatMap((job) => (job.steps ?? []).filter((step) => step.conclusion === 'skipped'));
  if (skippedSteps.length > 0) {
    lines.push('Skipped steps of `ci`:', ...skippedSteps.map((step) => `- ${step.name}`), '');
  }

  lines.push('### Vitest', '');
  if (!vitest) {
    lines.push('No Vitest report: the test step did not run (an earlier step failed).', '');
  } else {
    lines.push(`${vitest.passed} passed, ${vitest.failed} failed, ${vitest.skipped.length} skipped of ${vitest.total} tests.`, '');
    if (vitest.skipped.length === 0) {
      lines.push('No skipped tests.', '');
    } else {
      lines.push('Skipped tests:', ...vitest.skipped.map((test) => `- \`${test.file}\` › ${test.name} (${test.status})`), '');
    }
  }

  const total = e2e.reduce((sum, spec) => sum + spec.tests.length, 0);
  lines.push('### Playwright end-to-end tests: not executed in CI', '');
  lines.push(`${total} tests in ${e2e.length} specs need the real stack (Keycloak and the API Gateway), so ci does not run them. Run them with \`npm run e2e\` against the local stack.`, '');
  for (const spec of e2e) {
    lines.push(`- \`${spec.file}\``);
    for (const title of spec.tests) lines.push(`  - ${title}: not executed in CI`);
  }
  return `${lines.join('\n')}\n`;
}

function readJson(path) {
  return path && existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
}

/** The report from the files the workflow gathered; returns the markdown. */
export function cli(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      jobs: { type: 'string' },
      needs: { type: 'string' },
      vitest: { type: 'string' },
      root: { type: 'string', default: '.' },
      event: { type: 'string', default: '' },
      ref: { type: 'string', default: '' },
      sha: { type: 'string', default: '' },
      'run-url': { type: 'string', default: '' },
    },
  });
  const root = resolve(values.root);
  const needs = readJson(values.needs) ?? {};
  const results = Object.fromEntries(Object.entries(needs).map(([name, need]) => [name, need.result]));
  const outputs = needs.ci?.outputs ?? {};
  const ctx = {
    event: values.event,
    ref: values.ref,
    partial: outputs.partial === 'true',
    part: outputs.part ?? '',
    outputs,
    results,
  };
  return renderReport({
    jobs: readJson(values.jobs) ?? [],
    ctx,
    vitest: parseVitest(readJson(values.vitest), root),
    e2e: listE2e(root),
    sha: values.sha,
    runUrl: values['run-url'],
  });
}

/* v8 ignore next 3 */
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(cli(process.argv.slice(2)));
}
