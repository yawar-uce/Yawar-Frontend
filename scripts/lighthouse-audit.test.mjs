import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  auditConfigJs,
  checkReports,
  closedPortUrl,
  CONFIGS,
  GUARD_PLAN,
  landingProblems,
  prepareAuditDist,
  runAudit,
  runGuard,
  spawnLhci,
  startKeycloakStub,
} from './lighthouse-audit.mjs';

const LANDING_NODE = {
  type: 'node',
  selector: 'div.home > section.home-hero > div.home-hero__copy > p.home-hero__lede',
  snippet: '<p class="home-hero__lede">',
  nodeLabel: 'Yawar conecta a donantes, hospitales y bancos de sangre en una sola red…',
};
const lhr = (node = LANDING_NODE, extra = {}) => ({
  finalDisplayedUrl: 'http://localhost:4000/',
  audits: { 'lcp-breakdown-insight': { details: { items: [{ type: 'table' }, ...(node ? [node] : [])] } } },
  ...extra,
});

describe('landingProblems', () => {
  it('accepts a report whose largest element is in the landing', () => {
    expect(landingProblems(lhr())).toEqual([]);
  });

  it('rejects a report whose largest element is the "Cargando…" state', () => {
    const loading = { type: 'node', selector: 'div.ui-state.ui-loading', snippet: '<div class="ui-state ui-loading">', nodeLabel: 'Cargando…' };

    const problems = landingProblems(lhr(loading));

    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/loading state/);
  });

  it('rejects a report whose largest element is another page', () => {
    const other = { type: 'node', selector: 'main > h1', snippet: '<h1>', nodeLabel: 'Página no encontrada' };

    expect(landingProblems(lhr(other))[0]).toMatch(/not in the landing page: main > h1/);
  });

  it('rejects a report with no largest element, and one of another URL, and one that failed', () => {
    expect(landingProblems(lhr(null))[0]).toMatch(/nothing was painted/);
    expect(landingProblems(lhr(LANDING_NODE, { finalDisplayedUrl: 'http://localhost:4000/signup' }))[0]).toMatch(/is \/signup, not the landing/);
    expect(landingProblems(lhr(LANDING_NODE, { runtimeError: { code: 'NO_FCP' } }))[0]).toMatch(/NO_FCP/);
  });

  it('reads the node of the older audit too', () => {
    const old = { finalUrl: 'http://x/', audits: { 'largest-contentful-paint-element': { details: { items: [{ items: [{ node: LANDING_NODE }] }] } } } };

    expect(landingProblems(old)).toEqual([]);
  });
});

describe('with a folder of reports', () => {
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'yawar-lhr-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('names the report that is not the landing', () => {
    writeFileSync(join(dir, 'lhr-1.json'), JSON.stringify(lhr()));
    writeFileSync(join(dir, 'lhr-2.json'), JSON.stringify(lhr({ type: 'node', selector: 'div.ui-loading', nodeLabel: 'Cargando…' })));
    writeFileSync(join(dir, 'lhr-2.html'), 'not read');

    const { reports, problems } = checkReports(dir);

    expect(reports).toBe(2);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^lhr-2\.json: the largest element is a loading state/);
  });

  it('is a problem when there is no report', () => {
    expect(checkReports(dir).problems[0]).toMatch(/no Lighthouse report/);
    expect(checkReports(join(dir, 'missing')).problems[0]).toMatch(/no Lighthouse report/);
  });
});

describe('the Keycloak stub', () => {
  it('answers the two requests of the silent check like a Keycloak with no session', async () => {
    const stub = await startKeycloakStub();
    try {
      const base = `${stub.url}/realms/yawar-dev/protocol/openid-connect`;

      const frame = await fetch(`${base}/3p-cookies/step1.html`);
      const auth = await fetch(`${base}/auth?redirect_uri=${encodeURIComponent('http://app/silent-check-sso.html')}&state=abc%20d`, { redirect: 'manual' });
      const unknown = await fetch(`${stub.url}/other`);

      expect(await frame.text()).toContain('postMessage("supported"');
      expect(auth.status).toBe(302);
      expect(auth.headers.get('location')).toBe('http://app/silent-check-sso.html#error=login_required&state=abc%20d');
      expect(unknown.status).toBe(404);
    } finally {
      await stub.close();
    }
  });

  it('can leave the silent check request open, as a Keycloak that never answers it', async () => {
    const stub = await startKeycloakStub({ silentFrame: 'never' });
    try {
      const base = `${stub.url}/realms/yawar-dev/protocol/openid-connect`;
      const frame = await fetch(`${base}/3p-cookies/step1.html`);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 300);

      // The cookie check still answers "supported": only /auth hangs, which is the step keycloak-js does not bound.
      expect(await frame.text()).toContain('postMessage("supported"');
      await expect(fetch(`${base}/auth?redirect_uri=http%3A%2F%2Fapp%2F&state=s`, { signal: controller.signal })).rejects.toThrow();
      clearTimeout(timer);
    } finally {
      await stub.close();
    }
  });

  it('gives an address where nothing listens', async () => {
    const url = await closedPortUrl();

    await expect(fetch(url)).rejects.toThrow();
  });
});

describe('the audit copy of the build', () => {
  it('points /config.js at the given Keycloak and leaves the build as it was', () => {
    const root = mkdtempSync(join(tmpdir(), 'yawar-copy-'));
    try {
      mkdirSync(join(root, 'dist'));
      writeFileSync(join(root, 'dist', 'config.js'), 'window.__YAWAR_CONFIG__ = {};\n');
      writeFileSync(join(root, 'dist', 'index.html'), '<html></html>');

      prepareAuditDist(join(root, 'dist'), 'http://127.0.0.1:9', join(root, 'copy'));

      expect(readFileSync(join(root, 'copy', 'config.js'), 'utf8')).toBe(auditConfigJs('http://127.0.0.1:9'));
      expect(readFileSync(join(root, 'copy', 'index.html'), 'utf8')).toBe('<html></html>');
      expect(readFileSync(join(root, 'dist', 'config.js'), 'utf8')).toBe('window.__YAWAR_CONFIG__ = {};\n');
      expect(auditConfigJs('http://k')).toContain('"keycloakUrl":"http://k"');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('runAudit', () => {
  let web;
  const log = vi.fn();
  /** Writes the report of the run as lhci would, and returns the status. */
  const fakeLhci = (statuses, reportFor = () => lhr()) => {
    const calls = [];
    const spawn = async (config, dist, env) => {
      calls.push({ config: config.name, dist, env, configJs: readFileSync(join(dist, 'config.js'), 'utf8') });
      mkdirSync(join(web, '.lighthouseci'), { recursive: true });
      writeFileSync(join(web, '.lighthouseci', 'lhr-1.json'), JSON.stringify(reportFor(config.name)));
      return statuses[config.name] ?? 0;
    };
    return { spawn, calls };
  };

  beforeEach(() => {
    web = mkdtempSync(join(tmpdir(), 'yawar-web-'));
    mkdirSync(join(web, 'dist'));
    writeFileSync(join(web, 'dist', 'index.html'), '<html></html>');
    writeFileSync(join(web, 'dist', 'config.js'), 'window.__YAWAR_CONFIG__ = {};\n');
    log.mockClear();
  });
  afterEach(() => rmSync(web, { recursive: true, force: true }));

  it('runs mobile then desktop on a copy that points at the stub, with a private temp dir, and passes', async () => {
    const { spawn, calls } = fakeLhci({});

    const { ok, results } = await runAudit({ web, spawn, log });

    expect(ok).toBe(true);
    expect(calls.map((call) => call.config)).toEqual(CONFIGS.map((config) => config.name));
    expect(calls[0].configJs).toMatch(/"keycloakUrl":"http:\/\/127\.0\.0\.1:\d+"/);
    expect(calls[0].dist).not.toBe(join(web, 'dist'));
    expect(calls[0].env.TMPDIR).toMatch(/yawar-lighthouse-.*\/tmp$/);
    expect(results.map((result) => result.reports)).toEqual([1, 1]);
    expect(readFileSync(join(web, 'dist', 'config.js'), 'utf8')).toBe('window.__YAWAR_CONFIG__ = {};\n');
  });

  it('clears the reports of an earlier run first', async () => {
    mkdirSync(join(web, 'lighthouse-results', 'mobile'), { recursive: true });
    writeFileSync(join(web, 'lighthouse-results', 'mobile', 'old.json'), '{}');
    const { spawn } = fakeLhci({});

    await runAudit({ web, spawn, log });

    expect(existsSync(join(web, 'lighthouse-results'))).toBe(false);
  });

  it('serves the stub while lhci runs', async () => {
    let answered;
    const spawn = async (config, dist) => {
      const { keycloakUrl } = JSON.parse(readFileSync(join(dist, 'config.js'), 'utf8').match(/= (.*);/)[1]);
      answered = (await fetch(`${keycloakUrl}/realms/yawar-dev/protocol/openid-connect/3p-cookies/step1.html`)).status;
      mkdirSync(join(web, '.lighthouseci'), { recursive: true });
      writeFileSync(join(web, '.lighthouseci', 'lhr-1.json'), JSON.stringify(lhr()));
      return 0;
    };

    await runAudit({ web, spawn, log });

    expect(answered).toBe(200);
  });

  it('runs desktop even when mobile fails, and reports failure', async () => {
    const { spawn, calls } = fakeLhci({ mobile: 1 });

    const { ok, results } = await runAudit({ web, spawn, log });

    expect(calls).toHaveLength(2);
    expect(ok).toBe(false);
    expect(results.map((result) => result.status)).toEqual([1, 0]);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('Lighthouse mobile: lhci exited with 1'));
  });

  it('fails when the audited page is not the landing, even if lhci passed', async () => {
    const loading = { type: 'node', selector: 'div.ui-loading', nodeLabel: 'Cargando…' };
    const { spawn } = fakeLhci({}, (name) => (name === 'desktop' ? lhr(loading) : lhr()));

    const { ok, results } = await runAudit({ web, spawn, log });

    expect(ok).toBe(false);
    expect(results[0].problems).toEqual([]);
    expect(results[1].problems[0]).toMatch(/loading state/);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('::error::Lighthouse desktop'));
  });

  it('audits with a silent check that never answers in "hang" mode, and keeps each mode in its own folder', async () => {
    const outputDirs = [];
    const spawn = async (config, dist) => {
      outputDirs.push(config.outputDir);
      mkdirSync(join(web, '.lighthouseci'), { recursive: true });
      writeFileSync(join(web, '.lighthouseci', 'lhr-1.json'), JSON.stringify(lhr()));
      hung = (async () => {
        const { keycloakUrl } = JSON.parse(readFileSync(join(dist, 'config.js'), 'utf8').match(/= (.*);/)[1]);
        const controller = new AbortController();
        setTimeout(() => controller.abort(), 200);
        return fetch(`${keycloakUrl}/realms/yawar-dev/protocol/openid-connect/auth?redirect_uri=http%3A%2F%2Fapp%2F&state=s`, { signal: controller.signal }).then(
          () => false,
          () => true,
        );
      })();
      return 0;
    };
    let hung;

    await runAudit({ web, keycloak: 'hang', configs: CONFIGS.filter((config) => config.name === 'mobile'), spawn, log });

    expect(await hung).toBe(true);
    expect(outputDirs).toEqual(['./lighthouse-results/mobile-hang']);
  });

  it('audits with a closed Keycloak port when asked, and with the config of the build in "dist" mode', async () => {
    const down = fakeLhci({});
    await runAudit({ web, keycloak: 'down', spawn: down.spawn, log });
    expect(down.calls[0].configJs).toContain('"keycloakUrl":"http://127.0.0.1:');

    const asBuilt = fakeLhci({});
    await runAudit({ web, keycloak: 'dist', spawn: asBuilt.spawn, log });
    expect(asBuilt.calls[0].dist).toBe(join(web, 'dist'));
    expect(asBuilt.calls[0].configJs).toBe('window.__YAWAR_CONFIG__ = {};\n');
  });

  it('does nothing without a build', async () => {
    rmSync(join(web, 'dist'), { recursive: true });
    const { spawn, calls } = fakeLhci({});

    const { ok } = await runAudit({ web, spawn, log });

    expect(ok).toBe(false);
    expect(calls).toHaveLength(0);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('run "npm run build" first'));
  });
});

describe('runAudit of a page that is already served', () => {
  let web;
  const log = vi.fn();
  beforeEach(() => {
    web = mkdtempSync(join(tmpdir(), 'yawar-web-'));
    log.mockClear();
  });
  afterEach(() => rmSync(web, { recursive: true, force: true }));

  it('needs no build, starts no stub and keeps the reports in <config>-url', async () => {
    const calls = [];
    const spawn = async (config, dist) => {
      calls.push({ name: config.name, url: config.url, outputDir: config.outputDir, dist });
      mkdirSync(join(web, '.lighthouseci'), { recursive: true });
      writeFileSync(join(web, '.lighthouseci', 'lhr-1.json'), JSON.stringify(lhr()));
      return 0;
    };

    const { ok } = await runAudit({ web, url: 'http://localhost:8090/', spawn, log });

    expect(ok).toBe(true);
    expect(calls.map((call) => [call.name, call.url, call.outputDir])).toEqual([
      ['mobile', 'http://localhost:8090/', './lighthouse-results/mobile-url'],
      ['desktop', 'http://localhost:8090/', './lighthouse-results/desktop-url'],
    ]);
    expect(calls.every((call) => !call.dist.includes('yawar-lighthouse-'))).toBe(true);
  });

  it('still fails when what was audited is not the landing page', async () => {
    const spawn = async () => {
      mkdirSync(join(web, '.lighthouseci'), { recursive: true });
      writeFileSync(join(web, '.lighthouseci', 'lhr-1.json'), JSON.stringify(lhr(undefined, { runtimeError: { code: 'NO_FCP' } })));
      return 0;
    };

    expect((await runAudit({ web, url: 'http://localhost:8090/', configs: [CONFIGS[0]], spawn, log })).ok).toBe(false);
  });
});

describe('runGuard', () => {
  let web;
  const log = vi.fn();
  const record = (reportFor = () => lhr(), statusFor = () => 0) => {
    const calls = [];
    const spawn = async (config, dist) => {
      const { keycloakUrl } = JSON.parse(readFileSync(join(dist, 'config.js'), 'utf8').match(/= (.*);/)[1]);
      calls.push({ label: config.outputDir.replace('./lighthouse-results/', ''), keycloakUrl });
      mkdirSync(join(web, '.lighthouseci'), { recursive: true });
      writeFileSync(join(web, '.lighthouseci', 'lhr-1.json'), JSON.stringify(reportFor(config.outputDir)));
      return statusFor(config.outputDir);
    };
    return { spawn, calls };
  };

  beforeEach(() => {
    web = mkdtempSync(join(tmpdir(), 'yawar-guard-'));
    mkdirSync(join(web, 'dist'));
    writeFileSync(join(web, 'dist', 'index.html'), '<html></html>');
    writeFileSync(join(web, 'dist', 'config.js'), 'window.__YAWAR_CONFIG__ = {};\n');
    log.mockClear();
  });
  afterEach(() => rmSync(web, { recursive: true, force: true }));

  it('is the stub (mobile and desktop), then mobile with Keycloak down, then mobile with the silent frame stuck', () => {
    expect(GUARD_PLAN.map((step) => [step.keycloak, step.configs.map((config) => config.name)])).toEqual([
      ['stub', ['mobile', 'desktop']],
      ['down', ['mobile']],
      ['hang', ['mobile']],
    ]);
  });

  it('runs all four audits, each in its own folder, and passes when they all do', async () => {
    const { spawn, calls } = record();

    const { ok, results } = await runGuard({ web, spawn, log });

    expect(ok).toBe(true);
    expect(calls.map((call) => call.label)).toEqual(['mobile', 'desktop', 'mobile-down', 'mobile-hang']);
    expect(results.map((result) => result.keycloak)).toEqual(['stub', 'stub', 'down', 'hang']);
    // One Keycloak per mode: mobile and desktop share the stub, down and hang each get their own address.
    expect(new Set(calls.map((call) => call.keycloakUrl)).size).toBe(3);
    expect(calls[0].keycloakUrl).toBe(calls[1].keycloakUrl);
  });

  it('fails when only the audit with Keycloak down fails, and still runs the one after it', async () => {
    const { spawn, calls } = record(undefined, (dir) => (dir.endsWith('mobile-down') ? 1 : 0));

    const { ok } = await runGuard({ web, spawn, log });

    expect(ok).toBe(false);
    expect(calls).toHaveLength(4);
    expect(log).toHaveBeenCalledWith('Lighthouse mobile-down (Keycloak down): FAILED');
    expect(log).toHaveBeenCalledWith('Lighthouse mobile-hang (Keycloak hang): passed');
  });

  it('fails when with Keycloak down the page painted is not the landing, even if lhci passed (the original bug)', async () => {
    const loading = { type: 'node', selector: 'div.ui-loading', nodeLabel: 'Cargando…' };
    const { spawn } = record((dir) => (dir.endsWith('mobile-down') ? lhr(loading) : lhr()));

    const { ok, results } = await runGuard({ web, spawn, log });

    expect(ok).toBe(false);
    expect(results.find((result) => result.name === 'mobile-down').problems[0]).toMatch(/loading state/);
  });

  it('clears the reports of an earlier run once, at the start, and does nothing without a build', async () => {
    mkdirSync(join(web, 'lighthouse-results', 'mobile'), { recursive: true });
    writeFileSync(join(web, 'lighthouse-results', 'mobile', 'old.json'), '{}');
    const { spawn } = record();
    await runGuard({ web, spawn, log });
    expect(existsSync(join(web, 'lighthouse-results', 'mobile', 'old.json'))).toBe(false);

    rmSync(join(web, 'dist'), { recursive: true });
    const none = record();
    expect((await runGuard({ web, spawn: none.spawn, log })).ok).toBe(false);
    expect(none.calls).toHaveLength(0);
  });
});

describe('spawnLhci', () => {
  const config = { name: 'mobile', file: 'lighthouserc.json' };

  it('resolves with the exit status of the process and passes the config and the build to it', async () => {
    const script = 'process.exit(process.argv.includes("--config=lighthouserc.json") && process.argv.includes("--collect.staticDistDir=/d") ? 3 : 9)';

    const status = await spawnLhci(config, '/d', process.env, tmpdir(), [process.execPath, '-e', script, '--']);

    expect(status).toBe(3);
  });

  it('does not block this process while the child runs (the Keycloak stub lives here)', async () => {
    let ticked = false;
    const timer = setTimeout(() => (ticked = true), 20);
    const child = spawnLhci(config, '/d', process.env, tmpdir(), [process.execPath, '-e', 'setTimeout(() => {}, 400)', '--']);

    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(ticked).toBe(true);
    expect(await child).toBe(0);
    clearTimeout(timer);
  });

  it('tells lhci where to keep the reports of this run', async () => {
    const script = 'process.exit(process.argv.includes("--upload.outputDir=./lighthouse-results/mobile-down") ? 4 : 9)';

    const status = await spawnLhci({ ...config, outputDir: './lighthouse-results/mobile-down' }, '/d', process.env, tmpdir(), [process.execPath, '-e', script, '--']);

    expect(status).toBe(4);
  });

  it('audits a page that is already served: its address, and no static server', async () => {
    const script = 'process.exit(process.argv.includes("--collect.url=http://x:8/") && process.argv.includes("--collect.staticDistDir=") ? 5 : 9)';

    const status = await spawnLhci({ ...config, url: 'http://x:8/' }, null, process.env, tmpdir(), [process.execPath, '-e', script, '--']);

    expect(status).toBe(5);
  });

  it('resolves with 1 when the program does not exist', async () => {
    expect(await spawnLhci(config, '/d', process.env, tmpdir(), ['yawar-no-such-program'])).toBe(1);
  });
});
