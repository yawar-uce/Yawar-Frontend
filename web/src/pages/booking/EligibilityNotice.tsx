import { skipToken, useQuery, type QueryClient } from '@tanstack/react-query';
import { Alert } from '../../ui';
import { eligibleFromText } from './bookingMessages';

/**
 * The first day the donor can book for, as ms-appointments gave it in a 422 `not-eligible` (`nextEligibleDate`, a local date).
 * The API has no operation to read it apart from a booking attempt (contracts/README.md), so it is remembered here, in the
 * query cache (memory only, never in the browser storage), from the moment the API says it until the page is closed. Nothing
 * is computed on the client: no date is invented from the interval rules.
 */
export const ELIGIBILITY_QUERY_KEY = ['eligibility', 'next'] as const;

/**
 * The date has no way to be read again, so the entry must live until the page is closed, also while no component watches it
 * (the dialog sets it, and the notice is mounted a moment later or not at all): never fresh-then-stale, never garbage collected.
 */
const KEEP_FOR_THE_PAGE = { staleTime: Infinity, gcTime: Infinity } as const;

/** Keeps the date the API gave. */
export function rememberEligibleFrom(client: QueryClient, date: string): void {
  // The defaults apply to the entry from the moment it is created, whoever created it.
  client.setQueryDefaults(ELIGIBILITY_QUERY_KEY, KEEP_FOR_THE_PAGE);
  client.setQueryData(ELIGIBILITY_QUERY_KEY, date);
}

/** Forgets it: the donor booked, so the notice has nothing to say. */
export function forgetEligibleFrom(client: QueryClient): void {
  client.removeQueries({ queryKey: ELIGIBILITY_QUERY_KEY });
}

/** The remembered date, or undefined. The query never fetches: it only reads (and watches) the cache. */
export function useEligibleFrom(): string | undefined {
  const { data } = useQuery<string>({ queryKey: ELIGIBILITY_QUERY_KEY, queryFn: skipToken, ...KEEP_FOR_THE_PAGE });
  return data;
}

/** «Puedes donar desde el 4 de marzo de 2027.» above the points, for as long as the API said it. */
export function EligibilityNotice() {
  const date = useEligibleFrom();
  if (date === undefined) return null;
  return (
    <Alert tone="info" live={false}>
      <p>{eligibleFromText(date)}</p>
    </Alert>
  );
}
