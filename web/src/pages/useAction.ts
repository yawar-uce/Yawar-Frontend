import type { ApiClient } from '@yawar/shared';
import type { InventoryFailure } from '@yawar/shared/inventoryFailure';
import { useRef, useState } from 'react';
import { useApi } from '../api/context';

/**
 * One action of a person at a time: while it is out every other `run` is ignored, however many times a button is pressed. It keeps
 * the last result or the last failure; `run` resolves with the result, or undefined when it failed or was ignored.
 */
export function useAction<Result>(toFailure: (error: unknown) => InventoryFailure) {
  const api = useApi();
  const inFlight = useRef(false);
  const [state, setState] = useState<{ busy: boolean; result?: Result; failure?: InventoryFailure }>({ busy: false });
  const run = async (task: (api: ApiClient) => Promise<Result>): Promise<Result | undefined> => {
    if (inFlight.current) return undefined;
    inFlight.current = true;
    setState({ busy: true });
    try {
      const result = await task(api);
      setState({ busy: false, result });
      return result;
    } catch (error) {
      setState({ busy: false, failure: toFailure(error) });
      return undefined;
    } finally {
      inFlight.current = false;
    }
  };
  return { ...state, run, reset: () => setState({ busy: false }) };
}
