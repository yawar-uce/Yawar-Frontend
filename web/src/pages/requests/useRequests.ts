import { useQueryClient } from '@tanstack/react-query';
import type { ApiResponse } from '@yawar/shared';
import type { BloodRequest } from '@yawar/shared/distribution';
import { useCallback } from 'react';
import { REQUESTS_QUERY_KEY, requestQueryKey } from './requestsText';

/** The cache of the reads of ms-distribution: «Actualizar» reads again everything that is on screen. */
export function useRequestCache() {
  const client = useQueryClient();
  const refresh = useCallback(() => client.invalidateQueries({ queryKey: REQUESTS_QUERY_KEY }), [client]);
  /** The answer of a write or of a re-read (the request and its NEW ETag) replaces the cached one; the lists are stale. */
  const store = useCallback(
    (response: ApiResponse<BloodRequest>) => {
      client.setQueryData(requestQueryKey(response.data.id), response);
      void client.invalidateQueries({ queryKey: [...REQUESTS_QUERY_KEY, 'list'] });
    },
    [client],
  );
  return { refresh, store };
}
