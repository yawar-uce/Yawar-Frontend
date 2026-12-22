import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PendingStep } from './distribution';
import { SETTLE_MAX_MS, settleRequest } from './distributionSettle';

const answer = (pendingStep: PendingStep | null) => ({ data: { pendingStep } });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** Runs a settle to its end under the fake clock; `read` gets how many reads were made before it. */
async function run(read: (count: number) => Promise<{ data: { pendingStep?: PendingStep | null } }>, signal = new AbortController().signal) {
  const times: number[] = [];
  const start = Date.now();
  let ended = 0;
  const done = settleRequest(() => {
    times.push(Date.now() - start);
    return read(times.length - 1);
  }, signal).then((settled) => {
    ended = Date.now() - start;
    return settled;
  });
  await vi.advanceTimersByTimeAsync(60_000);
  return { settled: await done, times, ended };
}

describe('settleRequest', () => {
  it('reads again, waiting longer each time, until no step is pending', async () => {
    const { settled, times } = await run((count) => Promise.resolve(answer(count < 2 ? 'DISPATCH' : null)));

    expect(settled).toBe(true);
    expect(times).toHaveLength(3);
    expect(times[0]).toBeGreaterThan(0);
    expect(times[2] - times[1]).toBeGreaterThan(times[1] - times[0]);
  });

  it('gives up after about ten seconds and a handful of reads: it is not polling', async () => {
    const { settled, times, ended } = await run(() => Promise.resolve(answer('RESERVE')));

    expect(settled).toBe(false);
    expect(times.length).toBeLessThanOrEqual(6);
    expect(times.at(-1)).toBeLessThanOrEqual(SETTLE_MAX_MS);
    expect(ended).toBeLessThanOrEqual(SETTLE_MAX_MS);
    expect(SETTLE_MAX_MS).toBe(10_000);
  });

  it('keeps its bound when the clock of the device is set back meanwhile', async () => {
    const { settled, times } = await run((count) => {
      if (count === 0) vi.setSystemTime(Date.now() - 3_600_000);
      return Promise.resolve(answer('RESERVE'));
    });

    expect(settled).toBe(false);
    expect(times.length).toBeLessThanOrEqual(4);
  });

  it('counts the time of slow reads too', async () => {
    const { settled, times } = await run(() => new Promise((resolve) => setTimeout(() => resolve(answer('RESERVE')), 4000)));

    expect(settled).toBe(false);
    expect(times.length).toBeLessThanOrEqual(3);
  });

  it('stops at the first failed read: the screen keeps what it has and offers «Actualizar»', async () => {
    const { settled, times } = await run(() => Promise.reject(new Error('503')));

    expect(settled).toBe(false);
    expect(times).toHaveLength(1);
  });

  it('reads nothing more once the screen is gone', async () => {
    const leave = new AbortController();
    const { settled, times } = await run(() => {
      leave.abort();
      return Promise.resolve(answer('RESERVE'));
    }, leave.signal);

    expect(settled).toBe(false);
    expect(times).toHaveLength(1);
  });
});
