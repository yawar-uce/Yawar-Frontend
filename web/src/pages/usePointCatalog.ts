import { useQuery } from '@tanstack/react-query';
import { getDonationPoint } from '@yawar/shared';
import { listAllDonationPoints } from '@yawar/shared/preferredPoint';
import { useApi } from '../api/context';
import { POINTS_STALE_TIME_MS } from './pointsView';
import { READ_RETRY } from './readRetry';

/** Every open donation point, for the selector of the profile (one read of every page). */
export const POINT_CATALOG_KEY = ['donation-points', 'catalog'] as const;

export function usePointCatalog(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: POINT_CATALOG_KEY,
    queryFn: ({ signal }) => listAllDonationPoints(api, signal),
    enabled,
    staleTime: POINTS_STALE_TIME_MS,
    ...READ_RETRY,
  });
}

/**
 * The one saved point of the donor, to name it in the read view: a single `GET /donation-points/{id}` instead of every page of
 * the list. A 404 (the point is closed or the drive ended) is an answer, not a failure to retry.
 */
export function useSavedPoint(id: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: ['donation-points', 'one', id],
    queryFn: ({ signal }) => getDonationPoint(api, id as string, signal),
    enabled: id !== null,
    staleTime: POINTS_STALE_TIME_MS,
    ...READ_RETRY,
  });
}
