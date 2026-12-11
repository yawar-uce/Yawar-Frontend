import {
  appointmentFailure,
  bookAppointment,
  idempotencyKey,
  type ApiClient,
  type AppointmentFailure,
  type AppointmentResponse,
} from '@yawar/shared';

/** The key of the donation points in the query cache: a booking changes their free places, so it invalidates it. */
export const DONATION_POINTS_QUERY_KEY = ['donation-points'] as const;

/**
 * One Idempotency-Key per user intent. The key is made when the donor CONFIRMS a slot and is reused by every retry of that
 * confirmation, also after the dialog was closed and opened again for the same slot (the first answer may have been lost, and
 * the same key makes the repeat return the stored appointment instead of taking a second place). It is discarded when the
 * booking succeeded, when the API gave a final answer, or when the donor picks another slot: another intent, another key.
 * It lives in memory only; it is never written to the browser storage.
 */
export interface BookingIntents {
  /** The key of the intent of `slotId`: the one already made for it, or a new one (and the old intent is forgotten). */
  keyFor(slotId: string): string;
  /**
   * Forgets the current intent, so the next confirmation makes a new key. With `slotId` only an intent about that slot is
   * forgotten: a late answer of a dialog that is gone must not drop the intent of the slot the donor picked since.
   */
  discard(slotId?: string): void;
  /** Forgets the intent when it is not about `slotId` (the donor picked another slot). */
  switchTo(slotId: string): void;
}

export function createBookingIntents(generate: () => string = idempotencyKey): BookingIntents {
  let current: { slotId: string; key: string } | null = null;
  return {
    keyFor(slotId) {
      if (current?.slotId !== slotId) current = { slotId, key: generate() };
      return current.key;
    },
    discard(slotId) {
      if (slotId === undefined || current?.slotId === slotId) current = null;
    },
    switchTo(slotId) {
      if (current !== null && current.slotId !== slotId) current = null;
    },
  };
}

/** How many times the dialog repeats by itself while the donor profile reaches ms-appointments (409 donor-not-ready). */
export const MAX_NOT_READY_RETRIES = 3;
/** How many times it repeats by itself after 503 busy-try-again: nothing changed, so the repeat is safe. */
export const MAX_BUSY_RETRIES = 2;
/**
 * The wait when the answer has no Retry-After, and the bounds of the one it has (seconds). A Retry-After above the maximum is
 * never shortened to it: the flow stops repeating by itself (see bookWithRetries).
 */
export const DEFAULT_RETRY_SECONDS = 5;
export const MIN_RETRY_SECONDS = 1;
export const MAX_RETRY_SECONDS = 10;

/** Seconds to wait before repeating: the Retry-After of the answer, kept between 1 and 10, or 5 when there is none (or it is unusable). */
export function retryDelaySeconds(retryAfterSeconds: number | undefined): number {
  if (retryAfterSeconds === undefined || !Number.isFinite(retryAfterSeconds)) return DEFAULT_RETRY_SECONDS;
  return Math.min(Math.max(retryAfterSeconds, MIN_RETRY_SECONDS), MAX_RETRY_SECONDS);
}

export type BookingProgress =
  /** A request is out. */
  | { kind: 'sending' }
  /** The answer asked to wait; the same request goes out again after `seconds`. */
  | { kind: 'waiting'; reason: 'donor-not-ready' | 'busy'; seconds: number };

export type BookingResult =
  | { kind: 'booked'; appointment: AppointmentResponse }
  | { kind: 'failed'; failure: AppointmentFailure }
  /** The donor closed the dialog while it waited to repeat. Nothing is out. */
  | { kind: 'aborted' };

export interface BookingOptions {
  /** Called as the flow moves between sending and waiting. */
  onProgress?: (progress: BookingProgress) => void;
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
 * Books `slotId` with `key`. A 409 donor-not-ready (the profile has not reached ms-appointments) and a 503 busy-try-again
 * are repeated by themselves, with the SAME key, after the Retry-After of the answer, a few times only; every other answer
 * ends the flow, including the failures whose result is unknown (no answer, 502, 504): those the donor repeats by hand, with
 * the same key, once she has been told that the reservation may or may not exist.
 */
export async function bookWithRetries(api: ApiClient, slotId: string, key: string, options: BookingOptions = {}): Promise<BookingResult> {
  const { onProgress, signal, sleep = sleepFor } = options;
  let notReady = 0;
  let busy = 0;

  for (;;) {
    if (signal?.aborted) return { kind: 'aborted' };
    onProgress?.({ kind: 'sending' });
    try {
      const { data } = await bookAppointment(api, slotId, key);
      return { kind: 'booked', appointment: data };
    } catch (error) {
      const failure = appointmentFailure(error);
      // A service that asks for more than the cap is not coming back soon: repeating before it asked would only add load, so
      // the automatic repeats stop and the donor repeats by hand (same key) when she wants.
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
