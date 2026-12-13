import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ApiResponse } from '@yawar/shared';
import {
  COLD_CHAIN_PAGE_SIZE_MAX,
  FRIDGE_PAGE_SIZE_DEFAULT,
  getFridgeOverview,
  listFridges,
  type FridgeDashboardItem,
  type FridgeOverview,
} from '@yawar/shared/coldChain';
import { subscribeColdChain, type ColdChainEvent } from '@yawar/shared/coldChainLive';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useApi } from '../../api/context';
import { isTransient, statusOf } from '../donorMessages';
import { oldestDataAge, retryDelayMs } from '../pointsView';
import { COLD_CHAIN_QUERY_KEY, COLD_STALE_TIME_MS, type StatusFilter } from './coldChainText';
import { useColdChainTransport } from './liveContext';

/** The open excursions are read in pages of 50, at most this many: 200 refrigerators, far above any real fleet. */
export const MAX_OPEN_PAGES = 4;

const retry = (failures: number, failure: Error) => failures < 1 && isTransient(statusOf(failure));
const retryDelay = (failures: number, failure: Error) => retryDelayMs(failures, failure);

/**
 * How old an answer is, in seconds, WITHOUT trusting the clock of the device: what the gateway says (`X-Data-Age`) or, when it
 * exposes its `Date`, how long ago the server took the counts (`serverTime` minus `generatedAt`), whichever is larger.
 */
export function serverAgeSeconds(response: Pick<ApiResponse<unknown>, 'dataAgeSeconds' | 'serverTime'>, generatedAt?: string): number {
  const generated = generatedAt ? Date.parse(generatedAt) : Number.NaN;
  const served = response.serverTime ? Date.parse(response.serverTime) : Number.NaN;
  const behind = Number.isNaN(generated) || Number.isNaN(served) ? 0 : Math.max(0, (served - generated) / 1000);
  return Math.max(response.dataAgeSeconds ?? 0, behind);
}

export interface OpenExcursions {
  /** Every fridge the server returns with status EXCURSION; the one without `openExcursion` has not got its excursion registered yet. */
  items: FridgeDashboardItem[];
  /** Fridges with status EXCURSION the server reports. */
  total: number;
  /** False when the bound cut the reading before every one of them was read. */
  complete: boolean;
}

export interface ColdChain {
  /** The counts of the whole fleet. */
  overview: FridgeOverview | undefined;
  /** The units of the chosen filter loaded so far, in the order of the server (by label). */
  units: FridgeDashboardItem[];
  /** Units that match the filter in all. */
  unitsTotal: number;
  hasMore: boolean;
  loadMore: () => void;
  loadingMore: boolean;
  /** Loading the page of units failed AFTER some were shown: they stay, with a message. */
  loadMoreFailed: boolean;
  open: OpenExcursions | undefined;
  /** The counts are loading. */
  loading: boolean;
  /** The counts failed: there is nothing to show. */
  error: Error | null;
  /** The first page of units of the chosen filter is loading (also when the filter changes). */
  listLoading: boolean;
  /** The first page of units failed: the counts and the excursions still show. */
  listError: Error | null;
  retryList: () => void;
  /** The list of open excursions could not be read (the rest of the screen still works). */
  openFailed: boolean;
  /** A refresh of any of the three reads failed: the old answer is still on screen and the screen says so, with a retry. */
  refreshFailed: boolean;
  /** Some request is in flight (the first read or a refresh). */
  fetching: boolean;
  /** The age the server gives to what is on screen, in seconds at the moment it was read; 0 when it does not say. */
  baseAgeSeconds: number;
  /** When the oldest of the answers was read (ms since the epoch), or 0 before any. */
  updatedAt: number;
  /** The server's now: `generatedAt` of the counts. Everything «desde hoy 09:02» is relative to it. */
  asOf: string | undefined;
  /** Reads everything again (the manual «Actualizar»). */
  refresh: () => void;
  /** Reads the first read again after it failed. */
  retry: () => void;
}

/**
 * The cold chain as the screen needs it, three reads and nothing per refrigerator: the counts of the fleet
 * (`/fridges/summary`), the page of units of the chosen status (`/fridges`, the server filters and pages) and the fridges in
 * excursion (`/fridges?status=EXCURSION`, bounded). Nothing polls: the data is read when the screen opens, on «Actualizar»,
 * when the window comes back to the foreground, and when an alert arrives on the transport (if the app has one).
 */
export function useColdChain(filter: StatusFilter, onEvent?: (event: ColdChainEvent, fridge: FridgeDashboardItem | undefined) => void): ColdChain {
  const api = useApi();
  const client = useQueryClient();
  const transport = useColdChainTransport();

  const overview = useQuery({
    queryKey: [...COLD_CHAIN_QUERY_KEY, 'overview'],
    queryFn: ({ signal }) => getFridgeOverview(api, signal),
    staleTime: COLD_STALE_TIME_MS,
    retry,
    retryDelay,
  });

  const list = useInfiniteQuery({
    queryKey: [...COLD_CHAIN_QUERY_KEY, 'fridges', filter],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      listFridges(api, { status: filter === 'ALL' ? undefined : filter, page: pageParam, size: FRIDGE_PAGE_SIZE_DEFAULT, signal }),
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((count, page) => count + page.data.items.length, 0);
      return last.data.items.length > 0 && loaded < last.data.total ? last.data.page + 1 : undefined;
    },
    staleTime: COLD_STALE_TIME_MS,
    retry,
    retryDelay,
  });

  const open = useQuery({
    queryKey: [...COLD_CHAIN_QUERY_KEY, 'open'],
    queryFn: async ({ signal }) => {
      // EVERY unit the server returns for the status stays: the server says «EXCURSION» when an excursion is open and also when
      // the last fresh reading is out of range before the excursion is registered, so `openExcursion` may be missing. A unit
      // that moved to another page while reading (the list changes) is kept once, by id.
      const byId = new Map<string, FridgeDashboardItem>();
      let total = 0;
      let age = 0;
      for (let page = 0; page < MAX_OPEN_PAGES; page += 1) {
        const answer = await listFridges(api, { status: 'EXCURSION', page, size: COLD_CHAIN_PAGE_SIZE_MAX, signal });
        for (const fridge of answer.data.items) byId.set(fridge.id, fridge);
        total = answer.data.total;
        age = Math.max(age, serverAgeSeconds(answer));
        if (answer.data.items.length === 0 || byId.size >= total) break;
      }
      return { items: [...byId.values()], total, complete: byId.size >= total, age };
    },
    staleTime: COLD_STALE_TIME_MS,
    retry,
    retryDelay,
  });

  const units = useMemo(() => list.data?.pages.flatMap((page) => page.data.items) ?? [], [list.data]);

  // The alerts of the transport re-read what they touch (and announce it through the caller).
  const handler = useRef(onEvent);
  const known = useRef<readonly FridgeDashboardItem[]>([]);
  useEffect(() => {
    handler.current = onEvent;
    known.current = [...units, ...(open.data?.items ?? [])];
  }, [onEvent, units, open.data]);
  useEffect(() => {
    if (!transport) return;
    return subscribeColdChain(transport, (event) => {
      void client.invalidateQueries({ queryKey: COLD_CHAIN_QUERY_KEY });
      handler.current?.(event, known.current.find((fridge) => fridge.id === event.fridgeId));
    });
  }, [transport, client]);

  const refresh = useCallback(() => {
    void client.invalidateQueries({ queryKey: COLD_CHAIN_QUERY_KEY });
  }, [client]);

  const overviewData = overview.data?.data;
  // The WORST of the three reads: what is on screen is as old as the oldest of the counts, the list and the open excursions.
  const times = [overview.dataUpdatedAt, list.dataUpdatedAt, open.dataUpdatedAt].filter((time) => time > 0);
  const first = list.data?.pages[0];
  const baseAge = oldestDataAge([
    overview.data ? serverAgeSeconds(overview.data, overviewData?.generatedAt) : undefined,
    first ? serverAgeSeconds(first) : undefined,
    open.data?.age,
  ]);
  // A refresh failed while the old answer stays on screen (a failed «Cargar más» has its own message).
  const refreshFailed =
    (overview.isError && overview.data !== undefined) ||
    (list.isError && list.data !== undefined && !list.isFetchNextPageError) ||
    (open.isError && open.data !== undefined);

  return {
    overview: overviewData,
    units,
    unitsTotal: first?.data.total ?? 0,
    hasMore: list.hasNextPage,
    loadMore: () => void list.fetchNextPage(),
    loadingMore: list.isFetchingNextPage,
    loadMoreFailed: list.isFetchNextPageError,
    open: open.data ? { items: open.data.items, total: open.data.total, complete: open.data.complete } : undefined,
    loading: overview.data === undefined && !overview.error,
    error: overview.data === undefined ? overview.error : null,
    listLoading: list.data === undefined && !list.error,
    listError: list.data === undefined ? list.error : null,
    retryList: () => void list.refetch(),
    openFailed: open.data === undefined && Boolean(open.error),
    refreshFailed,
    fetching: overview.isFetching || list.isFetching || open.isFetching,
    baseAgeSeconds: baseAge ?? 0,
    updatedAt: times.length === 0 ? 0 : Math.min(...times),
    asOf: overviewData?.generatedAt,
    refresh,
    retry: () => {
      void overview.refetch();
      void list.refetch();
      void open.refetch();
    },
  };
}
