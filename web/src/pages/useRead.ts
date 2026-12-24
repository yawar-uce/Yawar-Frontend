import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ApiClient, ApiResponse } from '@yawar/shared';
import type { InventoryFailure } from '@yawar/shared/inventoryFailure';
import { useMemo } from 'react';
import { useApi } from '../api/context';
import { READ_RETRY } from './readRetry';

/** How long what was read counts as fresh. */
const STALE_TIME_MS = 30_000;

/**
 * One read of a service with its failure and what the frame of the screen needs. `root` is the key every query of the service
 * starts with. Nothing polls: it reads on opening, when the window comes back to the foreground and on «Actualizar», which reads
 * again everything of the service on screen.
 */
export function useRead<Data>(
  root: readonly string[],
  key: readonly unknown[],
  read: (api: ApiClient, signal: AbortSignal) => Promise<ApiResponse<Data>>,
  toFailure: (error: unknown) => InventoryFailure,
  { paged = false, staleTime = STALE_TIME_MS }: { paged?: boolean; staleTime?: number } = {},
) {
  const api = useApi();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: [...root, ...key],
    queryFn: ({ signal }) => read(api, signal),
    // A new page or search keeps the old answer on screen while it is read.
    placeholderData: paged ? keepPreviousData : undefined,
    staleTime,
    ...READ_RETRY,
  });
  const error = query.data ? null : query.error;
  const failure = useMemo(() => (error ? toFailure(error) : undefined), [error, toFailure]);
  return {
    data: query.data?.data,
    /** The whole answer, for the ETag of a write. */
    response: query.data,
    failure,
    busy: query.isFetching,
    retry: () => void query.refetch(),
    frame: {
      loading: query.isPending,
      updatedAt: query.data ? query.dataUpdatedAt : 0,
      dataAgeSeconds: query.data?.dataAgeSeconds,
      refreshing: query.isFetching,
      refreshFailed: Boolean(query.data && query.error),
      onRefresh: () => client.invalidateQueries({ queryKey: root }),
    },
  };
}
