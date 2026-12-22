/** The blood request screens (ms-distribution): routes, query keys and the copy more than one of them uses. */
export const REQUESTS_PATH = '/staff/requests';
export const NEW_REQUEST_PATH = '/staff/requests/new';
export const requestPath = (id: string) => `${REQUESTS_PATH}/${encodeURIComponent(id)}`;

/** Every query of the requests starts with this key, so one invalidation refreshes them all. */
export const REQUESTS_QUERY_KEY = ['requests'] as const;
export const requestQueryKey = (id: string) => [...REQUESTS_QUERY_KEY, 'one', id] as const;

/** The state of the navigation to a request that was just created: its detail waits for the result (a bounded re-read). */
export interface SettleState {
  settle?: boolean;
}
