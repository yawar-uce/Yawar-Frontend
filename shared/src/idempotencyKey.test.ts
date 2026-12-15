import { afterEach, describe, expect, it, vi } from 'vitest';
import { idempotencyKey, IDEMPOTENCY_KEY_PATTERN, isIdempotencyKey } from './idempotencyKey';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

afterEach(() => vi.unstubAllGlobals());

describe('isIdempotencyKey', () => {
  it.each(['12345678', 'a'.repeat(64), '3f1b6a52-8c1e-4d6f-9a57-0b6f6c1d2e01', 'book:2026-12-14.slot_1'])('accepts %s', (key) => {
    expect(isIdempotencyKey(key)).toBe(true);
  });

  it.each(['', '1234567', 'a'.repeat(65), 'has space 123', 'accentó-12345', 'slash/12345678', 'plus+12345678'])('rejects %j', (key) => {
    expect(isIdempotencyKey(key)).toBe(false);
  });

  it('is the pattern of the snapshot of the contract', () => {
    expect(IDEMPOTENCY_KEY_PATTERN.source).toBe('^[A-Za-z0-9._:-]{8,64}$');
  });
});

describe('idempotencyKey', () => {
  it('is a UUID the API accepts', () => {
    const key = idempotencyKey();

    expect(key).toMatch(UUID_V4);
    expect(isIdempotencyKey(key)).toBe(true);
  });

  it('is a different key every time', () => {
    const keys = new Set(Array.from({ length: 200 }, () => idempotencyKey()));

    expect(keys.size).toBe(200);
  });

  it('uses crypto.randomUUID when it exists', () => {
    vi.stubGlobal('crypto', { randomUUID: () => '11111111-2222-4333-8444-555555555555' });

    expect(idempotencyKey()).toBe('11111111-2222-4333-8444-555555555555');
  });

  it('builds a UUID v4 from getRandomValues where randomUUID is missing (an insecure context)', () => {
    vi.stubGlobal('crypto', {
      getRandomValues: (bytes: Uint8Array) => {
        bytes.fill(0xff);
        return bytes;
      },
    });

    const key = idempotencyKey();

    expect(key).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
    expect(key).toMatch(UUID_V4);
  });

  it('throws a clear error with no Web Crypto at all', () => {
    vi.stubGlobal('crypto', undefined);

    expect(() => idempotencyKey()).toThrow('Web Crypto is not available');
  });

  it('throws when Web Crypto has neither randomUUID nor getRandomValues', () => {
    vi.stubGlobal('crypto', {});

    expect(() => idempotencyKey()).toThrow('Web Crypto is not available');
  });
});
