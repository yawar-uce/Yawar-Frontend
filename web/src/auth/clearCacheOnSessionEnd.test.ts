import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import type { AuthClient } from './AuthClient';
import { clearCacheOnSessionEnd } from './clearCacheOnSessionEnd';

function setup() {
  let end = () => {};
  const unsubscribe = vi.fn();
  const inner: AuthClient = {
    init: vi.fn(async () => null),
    login: vi.fn(async () => {}),
    register: vi.fn(async () => {}),
    loginWithGoogle: vi.fn(async () => {}),
    logout: vi.fn(async () => {}),
    getToken: vi.fn(async () => 'jwt'),
    renewToken: vi.fn(),
    onSessionEnd: vi.fn((listener: () => void) => {
      end = listener;
      return unsubscribe;
    }),
  };
  const queryClient = new QueryClient();
  queryClient.setQueryData(['appointments', 'me'], { pages: [] });
  queryClient.setQueryData(['eligibility', 'next'], '2027-03-04');
  return { inner, queryClient, client: clearCacheOnSessionEnd(inner, queryClient), end: () => end() };
}

describe('clearCacheOnSessionEnd', () => {
  it('clears the whole query cache when the donor signs out, before the identity provider is called', async () => {
    const { inner, queryClient, client } = setup();
    vi.mocked(inner.logout).mockImplementation(async () => {
      expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    });

    await client.logout();

    expect(inner.logout).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(['appointments', 'me'])).toBeUndefined();
    expect(queryClient.getQueryData(['eligibility', 'next'])).toBeUndefined();
  });

  it('clears it when the session ends by itself, then tells the listener', () => {
    const { queryClient, client, end } = setup();
    const listener = vi.fn(() => expect(queryClient.getQueryCache().getAll()).toHaveLength(0));

    client.onSessionEnd(listener);
    end();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });

  it('gives back what the listener needs to stop listening', () => {
    const { inner, client } = setup();

    const stop = client.onSessionEnd(() => {});
    stop();

    expect(inner.onSessionEnd).toHaveBeenCalledTimes(1);
    expect(stop).toBeInstanceOf(Function);
  });

  it('leaves the cache alone for everything else and passes the other operations through', async () => {
    const { inner, queryClient, client } = setup();

    await client.login('/donor');
    await client.getToken();
    await client.init();

    expect(inner.login).toHaveBeenCalledWith('/donor');
    expect(queryClient.getQueryCache().getAll()).toHaveLength(2);
  });

  it('writes nothing to the browser storage', async () => {
    const { client } = setup();
    const setItem = vi.spyOn(Storage.prototype, 'setItem');

    await client.logout();

    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });
});
