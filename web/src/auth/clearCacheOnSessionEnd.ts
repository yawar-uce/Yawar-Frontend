import type { QueryClient } from '@tanstack/react-query';
import type { AuthClient } from './AuthClient';

/**
 * The query cache holds the donor's data (appointments, the date she may donate again): it must not outlive her session, so a
 * person who signs in next on the same device and page load never sees it. The whole cache is cleared when she signs out and
 * when the session ends by itself (a rejected refresh token). Memory only; nothing is read from or written to web storage.
 */
export function clearCacheOnSessionEnd(client: AuthClient, queryClient: QueryClient): AuthClient {
  return {
    ...client,
    logout() {
      // Before the redirect to the identity provider: the page may be gone right after it.
      queryClient.clear();
      return client.logout();
    },
    onSessionEnd(listener) {
      return client.onSessionEnd(() => {
        queryClient.clear();
        listener();
      });
    },
  };
}
