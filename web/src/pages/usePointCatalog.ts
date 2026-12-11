import { useQuery } from '@tanstack/react-query';
import { listAllDonationPoints } from '@yawar/shared/preferredPoint';
import { useApi } from '../api/context';
import { isTransient, statusOf } from './donorMessages';
import { POINTS_STALE_TIME_MS, retryDelayMs } from './pointsView';

/** Every open donation point, for the selector of the profile and the name in its read view (one read, shared by both). */
export const POINT_CATALOG_KEY = ['donation-points', 'catalog'] as const;

export function usePointCatalog(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: POINT_CATALOG_KEY,
    queryFn: ({ signal }) => listAllDonationPoints(api, signal),
    enabled,
    staleTime: POINTS_STALE_TIME_MS,
    retry: (failures, failure) => failures < 1 && isTransient(statusOf(failure)),
    retryDelay: (failures, failure) => retryDelayMs(failures, failure),
  });
}
