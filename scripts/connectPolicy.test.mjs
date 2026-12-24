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

/** Not ws(s)://<host>[:port]: the app adds /ws by itself. */
const NOT_ALLOWED = [SITE, `${SITE_WS}/`, `${SITE_WS}/ws`, 'wss://user@yawar.example.test', 'wss://*', "wss://x'; script-src *", `${SITE_WS}\nwss://other.example.test`, 'yawar.example.test'];

describe('connectPolicy', () => {
  it('lets the app call itself, the edge (also as a WebSocket) and Keycloak, and nothing else', () => {
    expect(connectPolicy({ apiUrl: EDGE, keycloakUrl: `${SITE}/auth` })).toBe(`connect-src 'self' ${EDGE} ${EDGE_WS} ${SITE}`);
  });

  it('names the public host once when the edge is off (API and Keycloak share it)', () => {
    expect(connectPolicy({ apiUrl: SITE, keycloakUrl: `${SITE}/auth` })).toBe(`connect-src 'self' ${SITE} ${SITE_WS}`);
  });

  it('allows the WebSocket on its own host when it has one, and then not on the host of the API', () => {
    expect(connectPolicy({ apiUrl: EDGE, wsUrl: SITE_WS, keycloakUrl: `${SITE}/auth` })).toBe(`connect-src 'self' ${EDGE} ${SITE_WS} ${SITE}`);
    expect(connectPolicy({ apiUrl: EDGE, wsUrl: '', keycloakUrl: `${SITE}/auth` })).toBe(`connect-src 'self' ${EDGE} ${EDGE_WS} ${SITE}`);
  });

  it.each(NOT_ALLOWED)('refuses %j as the address of the WebSocket', (wsUrl) => {
    expect(() => connectPolicy({ apiUrl: EDGE, wsUrl, keycloakUrl: SITE })).toThrow('WebSocket');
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

  it.each(['desktop', 'mobile'])('is part of the build of %s, with the host of the WebSocket', (app) => {
    const script = readFileSync(new URL(`../${app}/scripts/build.mjs`, import.meta.url), 'utf8');
    expect(script).toContain('connectPolicyPlugin(');
    expect(script).toMatch(/VITE_WS_URL: wsUrl|wsUrl: env\.VITE_WS_URL/);
  });
});

/** The lines of check-web-image.sh that work out the policy, run on a /config.js. */
function expectedByTheImageCheck(config) {
  const lines = /^address\(\)[^]*?^\[ "\$\(address keycloakUrl\)"[^\n]*$/m.exec(readFileSync(new URL('./check-web-image.sh', import.meta.url), 'utf8'))[0];
  return execFileSync('bash', ['-c', `set -eu\n${lines}\nprintf %s "$policy"`], { env: { PATH: process.env.PATH, config }, encoding: 'utf8' });
}

// The web image writes its policy when it starts. The script runs here as it is, on a folder of the test instead of /tmp/yawar.
describe('the policy of the web image', () => {
  const startWith = (env) => {
    const folder = mkdtempSync(join(tmpdir(), 'yawar-policy-'));
    try {
      const script = join(folder, 'config.sh');
      writeFileSync(script, readFileSync(new URL('../web/docker/40-yawar-config.sh', import.meta.url), 'utf8').replaceAll('/tmp/yawar', folder));
      execFileSync('sh', [script], { env: { PATH: process.env.PATH, REALM: 'yawar', CLIENT_ID: 'yawar-web', ...env }, stdio: 'pipe' });
      return {
        policy: /"(.*)"/.exec(readFileSync(join(folder, 'content-security-policy.inc'), 'utf8'))[1],
        config: readFileSync(join(folder, 'config.js'), 'utf8'),
      };
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  };

  it.each([
    ['the edge is on', { API_URL: EDGE, KEYCLOAK_URL: `${SITE}/auth` }],
    ['the edge is off', { API_URL: SITE, KEYCLOAK_URL: `${SITE}/auth` }],
    ['it is local, without TLS', { API_URL: 'http://localhost:8000', KEYCLOAK_URL: 'http://localhost:8080' }],
    ['the WebSocket stays on the balancer', { API_URL: EDGE, WS_URL: SITE_WS, KEYCLOAK_URL: `${SITE}/auth` }],
    ['the WebSocket is local, on another port', { API_URL: 'http://localhost:8000', WS_URL: 'ws://localhost:8086', KEYCLOAK_URL: 'http://localhost:8080' }],
    ['the variable of the WebSocket is empty', { API_URL: EDGE, WS_URL: '', KEYCLOAK_URL: `${SITE}/auth` }],
  ])('is the one of the other clients when %s', (_, env) => {
    const { policy, config } = startWith(env);
    expect(policy).toBe(connectPolicy({ apiUrl: env.API_URL, wsUrl: env.WS_URL, keycloakUrl: env.KEYCLOAK_URL }));
    // The app reads the same host from /config.js; empty, it takes the one of the API.
    expect(config).toContain(`"wsUrl": "${env.WS_URL ?? ''}"`);
    // What check-web-image.sh expects of a running image, worked out from its /config.js.
    expect(expectedByTheImageCheck(config)).toBe(policy);
  });

  it.each(NOT_ALLOWED)('stops the container when WS_URL is %j, and says which variable it is', (value) => {
    expect(() => startWith({ API_URL: EDGE, WS_URL: value, KEYCLOAK_URL: `${SITE}/auth` })).toThrow('WS_URL');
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
