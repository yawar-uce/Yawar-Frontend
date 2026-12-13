import { idempotencyKey, type ApiClient } from '@yawar/shared';
import { recordDonation, type DonationResponse } from '@yawar/shared/intake';
import { intakeFailure, type IntakeFailure } from '@yawar/shared/intakeFailure';

/**
 * One Idempotency-Key per recording intent. The key is made when the staff member CONFIRMS the donation of an appointment and is
 * reused by every retry of that confirmation, also after the dialog was closed and opened again for the same appointment (the
 * first answer may have been lost, and the same key makes the repeat return the stored donation instead of recording a second
 * one). It is discarded when the donation was recorded, when the API gave a final answer, or when another appointment is chosen:
 * another intent, another key. It lives in memory only; it is never written to the browser storage.
 */
export interface RecordIntents {
  /** The key of the intent of `appointmentId`: the one already made for it, or a new one (and the old intent is forgotten). */
  keyFor(appointmentId: string): string;
  /**
   * Forgets the current intent, so the next confirmation makes a new key. With `appointmentId` only an intent about that
   * appointment is forgotten: a late answer of a dialog that is gone must not drop the intent of another one.
   */
  discard(appointmentId?: string): void;
}

export function createRecordIntents(generate: () => string = idempotencyKey): RecordIntents {
  let current: { appointmentId: string; key: string } | null = null;
  return {
    keyFor(appointmentId) {
      if (current?.appointmentId !== appointmentId) current = { appointmentId, key: generate() };
      return current.key;
    },
    discard(appointmentId) {
      if (appointmentId === undefined || current?.appointmentId === appointmentId) current = null;
    },
  };
}

/** How many times the dialog repeats by itself while the donor profile reaches ms-appointments (409 donor-not-ready). */
export const MAX_NOT_READY_RETRIES = 3;
/** How many times it repeats by itself after 503 busy-try-again: nothing changed, so the repeat is safe. */
export const MAX_BUSY_RETRIES = 2;
/**
 * The wait when the answer has no Retry-After, and the bounds of the one it has (seconds). A Retry-After above the maximum is
 * never shortened to it: the flow stops repeating by itself (see recordWithRetries).
 */
export const DEFAULT_RETRY_SECONDS = 5;
export const MIN_RETRY_SECONDS = 1;
export const MAX_RETRY_SECONDS = 10;

/** Seconds to wait before repeating: the Retry-After of the answer, kept between 1 and 10, or 5 when there is none (or it is unusable). */
export function retryDelaySeconds(retryAfterSeconds: number | undefined): number {
  if (retryAfterSeconds === undefined || !Number.isFinite(retryAfterSeconds)) return DEFAULT_RETRY_SECONDS;
  return Math.min(Math.max(retryAfterSeconds, MIN_RETRY_SECONDS), MAX_RETRY_SECONDS);
}

export type RecordProgress =
  /** A request is out. */
  | { kind: 'sending' }
  /** The answer asked to wait; the same request goes out again after `seconds`. */
  | { kind: 'waiting'; reason: 'donor-not-ready' | 'busy'; seconds: number };

export type RecordResult =
  | { kind: 'recorded'; donation: DonationResponse }
  | { kind: 'failed'; failure: IntakeFailure }
  /** The dialog was closed while it waited to repeat. Nothing is out. */
  | { kind: 'aborted' };

export interface RecordOptions {
  /** Called as the flow moves between sending and waiting. */
  onProgress?: (progress: RecordProgress) => void;
  /** Stops the waits between attempts. A request that is out is never aborted: its answer decides the result. */
  signal?: AbortSignal;
  /** Replaceable in tests. */
  sleep?: (milliseconds: number, signal?: AbortSignal) => Promise<void>;
}

function sleepFor(milliseconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, milliseconds);
    signal?.addEventListener('abort', done, { once: true });
  });
}

/**
 * Records the donation of `appointmentId` with `key`. A 409 donor-not-ready (the profile has not reached ms-appointments) and a
 * 503 busy-try-again are repeated by themselves, with the SAME key, after the Retry-After of the answer, a few times only; every
 * other answer ends the flow, including the failures whose result is unknown (no answer, 502, 504): those the staff member
 * repeats by hand, with the same key, once told that the donation may or may not exist.
 */
export async function recordWithRetries(api: ApiClient, appointmentId: string, key: string, options: RecordOptions = {}): Promise<RecordResult> {
  const { onProgress, signal, sleep = sleepFor } = options;
  let notReady = 0;
  let busy = 0;

  for (;;) {
    if (signal?.aborted) return { kind: 'aborted' };
    onProgress?.({ kind: 'sending' });
    try {
      const { data } = await recordDonation(api, appointmentId, key);
      return { kind: 'recorded', donation: data };
    } catch (error) {
      const failure = intakeFailure(error);
      // A service that asks for more than the cap is not coming back soon: repeating before it asked would only add load, so the
      // automatic repeats stop and the staff member repeats by hand (same key) when they want.
      if ((failure.kind === 'donor-not-ready' || failure.kind === 'busy') && (failure.retryAfterSeconds ?? 0) > MAX_RETRY_SECONDS) {
        return { kind: 'failed', failure };
      }
      if (failure.kind === 'donor-not-ready' && notReady < MAX_NOT_READY_RETRIES) notReady += 1;
      else if (failure.kind === 'busy' && busy < MAX_BUSY_RETRIES) busy += 1;
      else return { kind: 'failed', failure };

      const seconds = retryDelaySeconds(failure.retryAfterSeconds);
      onProgress?.({ kind: 'waiting', reason: failure.kind, seconds });
      await sleep(seconds * 1000, signal);
    }
  }
}
