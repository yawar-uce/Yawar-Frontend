import type { BloodRequest } from './distribution';

/** The longest a settle goes on waiting before its last read. */
export const SETTLE_MAX_MS = 10_000;
const FIRST_WAIT_MS = 500;

/**
 * The ONLY exception to "no polling" (docs/design-system.md): after the 202 of a create, a dispatch or a delivery the request is
 * read again, waiting 0.5, 1, 2, 4 s…, until no step is pending. No read starts after SETTLE_MAX_MS, it runs once per action of a
 * person, and it stops at the first failed read or when the screen goes away. It exists because no service serves the WebSocket
 * channel yet; when one does, the event replaces this.
 *
 * Resolves true when nothing is pending any more (a PENDING request without a step waits its turn), false when it gave up.
 */
export async function settleRequest(read: () => Promise<{ data: Pick<BloodRequest, 'pendingStep'> }>, signal: AbortSignal): Promise<boolean> {
  // A monotonic clock: a device whose time is corrected meanwhile must not read for longer.
  const end = performance.now() + SETTLE_MAX_MS;
  for (let wait = FIRST_WAIT_MS; performance.now() + wait <= end; wait *= 2) {
    await new Promise((resolve) => setTimeout(resolve, wait));
    if (signal.aborted) return false;
    try {
      if (!(await read()).data.pendingStep) return true;
    } catch {
      return false;
    }
  }
  return false;
}
