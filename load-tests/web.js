/* global __ENV */
// Load, stress and spike tests of the web image (YAW-223, YAW-247): k6 against the container built from web/Dockerfile,
// one scenario after the other in the same run. Each one opens the app like a visitor: index.html, the entry script and the
// stylesheet (their hashed names are read from index.html in setup()), /config.js and a deep link of the single-page app,
// all asking for gzip. Every scenario has its own thresholds on the 95th percentile and on the failed requests; k6 exits with
// code 99 when one is crossed.
//   load    50 users for 30 s: the expected traffic.
//   stress  100, 200 and 300 users, 20 s each: what happens above it (the thresholds are the limit the image must keep).
//   spike   10 users, a jump to 400 in 3 s, held 15 s, back to 10: a burst (a campaign, a push notification).
// SCENARIO=load|stress|spike runs only that one (default: all). EXPECT_GZIP=false skips the check that the scripts are
// compressed (to measure the image without compression).
import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';
const EXPECT_GZIP = __ENV.EXPECT_GZIP !== 'false';
const ONLY = __ENV.SCENARIO || 'all';

// `seconds` is the length of the scenario (for the requests per second of the summary). In a full run they follow one
// another (startTime), each 5 s after the graceful stop of the one before.
const SCENARIOS = {
  load: {
    exec: 'load',
    executor: 'constant-vus',
    vus: 50,
    duration: '30s',
    seconds: 30,
    startTime: '0s',
    gracefulStop: '5s',
    p95: 200, // ms
    failed: 'rate==0',
    checks: 'rate==1',
  },
  stress: {
    exec: 'stress',
    executor: 'ramping-vus',
    startVUs: 0,
    stages: [
      { duration: '20s', target: 100 },
      { duration: '20s', target: 200 },
      { duration: '20s', target: 300 },
    ],
    seconds: 60,
    maxVUs: 300,
    startTime: '40s',
    gracefulStop: '5s',
    gracefulRampDown: '0s',
    p95: 500,
    failed: 'rate<0.01',
    checks: 'rate>0.99',
  },
  spike: {
    exec: 'spike',
    executor: 'ramping-vus',
    startVUs: 10,
    stages: [
      { duration: '3s', target: 400 },
      { duration: '15s', target: 400 },
      { duration: '3s', target: 10 },
      { duration: '10s', target: 10 },
    ],
    seconds: 31,
    maxVUs: 400,
    startTime: '110s',
    gracefulStop: '5s',
    gracefulRampDown: '0s',
    p95: 1000,
    failed: 'rate<0.02',
    checks: 'rate>0.98',
  },
};

const selected = Object.entries(SCENARIOS).filter(([name]) => ONLY === 'all' || ONLY === name);

export const options = {
  // Without this the summary has no 99th percentile.
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  // Only the options each executor has (k6 rejects the ones it does not know, even when they are empty).
  scenarios: Object.fromEntries(
    selected.map(([name, { exec, executor, vus, duration, startVUs, stages, startTime, gracefulStop, gracefulRampDown }]) => [
      name,
      {
        exec,
        executor,
        startTime: ONLY === 'all' ? startTime : '0s',
        gracefulStop,
        ...(executor === 'constant-vus' ? { vus, duration } : { startVUs, stages, gracefulRampDown }),
      },
    ]),
  ),
  // `{scenario:x}` thresholds make k6 report each scenario apart; the counters only have to be above zero.
  thresholds: Object.fromEntries(
    selected.flatMap(([name, limits]) => [
      [`http_req_duration{scenario:${name}}`, [`p(95)<${limits.p95}`]],
      [`http_req_failed{scenario:${name}}`, [limits.failed]],
      [`checks{scenario:${name}}`, [limits.checks]],
      [`http_reqs{scenario:${name}}`, ['count>0']],
      [`data_received{scenario:${name}}`, ['count>0']],
    ]),
  ),
};

const compressed = { headers: { 'Accept-Encoding': 'gzip' } };
const get = (path, name) => http.get(`${BASE_URL}${path}`, { ...compressed, tags: { name } });

/** Finds the hashed names of the entry script and the stylesheet in index.html, once, for every user. */
export function setup() {
  const body = http.get(`${BASE_URL}/`).body;
  const entry = /src="(\/assets\/index-[^"]+\.js)"/.exec(body)?.[1];
  const css = /href="(\/assets\/index-[^"]+\.css)"/.exec(body)?.[1];
  if (!entry || !css) throw new Error(`index.html of ${BASE_URL} does not name the entry script and the stylesheet`);
  return { entry, css };
}

function visit(files, thinkSeconds) {
  const page = get('/', 'index');
  check(page, {
    'index is 200': (response) => response.status === 200,
    'index is the app': (response) => response.body.includes('<div id="root">'),
  });

  const script = get(files.entry, 'entry-js');
  check(script, {
    'entry script is 200': (response) => response.status === 200,
    'entry script is cached for a year': (response) => (response.headers['Cache-Control'] || '').includes('immutable'),
    ...(EXPECT_GZIP ? { 'entry script is gzip': (response) => response.headers['Content-Encoding'] === 'gzip' } : {}),
  });

  const style = get(files.css, 'entry-css');
  check(style, {
    'stylesheet is 200': (response) => response.status === 200,
    ...(EXPECT_GZIP ? { 'stylesheet is gzip': (response) => response.headers['Content-Encoding'] === 'gzip' } : {}),
  });

  const config = get('/config.js', 'config');
  check(config, {
    'config.js is 200': (response) => response.status === 200,
    'config.js has the API address': (response) => response.body.includes('apiUrl'),
  });

  // A route of the single-page app returns index.html, as /callback does after a sign-in.
  const route = get('/donor/profile', 'deep-link');
  check(route, { 'a route of the app is 200': (response) => response.status === 200 });

  sleep(thinkSeconds);
}

export const load = (files) => visit(files, 1);
export const stress = (files) => visit(files, 0.5);
export const spike = (files) => visit(files, 0.5);

const escape = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * The thresholds, the checks and the requests as JUnit cases (the check "Results / load (k6)"): each threshold of k6 is a
 * case that fails when it was crossed, each check a case that fails when any user failed it, and one more case fails when no
 * request was made at all, so a run that did nothing can not pass.
 */
export function junit(data) {
  const cases = [];
  const requests = data.metrics.http_reqs.values.count;
  cases.push({ name: 'requests were made', failure: requests > 0 ? '' : 'k6 made no request' });
  for (const [metric, value] of Object.entries(data.metrics)) {
    for (const [threshold, result] of Object.entries(value.thresholds ?? {})) {
      cases.push({ name: `threshold ${metric} ${threshold}`, failure: result.ok ? '' : `${metric} crossed ${threshold}` });
    }
  }
  for (const item of data.root_group?.checks ?? []) {
    cases.push({
      name: `check ${item.name} (${item.passes + item.fails} runs)`,
      failure: item.fails === 0 ? '' : `${item.fails} of ${item.passes + item.fails} runs failed`,
    });
  }
  const failures = cases.filter((item) => item.failure).length;
  const body = cases
    .map((item) => `    <testcase classname="load (k6)" name="${escape(item.name)}">${item.failure ? `<failure message="${escape(item.failure)}"/>` : ''}</testcase>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites>\n  <testsuite name="load (k6)" tests="${cases.length}" failures="${failures}" errors="0" skipped="0">\n${body}\n  </testsuite>\n</testsuites>\n`;
}

const passed = (metric) => !metric?.thresholds || Object.values(metric.thresholds).every((threshold) => threshold.ok);

/** The result for the Summary of the job (a table, one row per scenario) and a short text for the log. */
export function handleSummary(data) {
  const verdict = Object.values(data.metrics).every(passed);
  const lines = [`### load, stress and spike (k6): ${verdict ? 'passed' : 'FAILED'}`, '', 'Against the web image, asking for gzip.', ''];
  lines.push('| Scenario | Users (max) | Duration | Requests | Req/s | p95 (limit) | p99 | Failed (limit) | Received | Result |');
  lines.push('|---|---|---|---|---|---|---|---|---|---|');
  for (const [name, scenario] of selected) {
    const duration = data.metrics[`http_req_duration{scenario:${name}}`];
    const failed = data.metrics[`http_req_failed{scenario:${name}}`];
    const requests = data.metrics[`http_reqs{scenario:${name}}`];
    const received = data.metrics[`data_received{scenario:${name}}`];
    if (!duration || !failed || !requests || !received) continue;
    const ok = [duration, failed, data.metrics[`checks{scenario:${name}}`]].every(passed);
    lines.push(
      `| ${name} | ${scenario.vus ?? scenario.maxVUs} | ${scenario.seconds} s | ${requests.values.count} | ${(requests.values.count / scenario.seconds).toFixed(0)} | ` +
        `${duration.values['p(95)'].toFixed(1)} ms (< ${scenario.p95}) | ${duration.values['p(99)'].toFixed(1)} ms | ` +
        `${(failed.values.rate * 100).toFixed(2)} % (${scenario.failed}) | ${(received.values.count / 1e6).toFixed(1)} MB | ${ok ? 'passed' : 'FAILED'} |`,
    );
  }
  const checks = data.metrics.checks.values;
  lines.push('', `Checks: ${checks.passes + checks.fails} run, ${checks.fails} failed (${(checks.rate * 100).toFixed(2)} % passed).`, '');
  const markdown = lines.join('\n');
  return {
    stdout: `${markdown}\n`,
    '/results/summary.md': markdown,
    '/results/load.xml': junit(data),
  };
}
