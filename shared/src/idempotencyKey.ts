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
 * `localhost` is one), otherwise the same layout from `crypto.getRandomValues`. The last resort, a browser with no Web
 * Crypto at all, mixes the clock and `Math.random`: a key is not a secret, it only has to differ from the keys of the
 * other intents of the same donor.
 */
export function idempotencyKey(): string {
  const webCrypto = globalThis.crypto as Crypto | undefined;
  if (typeof webCrypto?.randomUUID === 'function') return webCrypto.randomUUID();

  const bytes = new Uint8Array(16);
  if (typeof webCrypto?.getRandomValues === 'function') {
    webCrypto.getRandomValues(bytes);
  } else {
    let seed = Date.now();
    for (let index = 0; index < bytes.length; index += 1) {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      bytes[index] = Math.floor(Math.random() * 256) ^ (seed & 0xff);
    }
  }
  // Version 4, variant 10.
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const text = Array.from(bytes, hex).join('');
  return `${text.slice(0, 8)}-${text.slice(8, 12)}-${text.slice(12, 16)}-${text.slice(16, 20)}-${text.slice(20)}`;
}
