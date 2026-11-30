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
