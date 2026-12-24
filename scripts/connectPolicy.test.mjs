import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { connectPolicy, connectPolicyPlugin } from './connectPolicy.mjs';

const EDGE = 'https://abcdef1234.execute-api.us-east-1.amazonaws.com';
const SITE = 'https://yawar.example.test';
/** The WebSocket of the messages lives on the host of the API, and nowhere else (YAW-378). */
const EDGE_WS = EDGE.replace('https', 'wss');
const SITE_WS = SITE.replace('https', 'wss');

describe('connectPolicy', () => {
  it('lets the app call itself, the edge (also as a WebSocket) and Keycloak, and nothing else', () => {
    expect(connectPolicy({ apiUrl: EDGE, keycloakUrl: `${SITE}/auth` })).toBe(`connect-src 'self' ${EDGE} ${EDGE_WS} ${SITE}`);
  });

  it('names the public host once when the edge is off (API and Keycloak share it)', () => {
    expect(connectPolicy({ apiUrl: SITE, keycloakUrl: `${SITE}/auth` })).toBe(`connect-src 'self' ${SITE} ${SITE_WS}`);
  });

  it('is the local stack without values', () => {
    expect(connectPolicy({})).toBe("connect-src 'self' http://localhost:8000 ws://localhost:8000 http://localhost:8080");
  });

  it('refuses something that is not an address, instead of writing a broken policy', () => {
    expect(() => connectPolicy({ apiUrl: "x'; script-src *" })).toThrow();
  });
});

describe('connectPolicyPlugin', () => {
  it('puts the policy in the head before any script', () => {
    const [tag] = connectPolicyPlugin({ apiUrl: EDGE, keycloakUrl: SITE }).transformIndexHtml();

    expect(tag).toEqual({
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: `connect-src 'self' ${EDGE} ${EDGE_WS} ${SITE}` },
      injectTo: 'head-prepend',
    });
  });

  it.each(['desktop', 'mobile'])('is part of the build of %s', (app) => {
    expect(readFileSync(new URL(`../${app}/scripts/build.mjs`, import.meta.url), 'utf8')).toContain('connectPolicyPlugin(');
  });
});

// The web image writes its policy when it starts. The script runs here as it is, on a folder of the test instead of /tmp/yawar.
describe('the policy of the web image', () => {
  const policyOf = (env) => {
    const folder = mkdtempSync(join(tmpdir(), 'yawar-policy-'));
    try {
      const script = join(folder, 'config.sh');
      writeFileSync(script, readFileSync(new URL('../web/docker/40-yawar-config.sh', import.meta.url), 'utf8').replaceAll('/tmp/yawar', folder));
      execFileSync('sh', [script], { env: { PATH: process.env.PATH, REALM: 'yawar', CLIENT_ID: 'yawar-web', ...env }, stdio: 'pipe' });
      return /"(.*)"/.exec(readFileSync(join(folder, 'content-security-policy.inc'), 'utf8'))[1];
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  };

  it.each([
    ['the edge is on', { API_URL: EDGE, KEYCLOAK_URL: `${SITE}/auth` }],
    ['the edge is off', { API_URL: SITE, KEYCLOAK_URL: `${SITE}/auth` }],
    ['it is local, without TLS', { API_URL: 'http://localhost:8000', KEYCLOAK_URL: 'http://localhost:8080' }],
  ])('is the one of the other clients when %s', (_, env) => {
    expect(policyOf(env)).toBe(connectPolicy({ apiUrl: env.API_URL, keycloakUrl: env.KEYCLOAK_URL }));
  });

  it('is what check-web-image.sh expects of a running image', () => {
    expect(readFileSync(new URL('./check-web-image.sh', import.meta.url), 'utf8')).toContain("policy=\"connect-src 'self' $(address apiUrl) $(address apiUrl | sed 's/^http/ws/')\"");
  });
});

// The origins the backend allows besides the site (gateway.api.corsOrigins of its chart, the CORS of the edge in Terraform).
// An app served from another origin would have every call refused by the browser.
describe('the origins of the apps', () => {
  const ALLOWED = ['http://localhost:5180', 'http://localhost', 'https://localhost'];
  const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

  it('Android is one of them', () => {
    const { server } = JSON.parse(read('mobile/capacitor.config.json'));
    expect(ALLOWED).toContain(`${server.androidScheme}://${server.hostname ?? 'localhost'}`);
  });

  it('desktop is one of them', () => {
    const port = /^const PORT = (\d+);$/m.exec(read('desktop/src/main.js'))?.[1];
    expect(ALLOWED).toContain(`http://localhost:${port}`);
  });
});
