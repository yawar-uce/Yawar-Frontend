/** What the API accepts as an Idempotency-Key: 8 to 64 characters of letters, digits and `. _ : -`. */
export const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]{8,64}$/;

/** True when the API would accept `key` as an Idempotency-Key. */
export function isIdempotencyKey(key: string): boolean {
  return IDEMPOTENCY_KEY_PATTERN.test(key);
}

const hex = (byte: number) => byte.toString(16).padStart(2, '0');

/**
 * A new Idempotency-Key, one per user intent: it is made when the user confirms something and reused by every retry of that
 * same confirmation, never by another one. A UUID v4: `crypto.randomUUID()` where it exists (it needs a secure context, and
 * `localhost` is one), otherwise the same layout from `crypto.getRandomValues`. Every supported client (browsers,
 * Electron, the Android WebView) has Web Crypto; without it this throws instead of falling back to a weak generator.
 */
export function idempotencyKey(): string {
  const webCrypto = globalThis.crypto as Crypto | undefined;
  if (typeof webCrypto?.randomUUID === 'function') return webCrypto.randomUUID();

  if (typeof webCrypto?.getRandomValues !== 'function') {
    throw new Error('Web Crypto is not available: cannot create an Idempotency-Key');
  }
  const bytes = new Uint8Array(16);
  webCrypto.getRandomValues(bytes);
  // Version 4, variant 10.
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const text = Array.from(bytes, hex).join('');
  return `${text.slice(0, 8)}-${text.slice(8, 12)}-${text.slice(12, 16)}-${text.slice(16, 20)}-${text.slice(20)}`;
}
