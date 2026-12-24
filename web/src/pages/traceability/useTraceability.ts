import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ApiClient, ApiResponse } from '@yawar/shared';
import { traceabilityFailure } from '@yawar/shared/traceabilityFailure';
import { useMemo } from 'react';
import { useApi } from '../../api/context';
import { INVENTORY_STALE_TIME_MS } from '../inventory/inventoryText';
import { READ_RETRY } from '../readRetry';
import { TRACE_QUERY_KEY } from './traceabilityText';

/**
 * One read of the traceability with its failure and what the frame of the screen needs. Nothing polls: it reads on opening, when
 * the window comes back to the foreground and on «Actualizar», which reads again everything of the traceability on screen.
 */
export function useTraceRead<Data>(key: readonly unknown[], read: (api: ApiClient, signal: AbortSignal) => Promise<ApiResponse<Data>>, { paged = false }: { paged?: boolean } = {}) {
  const api = useApi();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: [...TRACE_QUERY_KEY, ...key],
    queryFn: ({ signal }) => read(api, signal),
    // A new page or search keeps the old answer on screen while it is read.
    placeholderData: paged ? keepPreviousData : undefined,
    staleTime: INVENTORY_STALE_TIME_MS,
    ...READ_RETRY,
  });
  const error = query.data ? null : query.error;
  const failure = useMemo(() => (error ? traceabilityFailure(error) : undefined), [error]);
  return {
    data: query.data?.data,
    failure,
    busy: query.isFetching,
    retry: () => void query.refetch(),
    frame: {
      loading: query.isPending,
      updatedAt: query.data ? query.dataUpdatedAt : 0,
      dataAgeSeconds: query.data?.dataAgeSeconds,
      refreshing: query.isFetching,
      refreshFailed: Boolean(query.data && query.error),
      onRefresh: () => void client.invalidateQueries({ queryKey: TRACE_QUERY_KEY }),
    },
  };
}
