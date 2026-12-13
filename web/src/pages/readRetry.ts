import { parseProblem } from '@yawar/shared';
import { isTransient, statusOf } from './donorMessages';

/** The longest a failed read waits before its repeat. A service that asks for more is not repeated automatically. */
export const MAX_RETRY_DELAY_SECONDS = 10;

/** Up to this share of the wait is added at random, so screens that failed together do not come back together. */
export const RETRY_JITTER = 0.2;

/**
 * Whether a failed read is repeated by itself: once, only for a failure that may pass on its own (no answer, 429, 5xx), and
 * never when the answer asks to wait longer than MAX_RETRY_DELAY_SECONDS. Repeating sooner than asked would fail again and
 * only add load: the screen shows the error and the person repeats when they want.
 */
export function shouldRetryRead(failureCount: number, error: unknown): boolean {
  if (failureCount >= 1) return false;
  if (!isTransient(error instanceof Error ? statusOf(error) : 0)) return false;
  const seconds = parseProblem(error).retryAfterSeconds;
  return seconds === undefined || seconds <= MAX_RETRY_DELAY_SECONDS;
}

/**
 * How long to wait before the repeat: the Retry-After of the answer, otherwise the usual doubling from one second (at most
 * MAX_RETRY_DELAY_SECONDS either way), plus a random share of up to RETRY_JITTER. The wait is never shorter than asked.
 */
export function retryDelayMs(failureCount: number, error: unknown, random: () => number = Math.random): number {
  const seconds = parseProblem(error).retryAfterSeconds;
  const base = Math.min(seconds !== undefined ? seconds * 1000 : 1000 * 2 ** failureCount, MAX_RETRY_DELAY_SECONDS * 1000);
  return Math.round(base * (1 + RETRY_JITTER * random()));
}

/** The one retry rule of every read of the app; spread it into the options of a query. */
export const READ_RETRY = {
  retry: (failureCount: number, error: Error) => shouldRetryRead(failureCount, error),
  retryDelay: (failureCount: number, error: Error) => retryDelayMs(failureCount, error),
} as const;
