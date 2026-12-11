import { describe, expect, it } from 'vitest';
import { ABORTED, classifyFailure, isShellAddress, NO_NETWORK, offlineUrl, SERVICE, SHELL_PREFIX } from './offline.js';

describe('classifyFailure', () => {
  it.each([
    ['ERR_INTERNET_DISCONNECTED', -106],
    ['ERR_NETWORK_CHANGED', -21],
  ])('says no network for %s, even if the system still reports being online', (_name, code) => {
    expect(classifyFailure(code, true)).toBe(NO_NETWORK);
    expect(classifyFailure(code, false)).toBe(NO_NETWORK);
  });

  it.each([
    ['ERR_CONNECTION_REFUSED', -102],
    ['ERR_CONNECTION_TIMED_OUT', -118],
    ['ERR_CONNECTION_RESET', -101],
    ['ERR_CONNECTION_CLOSED', -100],
    ['ERR_CONNECTION_FAILED', -104],
    ['ERR_NAME_NOT_RESOLVED', -105],
    ['ERR_ADDRESS_UNREACHABLE', -109],
    ['ERR_TIMED_OUT', -7],
    ['ERR_EMPTY_RESPONSE', -324],
    ['ERR_NAME_RESOLUTION_FAILED', -137],
    ['ERR_PROXY_CONNECTION_FAILED', -130],
    ['ERR_SOCKET_NOT_CONNECTED', -15],
  ])('says the service does not answer for %s when the computer is online', (_name, code) => {
    expect(classifyFailure(code, true)).toBe(SERVICE);
  });

  it('says no network for those same failures when the computer is offline', () => {
    for (const code of [-102, -118, -105, -7, -137, -130, -15]) expect(classifyFailure(code, false)).toBe(NO_NETWORK);
  });

  it.each([
    ['a cancelled navigation', ABORTED],
    ['a certificate error', -202],
    ['a page blocked by the client', -20],
    ['an invalid address', -300],
    ['success', 0],
    ['anything else', -999],
  ])('is not a network failure for %s: the error box stays', (_name, code) => {
    expect(classifyFailure(code, true)).toBeNull();
    expect(classifyFailure(code, false)).toBeNull();
  });
});

describe('the shell address', () => {
  const origin = 'http://localhost:5180';

  it('builds the offline screen with the kind of failure and nothing else: the failed address never travels in the URL', () => {
    expect(offlineUrl(origin, NO_NETWORK)).toBe('http://localhost:5180/_shell/offline.html?kind=no-network');
    expect(offlineUrl(origin, SERVICE)).toBe('http://localhost:5180/_shell/offline.html?kind=service');
    expect(offlineUrl(origin, '<script>')).toBe('http://localhost:5180/_shell/offline.html?kind=service');
  });

  it('recognises its own pages, so the offline screen failing to load does not open itself again', () => {
    expect(SHELL_PREFIX).toBe('/_shell/');
    expect(isShellAddress(origin, offlineUrl(origin, SERVICE))).toBe(true);
    expect(isShellAddress(origin, `${origin}/_shell/shell.css`)).toBe(true);
    expect(isShellAddress(origin, `${origin}/donor`)).toBe(false);
    expect(isShellAddress(origin, 'http://localhost:8080/_shell/offline.html')).toBe(false);
    expect(isShellAddress(origin, undefined)).toBe(false);
  });
});
