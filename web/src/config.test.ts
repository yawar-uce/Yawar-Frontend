import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeConfig } from './config';

/** config.ts reads its sources when it is imported, so every case imports it again. */
async function load(runtime?: RuntimeConfig) {
  window.__YAWAR_CONFIG__ = runtime;
  vi.resetModules();
  return import('./config');
}

function viteEnv(apiUrl: string, keycloakUrl: string, realm: string, clientId: string) {
  vi.stubEnv('VITE_API_URL', apiUrl);
  vi.stubEnv('VITE_KEYCLOAK_URL', keycloakUrl);
  vi.stubEnv('VITE_KEYCLOAK_REALM', realm);
  vi.stubEnv('VITE_KEYCLOAK_CLIENT_ID', clientId);
}

describe('config', () => {
  afterEach(() => {
    delete window.__YAWAR_CONFIG__;
    vi.unstubAllEnvs();
  });

  it('offers the Google sign-in unless /config.js or the build says off', async () => {
    expect((await load({})).googleSignIn).toBe(true);
    expect((await load({ googleSignIn: 'on' })).googleSignIn).toBe(true);
    expect((await load({ googleSignIn: 'off' })).googleSignIn).toBe(false);
    vi.stubEnv('VITE_GOOGLE_SIGN_IN', 'off');
    expect((await load({})).googleSignIn).toBe(false);
    // /config.js wins over the build.
    expect((await load({ googleSignIn: 'on' })).googleSignIn).toBe(true);
  });

  it('prefers the values of /config.js over the build variables', async () => {
    viteEnv('http://build.test', 'http://build.test/auth', 'build-realm', 'build-client');

    const config = await load({
      apiUrl: 'https://yawar.example.test',
      keycloakUrl: 'https://yawar.example.test/auth',
      realm: 'yawar-production',
      clientId: 'yawar-web',
    });

    expect(config.apiUrl).toBe('https://yawar.example.test');
    expect(config.keycloakConfig).toEqual({
      url: 'https://yawar.example.test/auth',
      realm: 'yawar-production',
      clientId: 'yawar-web',
    });
  });

  it('uses the build variables when /config.js sets nothing (local, desktop and mobile builds)', async () => {
    viteEnv('http://build.test', 'http://build.test/auth', 'build-realm', 'yawar-mobile');

    const config = await load({});

    expect(config.apiUrl).toBe('http://build.test');
    expect(config.keycloakConfig).toEqual({ url: 'http://build.test/auth', realm: 'build-realm', clientId: 'yawar-mobile' });
  });

  it('renews the token 60 s before it expires unless /config.js or the build gives another margin', async () => {
    expect((await load({})).refreshMarginSeconds).toBe(60);
    vi.stubEnv('VITE_TOKEN_REFRESH_MARGIN_SECONDS', '90');
    expect((await load({})).refreshMarginSeconds).toBe(90);
    expect((await load({ refreshMarginSeconds: '45' })).refreshMarginSeconds).toBe(45);
  });

  it.each(['0', '-5', 'soon', '1.5'])('ignores the margin %j', async (value) => {
    expect((await load({ refreshMarginSeconds: value })).refreshMarginSeconds).toBe(60);
  });

  describe('the address of the WebSocket', () => {
    it('is empty unless /config.js or the build gives one: then it is on the host of the API', async () => {
      expect((await load({})).wsUrl).toBeUndefined();
      expect((await load({ wsUrl: '' })).wsUrl).toBeUndefined();
    });

    it('comes from /config.js, else from the build', async () => {
      vi.stubEnv('VITE_WS_URL', 'ws://localhost:8086');
      expect((await load({})).wsUrl).toBe('ws://localhost:8086');
      expect((await load({ wsUrl: 'wss://yawar.example.test' })).wsUrl).toBe('wss://yawar.example.test');
    });

    it.each(['https://yawar.example.test', 'wss://yawar.example.test/', 'wss://yawar.example.test/ws', 'wss://user@yawar.example.test', 'yawar.example.test'])('ignores %j', async (value) => {
      vi.stubEnv('VITE_WS_URL', value);
      expect((await load({})).wsUrl).toBeUndefined();
      expect((await load({ wsUrl: value })).wsUrl).toBeUndefined();
    });
  });

  it('falls back to the local defaults', async () => {
    viteEnv('', '', '', '');

    const config = await load(undefined);

    expect(config.apiUrl).toBe('http://localhost:8000');
    expect(config.keycloakConfig).toEqual({ url: 'http://localhost:8080', realm: 'yawar-dev', clientId: 'yawar-web' });
  });
});
