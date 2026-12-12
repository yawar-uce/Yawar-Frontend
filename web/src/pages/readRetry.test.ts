import { ApiError } from '@yawar/shared';
import { describe, expect, it } from 'vitest';
import { MAX_RETRY_DELAY_SECONDS, READ_RETRY, RETRY_JITTER, retryDelayMs, shouldRetryRead } from './readRetry';

const none = () => 0;
const most = () => 1;

describe('shouldRetryRead', () => {
  it.each([0, 429, 500, 502, 503, 504])('repeats once a failure that may pass on its own (%i)', (status) => {
    expect(shouldRetryRead(0, new ApiError(status))).toBe(true);
    expect(shouldRetryRead(1, new ApiError(status))).toBe(false);
  });

  it('repeats a failure without an answer', () => {
    expect(shouldRetryRead(0, new TypeError('offline'))).toBe(true);
  });

  it.each([400, 401, 403, 404, 409, 410, 412, 422])('does not repeat an answer that will not change (%i)', (status) => {
    expect(shouldRetryRead(0, new ApiError(status))).toBe(false);
  });

  it('repeats when Retry-After fits in the cap', () => {
    expect(shouldRetryRead(0, new ApiError(503, undefined, 0))).toBe(true);
    expect(shouldRetryRead(0, new ApiError(429, undefined, MAX_RETRY_DELAY_SECONDS))).toBe(true);
  });

  it('does not repeat when the service asks to wait longer than the cap: it would only fail again', () => {
    expect(shouldRetryRead(0, new ApiError(429, undefined, 30))).toBe(false);
    expect(shouldRetryRead(0, new ApiError(503, undefined, MAX_RETRY_DELAY_SECONDS + 1))).toBe(false);
  });
});

describe('retryDelayMs', () => {
  it('waits what Retry-After says, never less', () => {
    expect(retryDelayMs(0, new ApiError(503, { type: 'https://yawar.ec/problems/busy-try-again' }, 3), none)).toBe(3000);
    expect(retryDelayMs(0, new ApiError(503, undefined, 3), most)).toBe(3600);
    expect(retryDelayMs(1, new ApiError(503, undefined, 0), most)).toBe(0);
  });

  it('doubles from one second when there is no Retry-After, up to the cap', () => {
    expect(MAX_RETRY_DELAY_SECONDS).toBe(10);
    expect(retryDelayMs(0, new ApiError(503), none)).toBe(1000);
    expect(retryDelayMs(1, new ApiError(0), none)).toBe(2000);
    expect(retryDelayMs(2, new TypeError('offline'), none)).toBe(4000);
    expect(retryDelayMs(9, new ApiError(503), none)).toBe(10_000);
  });

  it('adds a random share of the wait, up to the jitter', () => {
    expect(RETRY_JITTER).toBe(0.2);
    expect(retryDelayMs(0, new ApiError(503), () => 0.5)).toBe(1100);
    expect(retryDelayMs(0, new ApiError(503), most)).toBe(1200);
    for (let round = 0; round < 50; round += 1) {
      const wait = retryDelayMs(0, new ApiError(503, undefined, 5));
      expect(wait).toBeGreaterThanOrEqual(5000);
      expect(wait).toBeLessThanOrEqual(6000);
    }
  });
});

describe('READ_RETRY', () => {
  it('is the rule and the wait, ready for the options of a query', () => {
    expect(READ_RETRY.retry(0, new ApiError(503))).toBe(true);
    expect(READ_RETRY.retry(0, new ApiError(429, undefined, 30))).toBe(false);
    expect(READ_RETRY.retryDelay(0, new ApiError(503, undefined, 2))).toBeGreaterThanOrEqual(2000);
  });
});
