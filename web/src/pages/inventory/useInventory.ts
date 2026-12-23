import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ApiResponse } from '@yawar/shared';
import { getStock, getStockSummary, getThresholds, getUnit, listUnits, UNIT_PAGE_SIZE_DEFAULT, type BloodType, type Thresholds, type Unit, type UnitComponent } from '@yawar/shared/inventory';
import { inventoryFailure, type InventoryFailure } from '@yawar/shared/inventoryFailure';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApi } from '../../api/context';
import { useAuth } from '../../auth/context';
import { READ_RETRY } from '../readRetry';
import { usePointCatalog } from '../usePointCatalog';
import { INVENTORY_QUERY_KEY, INVENTORY_STALE_TIME_MS, THRESHOLDS_QUERY_KEY, unitQueryKey, type UnitFilterValues } from './inventoryText';

/**
 * The reads of the inventory screens. Nothing polls: a screen reads when it opens, when the window comes back to the
 * foreground (the default of the query client, once the data is older than INVENTORY_STALE_TIME_MS) and on «Actualizar».
 */
const READ = { staleTime: INVENTORY_STALE_TIME_MS, ...READ_RETRY } as const;

/** The roles of the signed-in account ([] while there is none). */
export function useRoles(): readonly string[] {
  const { state } = useAuth();
  return state.status === 'authenticated' ? state.session.roles : [];
}

export interface StockFilterValues {
  bankId?: string;
  bloodType?: BloodType;
  component?: UnitComponent;
}

/** GET /stock: the aggregated stock, filtered by the server. */
export function useStock(filters: StockFilterValues) {
  const api = useApi();
  const { bankId, bloodType, component } = filters;
  return useQuery({
    queryKey: [...INVENTORY_QUERY_KEY, 'stock', bankId ?? '', bloodType ?? '', component ?? ''],
    queryFn: ({ signal }) => getStock(api, { bankId, bloodType, component, signal }),
    placeholderData: keepPreviousData,
    ...READ,
  });
}

/** GET /stock/summary: the dashboard of the inventory, of every bank or of one. */
export function useStockSummary(bankId: string | undefined) {
  const api = useApi();
  return useQuery({
    queryKey: [...INVENTORY_QUERY_KEY, 'summary', bankId ?? ''],
    queryFn: ({ signal }) => getStockSummary(api, { bankId, signal }),
    placeholderData: keepPreviousData,
    ...READ,
  });
}

/** GET /units: one page of 20, in the order of the server. */
export function useUnits(filters: UnitFilterValues) {
  const api = useApi();
  const { bloodType, component, status, bankId, expiringWithinDays, page } = filters;
  return useQuery({
    queryKey: [...INVENTORY_QUERY_KEY, 'units', bloodType ?? '', component ?? '', status ?? '', bankId ?? '', expiringWithinDays ?? '', page],
    queryFn: ({ signal }) => listUnits(api, { bloodType, component, status, bankId, expiringWithinDays, page, size: UNIT_PAGE_SIZE_DEFAULT, signal }),
    placeholderData: keepPreviousData,
    ...READ,
  });
}

/** GET /units/{id}: the unit and the ETag every write of it must send back. */
export function useUnit(id: string) {
  const api = useApi();
  return useQuery({
    queryKey: unitQueryKey(id),
    queryFn: ({ signal }) => getUnit(api, id, signal),
    ...READ,
  });
}

/** GET /thresholds: the configuration and the ETag its replacement must send back. */
export function useThresholds() {
  const api = useApi();
  return useQuery({
    queryKey: THRESHOLDS_QUERY_KEY,
    queryFn: ({ signal }) => getThresholds(api, signal),
    ...READ,
  });
}

/** The cache of the inventory reads: «Actualizar» reads again everything that is on screen. */
export function useInventoryCache() {
  const client = useQueryClient();
  const refresh = useCallback(() => client.invalidateQueries({ queryKey: INVENTORY_QUERY_KEY }), [client]);
  /**
   * What a write of a unit leaves behind: its answer (the unit and its NEW ETag) replaces the cached read, so the next write
   * sends the new version, and every other inventory read is marked stale because the counts changed.
   */
  const storeUnit = useCallback(
    (response: ApiResponse<Unit>) => {
      client.setQueryData(unitQueryKey(response.data.id), response);
      void client.invalidateQueries({ queryKey: INVENTORY_QUERY_KEY, predicate: (query) => query.queryKey[1] !== 'unit' || query.queryKey[2] !== response.data.id });
    },
    [client],
  );
  /** The same for the thresholds: the answer of the PUT is the stored configuration; the summary (critical stocks) is stale. */
  const storeThresholds = useCallback(
    (response: ApiResponse<Thresholds>) => {
      client.setQueryData(THRESHOLDS_QUERY_KEY, response);
      void client.invalidateQueries({ queryKey: INVENTORY_QUERY_KEY, predicate: (query) => query.queryKey[1] !== 'thresholds' });
    },
    [client],
  );
  return { refresh, storeUnit, storeThresholds };
}

export interface BankNames {
  /** Name of each bank the catalogue of donation points lists (open points only). */
  names: ReadonlyMap<string, string>;
  /** The banks a filter can offer, by name. */
  options: ReadonlyArray<{ value: string; label: string }>;
}

/**
 * The names of the banks. The inventory only carries `bankId` (a donation point id), so the names come from the catalogue of
 * open donation points; a bank that is not there is shown by the start of its id. A failed catalogue never fails a screen.
 */
export function useBankNames(): BankNames {
  const catalog = usePointCatalog();
  const points = catalog.data?.points;
  return useMemo(() => {
    const names = new Map<string, string>();
    for (const point of points ?? []) names.set(point.id, point.name);
    const options = [...names].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, 'es'));
    return { names, options };
  }, [points]);
}

/** The failure of a read, or undefined while there is none. */
export function useReadFailure(error: Error | null): InventoryFailure | undefined {
  return useMemo(() => (error ? inventoryFailure(error) : undefined), [error]);
}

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

/** The server's "now" when the gateway exposes its `Date`; otherwise the clock of the device at the time of the read. */
export function asOfOf(response: Pick<ApiResponse<unknown>, 'serverTime'> | undefined, readAt: number): string {
  return response?.serverTime ?? new Date(readAt > 0 ? readAt : Date.now()).toISOString();
}
