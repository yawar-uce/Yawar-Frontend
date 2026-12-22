import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ApiResponse } from '@yawar/shared';
import { getRequest, listRequests, type BloodRequest, type RequestStatus } from '@yawar/shared/distribution';
import { distributionFailure, type DistributionFailure } from '@yawar/shared/distributionFailure';
import { settleRequest } from '@yawar/shared/distributionSettle';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useApi } from '../../api/context';
import { INVENTORY_STALE_TIME_MS } from '../inventory/inventoryText';
import { READ_RETRY } from '../readRetry';
import { requestPath, REQUESTS_QUERY_KEY, requestQueryKey } from './requestsText';

/**
 * The reads of ms-distribution. Nothing polls: a screen reads when it opens, when the window comes back to the foreground and on
 * «Actualizar». The one exception is useSettle, below.
 */
const READ = { staleTime: INVENTORY_STALE_TIME_MS, ...READ_RETRY } as const;

/** GET /requests: one page of 20, in the order of the server. */
export function useRequests(status: RequestStatus | undefined, page: number) {
  const api = useApi();
  return useQuery({
    queryKey: [...REQUESTS_QUERY_KEY, 'list', status ?? '', page],
    queryFn: ({ signal }) => listRequests(api, { statuses: status && [status], page, signal }),
    placeholderData: keepPreviousData,
    ...READ,
  });
}

/** GET /requests/{id}: the request and the ETag every write of it must send back. */
export function useRequest(id: string) {
  const api = useApi();
  return useQuery({ queryKey: requestQueryKey(id), queryFn: ({ signal }) => getRequest(api, id, signal), ...READ });
}

/** The failure of a read, or undefined while there is none. */
export function useRequestFailure(error: Error | null): DistributionFailure | undefined {
  return useMemo(() => (error ? distributionFailure(error) : undefined), [error]);
}

/** The cache of the reads of ms-distribution: «Actualizar» reads again everything that is on screen. */
export function useRequestCache() {
  const client = useQueryClient();
  const refresh = useCallback(() => client.invalidateQueries({ queryKey: REQUESTS_QUERY_KEY }), [client]);
  /** The answer of a write or of a re-read (the request and its NEW ETag) replaces the cached one; the rest is stale. */
  const store = useCallback(
    (response: ApiResponse<BloodRequest>) => {
      client.setQueryData(requestQueryKey(response.data.id), response);
      void client.invalidateQueries({ queryKey: REQUESTS_QUERY_KEY, predicate: (query) => query.queryKey[1] !== 'one' });
    },
    [client],
  );
  return { refresh, store };
}

/**
 * The bounded re-read after a 202 (settleRequest: about ten seconds at most, the only exception to "no polling"). `start` runs
 * it when the screen opens, for a request that was just created; `settle` runs it after a write of the screen.
 */
export function useSettle(id: string, start: boolean) {
  const api = useApi();
  const navigate = useNavigate();
  const { store } = useRequestCache();
  const [settling, setSettling] = useState(start);

  useEffect(() => {
    if (!settling) return;
    const leave = new AbortController();
    void settleRequest(async () => {
      const response = await getRequest(api, id, leave.signal);
      store(response);
      return response;
    }, leave.signal).then(() => {
      if (leave.signal.aborted) return;
      setSettling(false);
      // The state of the navigation outlives a reload of the page: without it the request would settle again.
      if (start) void navigate(requestPath(id), { replace: true });
    });
    return () => leave.abort();
  }, [api, id, navigate, settling, start, store]);

  return { settling, settle: () => setSettling(true) };
}
