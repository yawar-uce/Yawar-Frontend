import { createApiClient, isIdempotencyKey } from '@yawar/shared';
import {
  APPOINTMENT_BOOKED,
  IDEMPOTENCY_KEY,
  PROBLEM_ALREADY_BOOKED,
  PROBLEM_APPOINTMENT_BUSY,
  PROBLEM_DONOR_NOT_READY,
  PROBLEM_SLOT_FULL,
} from '@yawar/shared/testing/booking';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bookWithRetries,
  createBookingIntents,
  DEFAULT_RETRY_SECONDS,
  MAX_BUSY_RETRIES,
  MAX_NOT_READY_RETRIES,
  retryDelaySeconds,
  type BookingProgress,
} from './bookingFlow';

const SLOT = 'a1000000-0000-4000-8000-000000000001';
const OTHER = 'a1000000-0000-4000-8000-000000000002';

describe('createBookingIntents', () => {
  const counter = () => {
    let n = 0;
    return () => `key-number-${(n += 1)}`;
  };

  it('makes a key for the first confirmation and gives the same one to every retry of that slot', () => {
    const intents = createBookingIntents(counter());

    expect(intents.keyFor(SLOT)).toBe('key-number-1');
    expect(intents.keyFor(SLOT)).toBe('key-number-1');
    expect(intents.keyFor(SLOT)).toBe('key-number-1');
  });

  it('makes a new key for another slot, and does not go back to the old one', () => {
    const intents = createBookingIntents(counter());

    intents.keyFor(SLOT);

    expect(intents.keyFor(OTHER)).toBe('key-number-2');
    expect(intents.keyFor(SLOT)).toBe('key-number-3');
  });

  it('makes a new key after discard: the next confirmation is another intent', () => {
    const intents = createBookingIntents(counter());

    intents.keyFor(SLOT);
    intents.discard();

    expect(intents.keyFor(SLOT)).toBe('key-number-2');
  });

  it('forgets the intent of a slot on request, and leaves the intent of another slot alone', () => {
    const intents = createBookingIntents(counter());
    intents.keyFor(OTHER);

    intents.discard(SLOT);
    expect(intents.keyFor(OTHER)).toBe('key-number-1');

    intents.discard(OTHER);
    expect(intents.keyFor(OTHER)).toBe('key-number-2');
  });

  it('keeps the intent when the donor picks the same slot again, and forgets it when she picks another', () => {
    const intents = createBookingIntents(counter());
    intents.keyFor(SLOT);

    intents.switchTo(SLOT);
    expect(intents.keyFor(SLOT)).toBe('key-number-1');

    intents.switchTo(OTHER);
    expect(intents.keyFor(SLOT)).toBe('key-number-2');
  });

  it('makes no key until somebody confirms', () => {
    const generate = vi.fn(() => 'key-number-1');
    const intents = createBookingIntents(generate);

    intents.switchTo(SLOT);
    intents.discard();

    expect(generate).not.toHaveBeenCalled();
  });

  it('makes keys the API accepts, different for every intent, with no generator given', () => {
    const intents = createBookingIntents();
    const first = intents.keyFor(SLOT);
    intents.discard();
    const second = intents.keyFor(SLOT);

    expect(isIdempotencyKey(first)).toBe(true);
    expect(second).not.toBe(first);
  });
});

describe('retryDelaySeconds', () => {
  it.each([
    [undefined, DEFAULT_RETRY_SECONDS],
    [Number.NaN, DEFAULT_RETRY_SECONDS],
    [5, 5],
    [2, 2],
    [0, 1],
    [-3, 1],
    [30, 10],
    [Number.POSITIVE_INFINITY, DEFAULT_RETRY_SECONDS],
  ])('waits %s s as %s s', (given, expected) => {
    expect(retryDelaySeconds(given)).toBe(expected);
  });
});

type Reply = () => Response;
const problem = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/problem+json', ...headers } });
const created = () => Response.json(APPOINTMENT_BOOKED, { status: 201, headers: { ETag: '"0"' } });
const notReady = (retryAfter = '5') => problem(409, PROBLEM_DONOR_NOT_READY, { 'Retry-After': retryAfter });
const busy = (retryAfter = '2') => problem(503, PROBLEM_APPOINTMENT_BUSY, { 'Retry-After': retryAfter });

/** A client over a fake gateway that answers in order; the sleep of the flow is recorded, not waited. */
function setup(...replies: Array<Reply | Response>) {
  const queue = [...replies];
  const fetchMock = vi.fn<typeof fetch>(async () => {
    const next = queue.shift() ?? created();
    return typeof next === 'function' ? next() : next;
  });
  const api = createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch: fetchMock });
  const waits: number[] = [];
  const sleep = vi.fn(async (milliseconds: number) => {
    waits.push(milliseconds);
  });
  const progress: BookingProgress[] = [];
  const keysSent = () => fetchMock.mock.calls.map(([, init]) => new Headers(init?.headers).get('Idempotency-Key'));
  return { api, fetchMock, sleep, waits, progress, keysSent, onProgress: (entry: BookingProgress) => progress.push(entry) };
}

describe('bookWithRetries', () => {
  it('books in one request with the key of the intent', async () => {
    const { api, fetchMock, keysSent, onProgress, sleep, progress } = setup(created);

    const result = await bookWithRetries(api, SLOT, IDEMPOTENCY_KEY, { onProgress, sleep });

    expect(result).toEqual({ kind: 'booked', appointment: APPOINTMENT_BOOKED });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(keysSent()).toEqual([IDEMPOTENCY_KEY]);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ slotId: SLOT });
    expect(progress).toEqual([{ kind: 'sending' }]);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('waits the Retry-After of donor-not-ready and repeats the same request with the same key', async () => {
    const { api, keysSent, onProgress, sleep, waits, progress } = setup(notReady('5'), notReady('3'), created);

    const result = await bookWithRetries(api, SLOT, IDEMPOTENCY_KEY, { onProgress, sleep });

    expect(result.kind).toBe('booked');
    expect(waits).toEqual([5000, 3000]);
    expect(keysSent()).toEqual([IDEMPOTENCY_KEY, IDEMPOTENCY_KEY, IDEMPOTENCY_KEY]);
    expect(progress).toEqual([
      { kind: 'sending' },
      { kind: 'waiting', reason: 'donor-not-ready', seconds: 5 },
      { kind: 'sending' },
      { kind: 'waiting', reason: 'donor-not-ready', seconds: 3 },
      { kind: 'sending' },
    ]);
  });

  it('waits 5 s when donor-not-ready has no usable Retry-After', async () => {
    const { api, onProgress, sleep, waits } = setup(problem(409, PROBLEM_DONOR_NOT_READY), created);

    await bookWithRetries(api, SLOT, IDEMPOTENCY_KEY, { onProgress, sleep });

    expect(waits).toEqual([5000]);
  });

  it('gives up on donor-not-ready after a small, bounded number of repeats and says why', async () => {
    const { api, fetchMock, onProgress, sleep, waits } = setup(...Array.from({ length: 10 }, () => () => notReady('1')));

    const result = await bookWithRetries(api, SLOT, IDEMPOTENCY_KEY, { onProgress, sleep });

    expect(result).toEqual({ kind: 'failed', failure: { kind: 'donor-not-ready', retryAfterSeconds: 1 } });
    expect(fetchMock).toHaveBeenCalledTimes(1 + MAX_NOT_READY_RETRIES);
    expect(waits).toHaveLength(MAX_NOT_READY_RETRIES);
  });

  it('repeats a 503 busy-try-again after its Retry-After, a bounded number of times, with the same key', async () => {
    const { api, fetchMock, keysSent, onProgress, sleep, waits } = setup(...Array.from({ length: 10 }, () => () => busy('2')));

    const result = await bookWithRetries(api, SLOT, IDEMPOTENCY_KEY, { onProgress, sleep });

    expect(result).toEqual({ kind: 'failed', failure: { kind: 'busy', retryAfterSeconds: 2 } });
    expect(fetchMock).toHaveBeenCalledTimes(1 + MAX_BUSY_RETRIES);
    expect(waits).toEqual([2000, 2000]);
    expect(new Set(keysSent())).toEqual(new Set([IDEMPOTENCY_KEY]));
  });

  it.each([
    ['503 busy-try-again', () => busy('30'), { kind: 'busy', retryAfterSeconds: 30 }],
    ['409 donor-not-ready', () => notReady('60'), { kind: 'donor-not-ready', retryAfterSeconds: 60 }],
  ])('does not repeat early on %s with a Retry-After above the 10 s cap: the donor repeats by hand', async (_name, reply, failure) => {
    const { api, fetchMock, onProgress, sleep, progress } = setup(reply, created);

    const result = await bookWithRetries(api, SLOT, IDEMPOTENCY_KEY, { onProgress, sleep });

    expect(result).toEqual({ kind: 'failed', failure });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
    expect(progress).toEqual([{ kind: 'sending' }]);
  });

  it('still repeats by itself on a Retry-After of exactly the cap', async () => {
    const { api, onProgress, sleep, waits } = setup(busy('10'), created);

    const result = await bookWithRetries(api, SLOT, IDEMPOTENCY_KEY, { onProgress, sleep });

    expect(result.kind).toBe('booked');
    expect(waits).toEqual([10_000]);
  });

  it('reads a refused key as a programming error, not as an answer that may have been lost', async () => {
    const { api, fetchMock, sleep } = setup(created);

    const result = await bookWithRetries(api, SLOT, 'short', { sleep });

    expect(result).toEqual({ kind: 'failed', failure: { kind: 'unknown', status: 0 } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('counts the two waits apart: busy after donor-not-ready still has its own repeats', async () => {
    const { api, fetchMock, onProgress, sleep } = setup(notReady('1'), busy('1'), created);

    const result = await bookWithRetries(api, SLOT, IDEMPOTENCY_KEY, { onProgress, sleep });

    expect(result.kind).toBe('booked');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['slot-full', () => problem(409, PROBLEM_SLOT_FULL, { 'Retry-After': '5' }), { kind: 'slot-full' }],
    ['already-booked', () => problem(409, PROBLEM_ALREADY_BOOKED), { kind: 'already-booked' }],
  ])('does not repeat on %s: the answer is final', async (_name, reply, failure) => {
    const { api, fetchMock, onProgress, sleep } = setup(reply);

    const result = await bookWithRetries(api, SLOT, IDEMPOTENCY_KEY, { onProgress, sleep });

    expect(result).toEqual({ kind: 'failed', failure });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('does not repeat by itself when nobody answers: the donor decides, with the same key', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('offline'));
    const api = createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch: fetchMock });
    const sleep = vi.fn(async () => {});

    const result = await bookWithRetries(api, SLOT, IDEMPOTENCY_KEY, { sleep });

    expect(result).toEqual({ kind: 'failed', failure: { kind: 'unreachable' } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('stops when the donor closes the dialog while it waits, and sends nothing more', async () => {
    const controller = new AbortController();
    const { api, fetchMock, onProgress } = setup(notReady('5'), created);
    const sleep = vi.fn(async () => controller.abort());

    const result = await bookWithRetries(api, SLOT, IDEMPOTENCY_KEY, { onProgress, sleep, signal: controller.signal });

    expect(result).toEqual({ kind: 'aborted' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not even send when it was stopped before it started', async () => {
    const controller = new AbortController();
    controller.abort();
    const { api, fetchMock } = setup(created);

    const result = await bookWithRetries(api, SLOT, IDEMPOTENCY_KEY, { signal: controller.signal });

    expect(result).toEqual({ kind: 'aborted' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('bookWithRetries with the real clock', () => {
  afterEach(() => vi.useRealTimers());

  it('waits the seconds of Retry-After, no polling in between, and wakes at once when it is stopped', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const { api, fetchMock } = setup(notReady('4'), created);

    const pending = bookWithRetries(api, SLOT, IDEMPOTENCY_KEY, { signal: controller.signal });
    await vi.advanceTimersByTimeAsync(3999);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect((await pending).kind).toBe('booked');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const second = setup(notReady('10'), created);
    const stopped = bookWithRetries(second.api, SLOT, IDEMPOTENCY_KEY, { signal: controller.signal });
    await vi.advanceTimersByTimeAsync(1000);
    controller.abort();
    expect(await stopped).toEqual({ kind: 'aborted' });
    expect(second.fetchMock).toHaveBeenCalledTimes(1);
  });
});
