import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { externalSignInOrigin, targetVariables } from './target.mjs';

describe('targetVariables', () => {
  it('leaves the build variables alone without PUBLIC_URL', () => {
    expect(targetVariables({})).toEqual({});
    expect(targetVariables({ PUBLIC_URL: '', YAWAR_ENV: '' })).toEqual({});
  });

  it.each(['qa', 'production'])('points a %s build at the Ingress of that environment', (name) => {
    expect(targetVariables({ PUBLIC_URL: 'https://yawar.example.test', YAWAR_ENV: name })).toEqual({
      VITE_API_URL: 'https://yawar.example.test',
      VITE_KEYCLOAK_URL: 'https://yawar.example.test/auth',
      VITE_KEYCLOAK_REALM: `yawar-${name}`,
    });
  });

  it.each([
    'http://yawar.example.test',
    'https://yawar.example.test/',
    'https://yawar.example.test/auth',
    'https://user@yawar.example.test',
    'yawar.example.test',
    'https://yawar.example.test\nVITE_API_URL=x',
  ])('refuses the address %j', (url) => {
    expect(() => targetVariables({ PUBLIC_URL: url, YAWAR_ENV: 'qa' })).toThrow('PUBLIC_URL');
  });

  it.each([undefined, '', 'dev'])('refuses the environment %j', (name) => {
    const env = { PUBLIC_URL: 'https://yawar.example.test', YAWAR_ENV: name };
    expect(() => targetVariables(env)).toThrow('YAWAR_ENV');
  });

  // ADR-051 of the backend: with the edge on the API is the execute-api host; with it off, the public host of the site.
  describe('with the edge', () => {
    const PUBLIC_URL = 'https://yawar.example.test';
    const EDGE_API_URL = 'https://abcdef1234.execute-api.us-east-1.amazonaws.com';

    it('on: the API is the execute-api URL and /auth stays on the public host', () => {
      expect(targetVariables({ PUBLIC_URL, EDGE_API_URL, YAWAR_ENV: 'qa' })).toEqual({
        VITE_API_URL: EDGE_API_URL,
        VITE_KEYCLOAK_URL: `${PUBLIC_URL}/auth`,
        VITE_KEYCLOAK_REALM: 'yawar-qa',
      });
    });

    it('off (an empty variable): the API is the public host', () => {
      expect(targetVariables({ PUBLIC_URL, EDGE_API_URL: '', YAWAR_ENV: 'production' }).VITE_API_URL).toBe(PUBLIC_URL);
    });

    it.each(['null', 'http://abcdef1234.execute-api.us-east-1.amazonaws.com', `${EDGE_API_URL}/`, `${EDGE_API_URL}/api`])('refuses the address %j', (url) => {
      expect(() => targetVariables({ PUBLIC_URL, EDGE_API_URL: url, YAWAR_ENV: 'qa' })).toThrow('EDGE_API_URL');
    });

    it('refuses an edge without the public host: the build would sign in against localhost', () => {
      expect(() => targetVariables({ EDGE_API_URL })).toThrow('PUBLIC_URL');
    });
  });
});

describe('how the builds receive the target', () => {
  const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

  it('is part of the cache key of the builds, so a change of edge never serves an old bundle', () => {
    expect(JSON.parse(read('turbo.json')).tasks.build.env).toEqual(expect.arrayContaining(['PUBLIC_URL', 'EDGE_API_URL', 'YAWAR_ENV']));
  });

  it.each([
    ['qa', '.github/workflows/qa.yml', 'vars.EDGE_API_URL'],
    ['production', '.github/workflows/release.yml', 'vars.PRODUCTION_EDGE_API_URL'],
  ])('comes from a variable in the pipeline of %s, for both apps', (_name, workflow, variable) => {
    const text = read(workflow);
    expect(text).toContain(variable);
    expect(text.match(/EDGE_API_URL: \$\{\{ needs\.[\w-]+\.outputs\.edge_api_url \}\}/g)).toHaveLength(2);
  });
});

describe('externalSignInOrigin', () => {
  it('is empty for the local Keycloak', () => {
    expect(externalSignInOrigin('http://localhost:8080')).toBeNull();
  });

  it('is the origin of any other Keycloak', () => {
    expect(externalSignInOrigin('https://yawar.example.test/auth')).toBe('https://yawar.example.test');
    expect(externalSignInOrigin('https://10.0.2.2:8443')).toBe('https://10.0.2.2:8443');
  });
});
