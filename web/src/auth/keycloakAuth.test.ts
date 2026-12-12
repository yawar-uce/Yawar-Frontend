import type Keycloak from 'keycloak-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KEYCLOAK_MESSAGE_TIMEOUT_MS } from './initTimeout';
import { createKeycloakAuth } from './keycloakAuth';
import { readReturnTo, saveReturnTo } from './returnTo';

function fakeKeycloak(overrides: Record<string, unknown> = {}) {
  return {
    authenticated: true,
    token: 'jwt',
    tokenParsed: { name: 'Ana Torres' },
    realmAccess: { roles: ['donor', 'uma_authorization'] },
    init: vi.fn().mockResolvedValue(true),
    login: vi.fn().mockResolvedValue(undefined),
    logout: vi.fn().mockResolvedValue(undefined),
    register: vi.fn().mockResolvedValue(undefined),
    updateToken: vi.fn().mockResolvedValue(false),
    ...overrides,
  };
}

function authFor(keycloak: ReturnType<typeof fakeKeycloak>) {
  return createKeycloakAuth(keycloak as unknown as Keycloak, 'http://app');
}

beforeEach(() => sessionStorage.clear());

describe('createKeycloakAuth', () => {
  it('starts once with PKCE S256 and returns the session', async () => {
    const keycloak = fakeKeycloak();
    const auth = authFor(keycloak);

    const [first, second] = await Promise.all([auth.init(), auth.init()]);

    expect(keycloak.init).toHaveBeenCalledTimes(1);
    expect(keycloak.init).toHaveBeenCalledWith(
      expect.objectContaining({
        adapter: 'default',
        onLoad: 'check-sso',
        pkceMethod: 'S256',
        responseMode: 'fragment',
        silentCheckSsoRedirectUri: 'http://app/silent-check-sso.html',
        messageReceiveTimeout: KEYCLOAK_MESSAGE_TIMEOUT_MS,
      }),
    );
    expect(first).toEqual({ name: 'Ana Torres', roles: ['donor'] });
    expect(second).toBe(first);
  });

  describe('when the page is the return from the sign-in form', () => {
    const initOptions = async (location: { pathname: string; hash: string }) => {
      const keycloak = fakeKeycloak();
      await createKeycloakAuth(keycloak as unknown as Keycloak, 'http://app', { location }).init();
      return keycloak.init.mock.calls[0][0] as Record<string, unknown>;
    };

    it('does not start the silent check, so keycloak-js does not run its third-party-cookie frame first', async () => {
      const options = await initOptions({ pathname: '/callback', hash: '#state=abc&session_state=s&code=xyz' });

      expect(options).toEqual({ adapter: 'default', pkceMethod: 'S256', checkLoginIframe: false, responseMode: 'fragment' });
      expect(options).not.toHaveProperty('silentCheckSsoRedirectUri');
      expect(options).not.toHaveProperty('onLoad');
    });

    it('also skips it when the response is an error (the user cancelled or the code was refused)', async () => {
      const options = await initOptions({ pathname: '/callback', hash: '#error=access_denied&state=abc' });

      expect(options).not.toHaveProperty('silentCheckSsoRedirectUri');
    });

    it.each([
      ['/callback with no response', { pathname: '/callback', hash: '' }],
      ['/callback with a fragment that is not a response', { pathname: '/callback', hash: '#top' }],
      ['a response-looking fragment on another page', { pathname: '/', hash: '#state=abc&code=xyz' }],
      ['/callback with a code but no state', { pathname: '/callback', hash: '#code=xyz' }],
    ])('keeps the silent check on %s', async (_name, location) => {
      const options = await initOptions(location);

      expect(options).toMatchObject({ onLoad: 'check-sso', silentCheckSsoRedirectUri: 'http://app/silent-check-sso.html' });
    });

    it('reads the URL before init, not after (keycloak-js removes the response while it starts)', async () => {
      const location = { pathname: '/callback', hash: '#state=abc&code=xyz' };
      const keycloak = fakeKeycloak({
        init: vi.fn(async () => {
          location.hash = '';
          return true;
        }),
      });

      await createKeycloakAuth(keycloak as unknown as Keycloak, 'http://app', { location }).init();

      expect(keycloak.init.mock.calls[0][0]).not.toHaveProperty('silentCheckSsoRedirectUri');
    });
  });

  it('reads the account email from the token and keeps it in the session only', async () => {
    const auth = authFor(
      fakeKeycloak({ tokenParsed: { name: 'Ana Torres', email: 'ana@example.test' } }),
    );

    await expect(auth.init()).resolves.toEqual({
      name: 'Ana Torres',
      email: 'ana@example.test',
      roles: ['donor'],
    });
    expect(localStorage.length + sessionStorage.length).toBe(0);
  });

  describe('snapshot of an init that already settled', () => {
    it('is undefined until init answers, then the session, readable synchronously', async () => {
      const auth = authFor(fakeKeycloak());
      expect(auth.snapshot?.()).toBeUndefined();

      const pending = auth.init();
      expect(auth.snapshot?.()).toBeUndefined();
      await pending;

      expect(auth.snapshot?.()).toEqual({ session: { name: 'Ana Torres', roles: ['donor'] } });
    });

    it('holds "no session" as an answer, which is not the same as "not yet"', async () => {
      const auth = authFor(fakeKeycloak({ init: vi.fn().mockResolvedValue(false) }));

      await auth.init();

      expect(auth.snapshot?.()).toEqual({ session: null });
    });

    it('becomes "no session" when Keycloak ends the session, so a later page does not start from the old one', async () => {
      const keycloak = fakeKeycloak() as ReturnType<typeof fakeKeycloak> & { onAuthLogout?: () => void };
      const auth = authFor(keycloak);
      await auth.init();
      expect(auth.snapshot?.()).toEqual({ session: { name: 'Ana Torres', roles: ['donor'] } });

      keycloak.onAuthLogout?.();

      expect(auth.snapshot?.()).toEqual({ session: null });
    });

    it('keeps the logout when init answers after it', async () => {
      let answer: (authenticated: boolean) => void = () => {};
      const keycloak = fakeKeycloak({ init: vi.fn(() => new Promise<boolean>((resolve) => (answer = resolve))) }) as ReturnType<typeof fakeKeycloak> & {
        onAuthLogout?: () => void;
      };
      const auth = authFor(keycloak);
      const pending = auth.init();

      keycloak.onAuthLogout?.();
      answer(true);
      await pending;

      expect(auth.snapshot?.()).toEqual({ session: null });
    });

    it('stays undefined when init fails', async () => {
      const auth = authFor(fakeKeycloak({ init: vi.fn().mockRejectedValue(new Error('down')) }));

      await expect(auth.init()).rejects.toThrow('down');

      expect(auth.snapshot?.()).toBeUndefined();
    });
  });

  it('can start without the silent check, only completing a returning sign-in', async () => {
    const keycloak = fakeKeycloak();

    await createKeycloakAuth(keycloak as unknown as Keycloak, 'http://app', {
      silentSso: false,
    }).init();

    expect(keycloak.init).toHaveBeenCalledWith({
      adapter: 'default',
      pkceMethod: 'S256',
      checkLoginIframe: false,
      responseMode: 'fragment',
    });
  });

  it('returns no session for an anonymous visitor', async () => {
    const auth = authFor(fakeKeycloak({ init: vi.fn().mockResolvedValue(false) }));

    await expect(auth.init()).resolves.toBeNull();
  });

  it('falls back to the username and no roles when claims are missing', async () => {
    const auth = authFor(
      fakeKeycloak({ tokenParsed: { preferred_username: 'ana' }, realmAccess: undefined }),
    );

    await expect(auth.init()).resolves.toEqual({ name: 'ana', roles: [] });
  });

  it('logs in through /callback and remembers the requested page', async () => {
    const keycloak = fakeKeycloak();

    await authFor(keycloak).login('/donor');

    expect(keycloak.login).toHaveBeenCalledWith({
      redirectUri: 'http://app/callback',
      locale: 'es',
    });
    expect(readReturnTo()).toBe('/donor');
  });

  it('opens the sign-up form with the typed email', async () => {
    const keycloak = fakeKeycloak();

    await authFor(keycloak).register('/donor', 'ana@example.test');

    expect(keycloak.register).toHaveBeenCalledWith({
      redirectUri: 'http://app/callback',
      locale: 'es',
      loginHint: 'ana@example.test',
    });
    expect(readReturnTo()).toBe('/donor');
  });

  it('goes straight to Google', async () => {
    const keycloak = fakeKeycloak();

    await authFor(keycloak).loginWithGoogle('/donor');

    expect(keycloak.login).toHaveBeenCalledWith({
      redirectUri: 'http://app/callback',
      locale: 'es',
      idpHint: 'google',
    });
  });

  it('logs out back to the landing page', async () => {
    const keycloak = fakeKeycloak();

    await authFor(keycloak).logout();

    expect(keycloak.logout).toHaveBeenCalledWith({ redirectUri: 'http://app/' });
  });

  it('refreshes the token before handing it out', async () => {
    const keycloak = fakeKeycloak();

    await expect(authFor(keycloak).getToken()).resolves.toBe('jwt');
    expect(keycloak.updateToken).toHaveBeenCalledWith(30);
  });

  it('gives no token without a session or when the refresh fails', async () => {
    const anonymous = authFor(fakeKeycloak({ authenticated: false }));
    const expired = authFor(fakeKeycloak({ updateToken: vi.fn().mockRejectedValue(new Error()) }));

    await expect(anonymous.getToken()).resolves.toBeUndefined();
    await expect(expired.getToken()).resolves.toBeUndefined();
  });

  it('notifies subscribers when Keycloak ends the session', () => {
    const keycloak = fakeKeycloak() as ReturnType<typeof fakeKeycloak> & {
      onAuthLogout?: () => void;
    };
    const listener = vi.fn();
    const unsubscribe = authFor(keycloak).onSessionEnd(listener);

    keycloak.onAuthLogout?.();
    unsubscribe();
    keycloak.onAuthLogout?.();

    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('readReturnTo', () => {
  it.each(['//evil.example', '/\\evil.example', 'https://evil.example', '/callback'])(
    'ignores %s',
    (path) => {
      saveReturnTo(path);

      expect(readReturnTo()).toBe('/');
    },
  );
});
