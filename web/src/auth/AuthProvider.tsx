import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { AuthClient } from './AuthClient';
import { AuthContext, type AuthState, type UnavailableReason } from './context';
import { AUTH_INIT_TIMEOUT_MS } from './initTimeout';

interface Props {
  client: AuthClient;
  /** The wait for `init()` before the fallback. The page that returns from the sign-in form needs a longer one. */
  timeoutMs?: number;
  children: ReactNode;
}

/**
 * Holds the session state. `client.init()` is bounded: if it neither answers nor fails within `timeoutMs` the state
 * becomes anonymous with `unavailable`. This timer is the only bound of keycloak-js's silent check-sso frame, which has no
 * timeout of its own (see initTimeout.ts). The pending call is not dropped: if it later resolves, its answer replaces the
 * fallback (a session is adopted; "no session" clears the warning), so there is never a second source of truth. The only
 * answer that is ignored is one that arrives after the session ended on purpose. The fallback warns once, whichever of the
 * timeout and a failure comes first.
 */
export function AuthProvider({ client, timeoutMs = AUTH_INIT_TIMEOUT_MS, children }: Props) {
  // Starts from the answer when the session check (started early, in main.tsx) has already settled: no "loading" frame.
  const [state, setState] = useState<AuthState>(() => {
    const settled = client.snapshot?.();
    if (!settled) return { status: 'loading' };
    return settled.session ? { status: 'authenticated', session: settled.session } : { status: 'anonymous' };
  });

  useEffect(() => {
    let active = true;
    let sessionEnded = false;
    let warned = false;
    const unsubscribe = client.onSessionEnd(() => {
      sessionEnded = true;
      setState({ status: 'anonymous' });
    });
    // Only a state that is still "loading" falls back: a late failure never overwrites a real answer.
    const fallBack = (reason: UnavailableReason) => {
      if (!warned) {
        warned = true;
        console.warn(
          `Auth: ${reason === 'timeout' ? 'the identity service did not answer in time' : 'the identity service is not reachable'}; continuing as anonymous.`,
        );
      }
      setState((current) => (current.status === 'loading' ? { status: 'anonymous', unavailable: reason } : current));
    };
    const timer = setTimeout(() => {
      if (active) fallBack('timeout');
    }, timeoutMs);

    client.init().then(
      (session) => {
        clearTimeout(timer);
        if (!active || sessionEnded) return;
        setState(session ? { status: 'authenticated', session } : { status: 'anonymous' });
      },
      () => {
        clearTimeout(timer);
        if (active) fallBack('failed');
      },
    );
    return () => {
      active = false;
      clearTimeout(timer);
      unsubscribe();
    };
  }, [client, timeoutMs]);

  const value = useMemo(
    () => ({
      state,
      login: client.login,
      register: client.register,
      loginWithGoogle: client.loginWithGoogle,
      logout: client.logout,
      getToken: client.getToken,
    }),
    [client, state],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
