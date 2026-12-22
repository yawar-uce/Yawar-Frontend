import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Keycloak from 'keycloak-js';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { createApiClient } from '@yawar/shared';
import { ApiContext } from './api/context';
import { App } from './App';
import { AuthProvider } from './auth/AuthProvider';
import { clearCacheOnSessionEnd } from './auth/clearCacheOnSessionEnd';
import { initTimeoutFor } from './auth/initTimeout';
import { createKeycloakAuth } from './auth/keycloakAuth';
import { applyStoredTheme } from './theme';
import { apiUrl, keycloakConfig, refreshMarginSeconds, silentSso } from './config';
import '@fontsource-variable/atkinson-hyperlegible-next';
import '@fontsource-variable/bricolage-grotesque/standard.css';
import './styles.css';
import './ui/ui.css';

const queryClient = new QueryClient();
const auth = clearCacheOnSessionEnd(
  createKeycloakAuth(new Keycloak(keycloakConfig), window.location.origin, {
    silentSso,
    refreshMarginSeconds,
  }),
  queryClient,
);
const api = createApiClient({ baseUrl: apiUrl, getToken: auth.getToken, renewToken: auth.renewToken });
// Chosen from the URL as it arrives: keycloak-js removes the sign-in response from it once it starts.
const initTimeoutMs = initTimeoutFor(window.location);

applyStoredTheme();

// The session check starts now, before React renders: the request to Keycloak is under way while the first render happens
// (and, if it has already settled when AuthProvider is created, the provider starts from its answer: see
// AuthClient.snapshot). AuthProvider reads the same memoized call and handles its failure; the rejection is only silenced
// here so it is not reported twice.
auth.init().catch(() => {});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider client={auth} timeoutMs={initTimeoutMs}>
          <ApiContext.Provider value={api}>
            <App />
          </ApiContext.Provider>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
