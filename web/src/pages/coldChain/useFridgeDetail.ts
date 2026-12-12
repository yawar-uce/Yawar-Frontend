import { useQuery } from '@tanstack/react-query';
import { ApiError } from '@yawar/shared';
import { COLD_CHAIN_PAGE_SIZE_MAX, getFridge, listFridgeExcursions, type ExcursionItem, type FridgeDashboardItem } from '@yawar/shared/coldChain';
import { collectReadings, type CollectedReadings } from '@yawar/shared/coldChainReadings';
import { useMemo, useState } from 'react';
import { useApi } from '../../api/context';
import { COLD_CHAIN_QUERY_KEY, COLD_STALE_TIME_MS } from './coldChainText';
import { DETAIL_RESOLUTION, windowStartOf, type DetailHours } from './detailModel';
import { READ_RETRY } from '../readRetry';

/**
 * No more than this many requests of readings are made for a chart: the first one learns the total and, when the period does not
 * fit, is dropped, so the chart keeps the newest 11 pages. The 5-minute buckets of 24 hours are 6 pages, so the bound is only
 * a guard.
 */
export const MAX_READING_PAGES = 12;
/** The history of excursions starts this long before the window, so one that began before it and ended inside it is found. */
const HISTORY_LEAD_MS = 24 * 3_600_000;


export interface FridgeDetail {
  fridge: FridgeDashboardItem | undefined;
  fridgeLoading: boolean;
  fridgeError: Error | null;
  /** The readings of the window, read page by page; undefined while the first page is on its way. */
  readings: CollectedReadings | undefined;
  readingsError: Error | null;
  /** Pages read so far and pages the period has: «Leyendo lecturas… 3 de 8». */
  progress: { read: number; total: number } | undefined;
  /** The start of the window (server time), the one every request of the detail shares. */
  windowStart: string | undefined;
  /** The history of excursions that started near the window; undefined while it loads. */
  history: ExcursionItem[] | undefined;
  /** More excursions exist than the one page holds. */
  historyTruncated: boolean;
  historyError: Error | null;
  /** Reads everything of the detail again. */
  retry: () => void;
  /** Reads only the history of excursions again (its own «Reintentar»). */
  retryHistory: () => void;
}

/**
 * What the detail of ONE unit needs, read only for the unit that is open: the fridge, its readings of the window and its
 * excursion history. The window is counted from the server's now (`serverNow`, the `generatedAt` of the counts) and has no end:
 * the API ends it at its own now, so the clock of the device never goes into a request. Readings come 50 at a time, so they are
 * read page by page with a hard bound (`collectReadings`).
 */
export function useFridgeDetail(id: string | null, hours: DetailHours, serverNow: string | undefined): FridgeDetail {
  const api = useApi();
  const [progress, setProgress] = useState<{ read: number; total: number }>();
  const windowStart = useMemo(() => (serverNow ? windowStartOf(serverNow, hours) : undefined), [serverNow, hours]);

  const fridge = useQuery({
    queryKey: [...COLD_CHAIN_QUERY_KEY, 'fridge', id],
    queryFn: ({ signal }) => getFridge(api, id!, signal),
    enabled: id !== null,
    staleTime: COLD_STALE_TIME_MS,
    ...READ_RETRY,
  });

  const readings = useQuery({
    queryKey: [...COLD_CHAIN_QUERY_KEY, 'readings', id, hours, windowStart],
    queryFn: async ({ signal }) => {
      setProgress(undefined);
      return collectReadings(api, id!, {
        from: windowStart!,
        resolution: DETAIL_RESOLUTION,
        maxPages: MAX_READING_PAGES,
        concurrency: 2,
        signal,
        onProgress: (read, total) => setProgress({ read, total }),
      });
    },
    enabled: id !== null && windowStart !== undefined,
    staleTime: COLD_STALE_TIME_MS,
    // A 429 is not repeated from here: collectReadings already waited and repeated the page that met the limit, and reading
    // every page again from the first would only spend the limit once more.
    retry: (failureCount, error) => !(error instanceof ApiError && error.status === 429) && READ_RETRY.retry(failureCount, error),
    retryDelay: READ_RETRY.retryDelay,
  });

  const history = useQuery({
    queryKey: [...COLD_CHAIN_QUERY_KEY, 'excursions', id, windowStart],
    queryFn: ({ signal }) =>
      listFridgeExcursions(api, id!, { from: new Date(Date.parse(windowStart!) - HISTORY_LEAD_MS), size: COLD_CHAIN_PAGE_SIZE_MAX, signal }),
    enabled: id !== null && windowStart !== undefined,
    staleTime: COLD_STALE_TIME_MS,
    ...READ_RETRY,
  });

  return {
    fridge: fridge.data?.data,
    fridgeLoading: fridge.isLoading,
    fridgeError: fridge.error,
    readings: readings.data,
    readingsError: readings.data === undefined ? readings.error : null,
    progress: readings.data ? undefined : progress,
    windowStart,
    history: history.data?.data.items,
    historyTruncated: Boolean(history.data && history.data.data.total > history.data.data.items.length),
    historyError: history.data === undefined ? history.error : null,
    retry: () => {
      void fridge.refetch();
      void readings.refetch();
      void history.refetch();
    },
    retryHistory: () => void history.refetch(),
  };
}
