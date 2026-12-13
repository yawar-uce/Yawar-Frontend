#!/usr/bin/env node
// Lighthouse audit of the web build (YAW-247): runs Lighthouse CI on a copy of web/dist whose Keycloak is a local stub, and
// checks that what was audited is the real landing page.
//
// The guard is four audits, because one cannot see the failure this guard exists for. Public pages must paint whatever the
// state of Keycloak, and an audit against a stub that answers instantly proves nothing about that (the page that waited for
// Keycloak was green there):
//   1. stub, mobile:   a Keycloak with no session that answers at once.
//   2. stub, desktop:  the same stub, on a desktop screen.
//   3. down, mobile:   a closed port, so every request to Keycloak is refused.
//   4. hang, mobile:   the third-party-cookie check answers "supported" and the silent check-sso request (/auth) never gets an
//                      answer, the one case keycloak-js does not bound by itself.
// The thresholds (median of 3, every category >= 0.9) and the landing check apply to all of them.
//
// Why a stub and a copy of the build: the app asks Keycloak (silent check-sso) on every load. Pointing the audit at a
// Keycloak on localhost:8080 makes the result depend on the machine (CI has none; a developer's stack blocks the iframe with
// `frame-ancestors 'self'`), and each of those fills the console with errors that lower Best Practices. Only the copy gets
// another /config.js (the runtime configuration, web/public/config.js, is not touched).
//
// Why the report check: Lighthouse scores whatever it loaded. When the page showed "Cargando…" while it waited for the
// session, the audit was green on a page that was not the landing. After each run the reports are read and the audit fails
// when the largest element painted is not inside the landing.
//
// Usage (from web/, after the build and with CHROME_PATH set):
//   node ../scripts/lighthouse-audit.mjs [--keycloak=all|stub|down|hang|dist]
//   all (default): the four audits above. stub, down, hang: one of them, mobile and desktop. dist: the config.js of the
//   build as it is (whatever runs on localhost:8080).
//   node ../scripts/lighthouse-audit.mjs --url=http://localhost:8080/
//   audits a page that is already served (the web image running in Docker, a deployed site) instead of a copy of web/dist:
//   what nginx sends (compression, cache headers) counts, and so does the Keycloak the page is configured for. Reports in
//   web/lighthouse-results/{mobile,desktop}-url.
import { spawn as spawnChild } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const CONFIGS = [
  { name: 'mobile', file: 'lighthouserc.json' },
  { name: 'desktop', file: 'lighthouserc.desktop.json' },
];
export const MODES = ['stub', 'down', 'hang', 'dist'];
/** The audits of the guard: the Keycloak mode and the configs run against it. */
export const GUARD_PLAN = [
  { keycloak: 'stub', configs: CONFIGS },
  { keycloak: 'down', configs: CONFIGS.filter((config) => config.name === 'mobile') },
  { keycloak: 'hang', configs: CONFIGS.filter((config) => config.name === 'mobile') },
];
const REALM = 'yawar-dev';

/** The largest element Lighthouse painted, from the LCP insight (Lighthouse 12+) or the older audit. */
function lcpNode(lhr) {
  const insight = lhr.audits?.['lcp-breakdown-insight']?.details?.items?.find((item) => item.type === 'node');
  return insight ?? lhr.audits?.['largest-contentful-paint-element']?.details?.items?.[0]?.items?.[0]?.node ?? null;
}

/** What is wrong with a Lighthouse report as the audit of the landing page. Empty when it is the landing. */
export function landingProblems(lhr) {
  const problems = [];
  if (lhr.runtimeError) problems.push(`Lighthouse failed: ${lhr.runtimeError.code}`);
  const path = new URL(lhr.finalDisplayedUrl ?? lhr.finalUrl ?? 'http://x/?').pathname;
  if (path !== '/') problems.push(`the audited page is ${path}, not the landing page (/)`);
  const node = lcpNode(lhr);
  if (!node) return [...problems, 'the report has no largest-contentful-paint element: nothing was painted'];
  const text = `${node.nodeLabel ?? ''} ${node.snippet ?? ''}`;
  if (/Cargando/i.test(text) || /ui-loading/.test(`${node.selector ?? ''} ${node.snippet ?? ''}`)) {
    problems.push(`the largest element is a loading state ("${node.nodeLabel ?? node.snippet}"), not the landing`);
  } else if (!(node.selector ?? '').includes('.home')) {
    problems.push(`the largest element is not in the landing page: ${node.selector ?? 'unknown'}`);
  }
  return problems;
}

/** Reads the .lighthouseci/lhr-*.json of a run and returns its problems; a folder with no report is a problem too. */
export function checkReports(dir) {
  const files = existsSync(dir) ? readdirSync(dir).filter((file) => /^lhr-.*\.json$/.test(file)) : [];
  if (files.length === 0) return { reports: 0, problems: [`no Lighthouse report in ${dir}`] };
  const problems = files.flatMap((file) => landingProblems(JSON.parse(readFileSync(join(dir, file), 'utf8'))).map((problem) => `${file}: ${problem}`));
  return { reports: files.length, problems };
}

/**
 * A Keycloak with no session, enough for the silent check-sso of keycloak-js: the third-party-cookies frame says "supported"
 * and the authorization endpoint (prompt=none) sends the browser back with `login_required`. Listens on a free local port.
 * With `silentFrame: 'never'` the authorization endpoint accepts the request and never answers it: keycloak-js has no
 * timeout on that step, so only the timer of the app ends the wait.
 */
export function startKeycloakStub({ silentFrame = 'answers' } = {}) {
  const sockets = new Set();
  const base = `/realms/${REALM}/protocol/openid-connect`;
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://stub');
    if (url.pathname === `${base}/3p-cookies/step1.html`) {
      response.writeHead(200, { 'Content-Type': 'text/html' });
      return response.end('<script>parent.postMessage("supported", "*")</script>');
    }
    if (url.pathname === `${base}/auth` && silentFrame === 'never') return; // left open on purpose
    if (url.pathname === `${base}/auth`) {
      const redirect = url.searchParams.get('redirect_uri') ?? '/';
      const state = url.searchParams.get('state') ?? '';
      response.writeHead(302, { Location: `${redirect}#error=login_required&state=${encodeURIComponent(state)}` });
      return response.end();
    }
    response.writeHead(404);
    response.end();
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        url: `http://127.0.0.1:${port}`,
        // Requests that were left open must not keep the process alive.
        close: () => new Promise((done) => (server.close(done), sockets.forEach((socket) => socket.destroy()))),
      });
    });
  });
}

/** The address of a port where nothing listens (one that was just free), to audit the page without any Keycloak. */
export async function closedPortUrl() {
  const stub = await startKeycloakStub();
  await stub.close();
  return stub.url;
}

/** The runtime configuration the audited copy uses. Same shape as web/public/config.js. */
export const auditConfigJs = (keycloakUrl) =>
  `window.__YAWAR_CONFIG__ = ${JSON.stringify({ keycloakUrl, realm: REALM, clientId: 'yawar-web' })};\n`;

/** Copies the build to a new folder with the audit /config.js. The original build is left as it is. */
export function prepareAuditDist(dist, keycloakUrl, target) {
  cpSync(dist, target, { recursive: true });
  writeFileSync(join(target, 'config.js'), auditConfigJs(keycloakUrl));
  return target;
}

/**
 * Runs the audit against one Keycloak mode. `spawn(config, distDir, env, web)` runs lhci and returns its exit status, or a
 * promise of it (injectable for tests); `config.outputDir` is where it keeps the reports. All the configs always run, even
 * if the first fails; the result is ok only when every run and every report check passed.
 */
export async function runAudit({ web, keycloak = 'stub', url, configs = CONFIGS, spawn = spawnLhci, log = console.log, clean = true }) {
  const dist = join(web, 'dist');
  if (!url && !existsSync(join(dist, 'index.html'))) {
    log(`No build in ${dist}: run "npm run build" first.`);
    return { ok: false, results: [] };
  }
  // Reports of an earlier run must not be mixed with this one in the artifact.
  if (clean) rmSync(join(web, 'lighthouse-results'), { recursive: true, force: true });
  // A private temp folder: Lighthouse leaves its Chrome profiles in the temp dir, and they are removed with it.
  const work = mkdtempSync(join(tmpdir(), 'yawar-lighthouse-'));
  mkdirSync(join(work, 'tmp'));
  let stub;
  try {
    let keycloakUrl;
    if (url) {
      // A page that is already served: no copy of the build and no stub.
    } else if (keycloak === 'stub' || keycloak === 'hang') {
      stub = await startKeycloakStub({ silentFrame: keycloak === 'hang' ? 'never' : 'answers' });
      keycloakUrl = stub.url;
    } else if (keycloak === 'down') keycloakUrl = await closedPortUrl();
    let audited = dist;
    if (keycloakUrl) audited = prepareAuditDist(dist, keycloakUrl, join(work, 'dist'));
    log(url ? `Audit page: ${url} (its own Keycloak)` : `Audit build: ${audited}; Keycloak: ${keycloak}${keycloakUrl ? ` (${keycloakUrl})` : ' (config.js of the build)'}`);

    const env = { ...process.env, TMPDIR: join(work, 'tmp'), TMP: join(work, 'tmp'), TEMP: join(work, 'tmp') };
    const results = [];
    for (const config of configs) {
      // The reports of every mode are kept side by side: lighthouse-results/mobile, mobile-down, mobile-hang, desktop.
      const label = url ? `${config.name}-url` : keycloak === 'stub' ? config.name : `${config.name}-${keycloak}`;
      const status = await spawn({ ...config, ...(url ? { url } : {}), outputDir: `./lighthouse-results/${label}` }, audited, env, web);
      const { reports, problems } = checkReports(join(web, '.lighthouseci'));
      for (const problem of problems) log(`::error::Lighthouse ${label}: ${problem}`);
      if (status !== 0) log(`::error::Lighthouse ${label}: lhci exited with ${status} (a category under 0.9 or a failed run).`);
      results.push({ name: label, status, reports, problems });
    }
    return { ok: results.every((result) => result.status === 0 && result.problems.length === 0), results };
  } finally {
    await stub?.close();
    rmSync(work, { recursive: true, force: true });
  }
}

/**
 * The whole guard: every audit of GUARD_PLAN, one after the other, none skipped when another fails. Ok only if all passed.
 */
export async function runGuard({ web, plan = GUARD_PLAN, spawn = spawnLhci, log = console.log }) {
  if (!existsSync(join(web, 'dist', 'index.html'))) {
    log(`No build in ${join(web, 'dist')}: run "npm run build" first.`);
    return { ok: false, results: [] };
  }
  rmSync(join(web, 'lighthouse-results'), { recursive: true, force: true });
  const results = [];
  for (const { keycloak, configs } of plan) {
    const audit = await runAudit({ web, keycloak, configs, spawn, log, clean: false });
    results.push(...audit.results.map((result) => ({ ...result, keycloak })));
  }
  for (const result of results) log(`Lighthouse ${result.name} (Keycloak ${result.keycloak}): ${result.status === 0 && result.problems.length === 0 ? 'passed' : 'FAILED'}`);
  return { ok: results.length > 0 && results.every((result) => result.status === 0 && result.problems.length === 0), results };
}

/**
 * Runs `lhci autorun` for one config and resolves with its exit status. It must not block the event loop (no spawnSync):
 * the Keycloak stub lives in this same process and Chrome has to be answered while Lighthouse runs.
 */
export function spawnLhci(config, distDir, env, web, command = ['npx', 'lhci']) {
  return new Promise((resolve) => {
    const [program, ...prefix] = command;
    const outputDir = config.outputDir ? [`--upload.outputDir=${config.outputDir}`] : [];
    // A page that is already served is audited as it is: the static server of lhci is turned off (the rc names a folder).
    const target = config.url ? [`--collect.url=${config.url}`, '--collect.staticDistDir='] : [`--collect.staticDistDir=${distDir}`];
    const child = spawnChild(program, [...prefix, 'autorun', `--config=${config.file}`, ...target, ...outputDir], {
      cwd: web,
      env,
      stdio: 'inherit',
    });
    child.on('error', () => resolve(1));
    child.on('close', (status) => resolve(status ?? 1));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const url = process.argv.find((arg) => arg.startsWith('--url='))?.slice('--url='.length);
  if (url !== undefined && !/^https?:\/\//.test(url)) {
    console.error('--url needs an address that starts with http:// or https://.');
    process.exit(2);
  }
  if (url) process.exit((await runAudit({ web: process.cwd(), url })).ok ? 0 : 1);
  const keycloak = (process.argv.find((arg) => arg.startsWith('--keycloak=')) ?? '--keycloak=all').split('=')[1];
  if (keycloak !== 'all' && !MODES.includes(keycloak)) {
    console.error(`Unknown --keycloak=${keycloak}: use all, ${MODES.join(', ')}.`);
    process.exit(2);
  }
  const { ok } = keycloak === 'all' ? await runGuard({ web: process.cwd() }) : await runAudit({ web: process.cwd(), keycloak });
  process.exit(ok ? 0 : 1);
}
