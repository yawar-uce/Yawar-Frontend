/* global __ENV */
// Load test of the web image (YAW-223): 50 virtual users open the app for 30 seconds against the container built from
// web/Dockerfile. The test fails (exit code 99) when the 95th percentile is above 500 ms or when any request fails.
import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';

export const options = {
  vus: 50,
  duration: '30s',
  thresholds: {
    http_req_duration: ['p(95)<500'],
    http_req_failed: ['rate==0'],
    checks: ['rate==1'],
  },
};

export default function () {
  const page = http.get(`${BASE_URL}/`);
  check(page, {
    'index is 200': (response) => response.status === 200,
    'index is the app': (response) => response.body.includes('<div id="root">'),
  });

  const config = http.get(`${BASE_URL}/config.js`);
  check(config, {
    'config.js is 200': (response) => response.status === 200,
    'config.js has the API address': (response) => response.body.includes('apiUrl'),
  });

  // A route of the single-page app returns index.html, as /callback does after a sign-in.
  const route = http.get(`${BASE_URL}/donor/profile`);
  check(route, { 'a route of the app is 200': (response) => response.status === 200 });

  sleep(1);
}

const row = (name, metric, key) => `| ${name} | ${metric.values[key].toFixed(1)} ms |`;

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

/** The result for the Summary of the job (a Markdown table) and a short text for the log. */
export function handleSummary(data) {
  const duration = data.metrics.http_req_duration;
  const failed = data.metrics.http_req_failed.values.rate;
  const verdict = Object.values(data.metrics).every((metric) => !metric.thresholds || Object.values(metric.thresholds).every((t) => t.ok));
  const markdown = [
    `### load (k6): ${verdict ? 'passed' : 'FAILED'}`,
    '',
    `50 users for 30 s against the web image: ${data.metrics.http_reqs.values.count} requests, ${(failed * 100).toFixed(2)} % failed.`,
    '',
    '| Metric | Value | Threshold |',
    '|---|---|---|',
    `${row('p95 duration', duration, 'p(95)')} < 500 ms |`,
    `${row('average duration', duration, 'avg')} - |`,
    `${row('max duration', duration, 'max')} - |`,
    `| failed requests | ${(failed * 100).toFixed(2)} % | 0 % |`,
    `| checks run | ${data.metrics.checks.values.passes + data.metrics.checks.values.fails} | ${data.metrics.checks.values.fails} failed |`,
    `| checks passed | ${(data.metrics.checks.values.rate * 100).toFixed(2)} % | 100 % |`,
    '',
  ].join('\n');
  return {
    stdout: `${markdown}\n`,
    '/results/summary.md': markdown,
    '/results/load.xml': junit(data),
  };
}
