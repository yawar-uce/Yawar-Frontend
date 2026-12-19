import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthClient, Session } from './AuthClient';
import { AuthProvider } from './AuthProvider';
import { useAuth } from './context';
import {
  AUTH_INIT_TIMEOUT_MS,
  CALLBACK_INIT_TIMEOUT_MS,
  hasAuthResponse,
  initTimeoutFor,
  KEYCLOAK_MESSAGE_TIMEOUT_MS,
} from './initTimeout';

const SESSION: Session = { name: 'Ana Torres', roles: ['donor'] };

function Probe() {
  const { state } = useAuth();
  return (
    <>
      <p data-testid="state">{state.status === 'anonymous' && state.unavailable ? 'anonymous-unavailable' : state.status}</p>
      <p data-testid="reason">{state.status === 'anonymous' ? (state.unavailable ?? '') : ''}</p>
    </>
  );
}

/** An AuthClient whose init() the test settles by hand. */
function controllable() {
  let resolve: (session: Session | null) => void = () => {};
  let reject: (reason: Error) => void = () => {};
  let endSession = () => {};
  const init = vi.fn(() => new Promise<Session | null>((res, rej) => ((resolve = res), (reject = rej))));
  const client: AuthClient = {
    init,
    login: vi.fn(),
    register: vi.fn(),
    loginWithGoogle: vi.fn(),
    logout: vi.fn(),
    getToken: vi.fn(),
    renewToken: vi.fn(),
    onSessionEnd: (listener) => {
      endSession = listener;
      return () => {};
    },
  };
  return { client, init, resolve: (s: Session | null) => act(async () => resolve(s)), reject: (e: Error) => act(async () => reject(e)), endSession: () => act(() => endSession()) };
}

const shown = () => screen.getByTestId('state').textContent;
const reason = () => screen.getByTestId('reason').textContent;
const elapse = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function mount(client: AuthClient, timeoutMs?: number) {
  render(
    <AuthProvider client={client} timeoutMs={timeoutMs}>
      <Probe />
    </AuthProvider>,
  );
}

describe('AuthProvider bounded init', () => {
  it('keeps the bounds in order: the cookie check of keycloak-js gives up before the app does, and a return from sign-in gets longer', () => {
    expect(KEYCLOAK_MESSAGE_TIMEOUT_MS).toBeLessThan(AUTH_INIT_TIMEOUT_MS);
    expect(AUTH_INIT_TIMEOUT_MS).toBe(5000);
    expect(CALLBACK_INIT_TIMEOUT_MS).toBeGreaterThan(AUTH_INIT_TIMEOUT_MS);
  });

  it('stays loading until the timeout, then falls back to anonymous with a warning', async () => {
    const { client } = controllable();
    mount(client);

    await elapse(AUTH_INIT_TIMEOUT_MS - 1);
    expect(shown()).toBe('loading');

    await elapse(1);
    expect(shown()).toBe('anonymous-unavailable');
    expect(console.warn).toHaveBeenCalledTimes(1);
  });

  it('logs a short message with no personal data', async () => {
    const { client } = controllable();
    mount(client);

    await elapse(AUTH_INIT_TIMEOUT_MS);
    expect(reason()).toBe('timeout');

    expect(String(vi.mocked(console.warn).mock.calls[0][0])).toBe(
      'Auth: the identity service did not answer in time; continuing as anonymous.',
    );
  });

  it('falls back at once when init rejects, and clears the timer', async () => {
    const { client, reject } = controllable();
    mount(client);

    await reject(new Error('Failed to initialize Keycloak'));

    expect(shown()).toBe('anonymous-unavailable');
    expect(reason()).toBe('failed');
    await elapse(AUTH_INIT_TIMEOUT_MS * 2);
    expect(console.warn).toHaveBeenCalledTimes(1);
  });

  it('does not use the fallback when init answers in time', async () => {
    const { client, resolve } = controllable();
    mount(client);

    await resolve(SESSION);
    await elapse(AUTH_INIT_TIMEOUT_MS * 2);

    expect(shown()).toBe('authenticated');
    expect(console.warn).not.toHaveBeenCalled();
  });

  it('adopts a session that arrives after the timeout', async () => {
    const { client, resolve } = controllable();
    mount(client);
    await elapse(AUTH_INIT_TIMEOUT_MS);
    expect(shown()).toBe('anonymous-unavailable');

    await resolve(SESSION);

    expect(shown()).toBe('authenticated');
  });

  it('clears the warning when init later answers "no session"', async () => {
    const { client, resolve } = controllable();
    mount(client);
    await elapse(AUTH_INIT_TIMEOUT_MS);

    await resolve(null);

    expect(shown()).toBe('anonymous');
  });

  it('keeps the fallback and warns only once when init fails after the timeout', async () => {
    const { client, reject } = controllable();
    mount(client);
    await elapse(AUTH_INIT_TIMEOUT_MS);
    expect(console.warn).toHaveBeenCalledTimes(1);

    await reject(new Error('late failure'));

    expect(shown()).toBe('anonymous-unavailable');
    expect(console.warn).toHaveBeenCalledTimes(1);
  });

  it('ignores a late session once the session was ended on purpose', async () => {
    const { client, resolve, endSession } = controllable();
    mount(client);
    await elapse(AUTH_INIT_TIMEOUT_MS);

    await endSession();
    await resolve(SESSION);

    expect(shown()).toBe('anonymous');
  });

  it('stops its timer when it is unmounted', async () => {
    const { client, init } = controllable();
    const { unmount } = render(
      <AuthProvider client={client}>
        <Probe />
      </AuthProvider>,
    );
    unmount();

    expect(init).toHaveBeenCalledTimes(1);
    await elapse(AUTH_INIT_TIMEOUT_MS * 2);
    expect(console.warn).not.toHaveBeenCalled();
  });

  it('uses the given bound instead of the default one', async () => {
    const { client } = controllable();
    mount(client, CALLBACK_INIT_TIMEOUT_MS);

    await elapse(AUTH_INIT_TIMEOUT_MS * 2);
    expect(shown()).toBe('loading');

    await elapse(CALLBACK_INIT_TIMEOUT_MS - AUTH_INIT_TIMEOUT_MS * 2);
    expect(shown()).toBe('anonymous-unavailable');
  });
});

describe('the bound that fits the URL', () => {
  const callback = { pathname: '/callback', hash: '#state=abc&session_state=s&code=xyz' };

  it('is the long one for the return from the sign-in form, the normal one anywhere else', () => {
    expect(initTimeoutFor(callback)).toBe(CALLBACK_INIT_TIMEOUT_MS);
    expect(initTimeoutFor({ pathname: '/', hash: '' })).toBe(AUTH_INIT_TIMEOUT_MS);
    expect(initTimeoutFor({ pathname: '/callback', hash: '' })).toBe(AUTH_INIT_TIMEOUT_MS);
  });

  it('recognises an authorization response in the fragment only, on /callback only', () => {
    expect(hasAuthResponse(callback)).toBe(true);
    expect(hasAuthResponse({ pathname: '/callback', hash: '#error=access_denied&state=abc' })).toBe(true);
    expect(hasAuthResponse({ pathname: '/callback', hash: '#code=xyz' })).toBe(false);
    expect(hasAuthResponse({ pathname: '/callback', hash: '#state=abc' })).toBe(false);
    expect(hasAuthResponse({ pathname: '/donor', hash: callback.hash })).toBe(false);
  });
});
