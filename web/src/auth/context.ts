import { createContext, useContext } from 'react';
import type { AuthClient, Session } from './AuthClient';

export type UnavailableReason = 'timeout' | 'failed';

export type AuthState =
  /** The session is being checked (bounded: see initTimeout.ts). */
  | { status: 'loading' }
  /**
   * No session. `unavailable` is set when the identity service did not answer: `timeout` when the wait ran out, `failed`
   * when the call was rejected (unreachable, error). Sign-in may not work.
   */
  | { status: 'anonymous'; unavailable?: UnavailableReason }
  | { status: 'authenticated'; session: Session };

export type AuthContextValue = Pick<
  AuthClient,
  'login' | 'register' | 'loginWithGoogle' | 'logout' | 'getToken'
> & {
  state: AuthState;
};

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
