import type { InventoryFailure } from '@yawar/shared/inventoryFailure';
import { useEffect, useState } from 'react';

/**
 * Seconds still to wait before repeating after a 429 (its Retry-After), counted down once a second; 0 when there is nothing to
 * wait for. It only moves a number on screen: it never calls the API.
 */
export function useRetryWait(failure: InventoryFailure | undefined): number {
  const seconds = failure?.kind === 'rate-limited' ? Math.max(0, Math.ceil(failure.retryAfterSeconds ?? 0)) : 0;
  const [wait, setWait] = useState<{ failure: InventoryFailure | undefined; left: number }>({ failure, left: seconds });
  if (wait.failure !== failure) setWait({ failure, left: seconds });
  const left = wait.failure === failure ? wait.left : seconds;

  useEffect(() => {
    if (left <= 0) return;
    const timer = setTimeout(() => setWait((current) => (current.failure === failure ? { failure, left: current.left - 1 } : current)), 1000);
    return () => clearTimeout(timer);
  }, [failure, left]);

  return left;
}
