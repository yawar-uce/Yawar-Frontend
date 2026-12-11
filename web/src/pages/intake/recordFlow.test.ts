import { createApiClient, isIdempotencyKey } from '@yawar/shared';
import { IDEMPOTENCY_KEY, PROBLEM_APPOINTMENT_BUSY, PROBLEM_DONOR_NOT_READY } from '@yawar/shared/testing/booking';
import { INTAKE_BOOKED, INTAKE_DONATION, PROBLEM_DONATION_ALREADY_RECORDED, PROBLEM_DONATION_NOT_ELIGIBLE } from '@yawar/shared/testing/intake';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createRecordIntents,
  DEFAULT_RETRY_SECONDS,
  MAX_BUSY_RETRIES,
  MAX_NOT_READY_RETRIES,
  recordWithRetries,
  retryDelaySeconds,
  type RecordProgress,
} from './recordFlow';

const APPOINTMENT = INTAKE_BOOKED.appointmentId;
const OTHER = 'b2000000-0000-4000-8000-0000000000ff';

describe('createRecordIntents', () => {
  const counter = () => {
    let n = 0;
    return () => `key-number-${(n += 1)}`;
  };

  it('makes a key for the first confirmation and gives the same one to every retry of that appointment', () => {
    const intents = createRecordIntents(counter());

    expect(intents.keyFor(APPOINTMENT)).toBe('key-number-1');
    expect(intents.keyFor(APPOINTMENT)).toBe('key-number-1');
    expect(intents.keyFor(APPOINTMENT)).toBe('key-number-1');
  });

  it('makes a new key for another appointment, and does not go back to the old one', () => {
    const intents = createRecordIntents(counter());

    intents.keyFor(APPOINTMENT);

    expect(intents.keyFor(OTHER)).toBe('key-number-2');
    expect(intents.keyFor(APPOINTMENT)).toBe('key-number-3');
  });

  it('makes a new key after discard: the next confirmation is another intent', () => {
    const intents = createRecordIntents(counter());

    intents.keyFor(APPOINTMENT);
    intents.discard();

    expect(intents.keyFor(APPOINTMENT)).toBe('key-number-2');
  });

  it('forgets the intent of an appointment on request, and leaves the intent of another one alone', () => {
    const intents = createRecordIntents(counter());
    intents.keyFor(OTHER);

    intents.discard(APPOINTMENT);
    expect(intents.keyFor(OTHER)).toBe('key-number-1');

    intents.discard(OTHER);
    expect(intents.keyFor(OTHER)).toBe('key-number-2');
  });

  it('makes no key until somebody confirms, and makes keys the API accepts, different for every intent', () => {
    const generate = vi.fn(() => 'key-number-1');
    createRecordIntents(generate).discard();
    expect(generate).not.toHaveBeenCalled();

    const intents = createRecordIntents();
    const first = intents.keyFor(APPOINTMENT);
    intents.discard();
    const second = intents.keyFor(APPOINTMENT);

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
const created = () => Response.json(INTAKE_DONATION, { status: 201, headers: { ETag: '"1"' } });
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
  const progress: RecordProgress[] = [];
  const keysSent = () => fetchMock.mock.calls.map(([, init]) => new Headers(init?.headers).get('Idempotency-Key'));
  return { api, fetchMock, sleep, waits, progress, keysSent, onProgress: (entry: RecordProgress) => progress.push(entry) };
}

describe('recordWithRetries', () => {
  it('records in one request, to the donation of the appointment, with the key of the intent and no body', async () => {
    const { api, fetchMock, keysSent, onProgress, sleep, progress } = setup(created);

    const result = await recordWithRetries(api, APPOINTMENT, IDEMPOTENCY_KEY, { onProgress, sleep });

    expect(result).toEqual({ kind: 'recorded', donation: INTAKE_DONATION });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(`http://gateway/api/v1/appointments/${APPOINTMENT}/donation`);
    expect(fetchMock.mock.calls[0][1]?.method).toBe('POST');
    expect(fetchMock.mock.calls[0][1]?.body).toBeUndefined();
    expect(keysSent()).toEqual([IDEMPOTENCY_KEY]);
    expect(progress).toEqual([{ kind: 'sending' }]);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('waits the Retry-After of donor-not-ready and repeats the same request with the same key', async () => {
    const { api, keysSent, onProgress, sleep, waits, progress } = setup(notReady('5'), notReady('3'), created);

    const result = await recordWithRetries(api, APPOINTMENT, IDEMPOTENCY_KEY, { onProgress, sleep });

    expect(result.kind).toBe('recorded');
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

    await recordWithRetries(api, APPOINTMENT, IDEMPOTENCY_KEY, { onProgress, sleep });

    expect(waits).toEqual([5000]);
  });

  it('gives up on donor-not-ready after a small, bounded number of repeats and says why', async () => {
    const { api, fetchMock, onProgress, sleep, waits } = setup(...Array.from({ length: 10 }, () => () => notReady('1')));

    const result = await recordWithRetries(api, APPOINTMENT, IDEMPOTENCY_KEY, { onProgress, sleep });

    expect(result).toEqual({ kind: 'failed', failure: { kind: 'donor-not-ready', retryAfterSeconds: 1 } });
    expect(fetchMock).toHaveBeenCalledTimes(1 + MAX_NOT_READY_RETRIES);
    expect(waits).toHaveLength(MAX_NOT_READY_RETRIES);
  });

  it('repeats a 503 busy-try-again after its Retry-After, a bounded number of times, with the same key', async () => {
    const { api, fetchMock, keysSent, onProgress, sleep, waits } = setup(...Array.from({ length: 10 }, () => () => busy('2')));

    const result = await recordWithRetries(api, APPOINTMENT, IDEMPOTENCY_KEY, { onProgress, sleep });

    expect(result).toEqual({ kind: 'failed', failure: { kind: 'busy', retryAfterSeconds: 2 } });
    expect(fetchMock).toHaveBeenCalledTimes(1 + MAX_BUSY_RETRIES);
    expect(waits).toEqual([2000, 2000]);
    expect(new Set(keysSent())).toEqual(new Set([IDEMPOTENCY_KEY]));
  });

  it.each([
    ['503 busy-try-again', () => busy('30'), { kind: 'busy', retryAfterSeconds: 30 }],
    ['409 donor-not-ready', () => notReady('60'), { kind: 'donor-not-ready', retryAfterSeconds: 60 }],
  ])('does not repeat early on %s with a Retry-After above the 10 s cap: the staff member repeats by hand', async (_name, reply, failure) => {
    const { api, fetchMock, onProgress, sleep, progress } = setup(reply, created);

    const result = await recordWithRetries(api, APPOINTMENT, IDEMPOTENCY_KEY, { onProgress, sleep });

    expect(result).toEqual({ kind: 'failed', failure });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
    expect(progress).toEqual([{ kind: 'sending' }]);
  });

  it('still repeats by itself on a Retry-After of exactly the cap', async () => {
    const { api, onProgress, sleep, waits } = setup(busy('10'), created);

    const result = await recordWithRetries(api, APPOINTMENT, IDEMPOTENCY_KEY, { onProgress, sleep });

    expect(result.kind).toBe('recorded');
    expect(waits).toEqual([10_000]);
  });

  it('reads a refused key as a programming error, not as an answer that may have been lost', async () => {
    const { api, fetchMock, sleep } = setup(created);

    const result = await recordWithRetries(api, APPOINTMENT, 'short', { sleep });

    expect(result).toEqual({ kind: 'failed', failure: { kind: 'unknown', status: 0 } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('counts the two waits apart: busy after donor-not-ready still has its own repeats', async () => {
    const { api, fetchMock, onProgress, sleep } = setup(notReady('1'), busy('1'), created);

    const result = await recordWithRetries(api, APPOINTMENT, IDEMPOTENCY_KEY, { onProgress, sleep });

    expect(result.kind).toBe('recorded');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['donation-already-recorded', () => problem(409, PROBLEM_DONATION_ALREADY_RECORDED), { kind: 'donation-already-recorded' }],
    ['not-eligible', () => problem(422, PROBLEM_DONATION_NOT_ELIGIBLE), { kind: 'not-eligible', nextEligibleDate: '2027-03-04' }],
  ])('does not repeat on %s: the answer is final', async (_name, reply, failure) => {
    const { api, fetchMock, onProgress, sleep } = setup(reply);

    const result = await recordWithRetries(api, APPOINTMENT, IDEMPOTENCY_KEY, { onProgress, sleep });

    expect(result).toEqual({ kind: 'failed', failure });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('does not repeat by itself when nobody answers: the staff member decides, with the same key', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('offline'));
    const api = createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch: fetchMock });
    const sleep = vi.fn(async () => {});

    const result = await recordWithRetries(api, APPOINTMENT, IDEMPOTENCY_KEY, { sleep });

    expect(result).toEqual({ kind: 'failed', failure: { kind: 'unreachable' } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('stops when the dialog is closed while it waits, and sends nothing more', async () => {
    const controller = new AbortController();
    const { api, fetchMock, onProgress } = setup(notReady('5'), created);
    const sleep = vi.fn(async () => controller.abort());

    const result = await recordWithRetries(api, APPOINTMENT, IDEMPOTENCY_KEY, { onProgress, sleep, signal: controller.signal });

    expect(result).toEqual({ kind: 'aborted' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not even send when it was stopped before it started', async () => {
    const controller = new AbortController();
    controller.abort();
    const { api, fetchMock } = setup(created);

    const result = await recordWithRetries(api, APPOINTMENT, IDEMPOTENCY_KEY, { signal: controller.signal });

    expect(result).toEqual({ kind: 'aborted' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('recordWithRetries with the real clock', () => {
  afterEach(() => vi.useRealTimers());

  it('waits the seconds of Retry-After, no polling in between, and wakes at once when it is stopped', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const { api, fetchMock } = setup(notReady('4'), created);

    const pending = recordWithRetries(api, APPOINTMENT, IDEMPOTENCY_KEY, { signal: controller.signal });
    await vi.advanceTimersByTimeAsync(3999);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect((await pending).kind).toBe('recorded');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const second = setup(notReady('10'), created);
    const stopped = recordWithRetries(second.api, APPOINTMENT, IDEMPOTENCY_KEY, { signal: controller.signal });
    await vi.advanceTimersByTimeAsync(1000);
    controller.abort();
    expect(await stopped).toEqual({ kind: 'aborted' });
    expect(second.fetchMock).toHaveBeenCalledTimes(1);
  });
});
