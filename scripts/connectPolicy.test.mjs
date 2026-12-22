import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { connectPolicy, connectPolicyPlugin } from './connectPolicy.mjs';

const EDGE = 'https://abcdef1234.execute-api.us-east-1.amazonaws.com';
const SITE = 'https://yawar.example.test';

describe('connectPolicy', () => {
  it('lets the app call itself, the edge and Keycloak, and nothing else', () => {
    expect(connectPolicy({ apiUrl: EDGE, keycloakUrl: `${SITE}/auth` })).toBe(`connect-src 'self' ${EDGE} ${SITE}`);
  });

  it('names the public host once when the edge is off (API and Keycloak share it)', () => {
    expect(connectPolicy({ apiUrl: SITE, keycloakUrl: `${SITE}/auth` })).toBe(`connect-src 'self' ${SITE}`);
  });

  it('is the local stack without values', () => {
    expect(connectPolicy({})).toBe("connect-src 'self' http://localhost:8000 http://localhost:8080");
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
      attrs: { 'http-equiv': 'Content-Security-Policy', content: `connect-src 'self' ${EDGE} ${SITE}` },
      injectTo: 'head-prepend',
    });
  });

  it.each(['desktop', 'mobile'])('is part of the build of %s', (app) => {
    expect(readFileSync(new URL(`../${app}/scripts/build.mjs`, import.meta.url), 'utf8')).toContain('connectPolicyPlugin(');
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
