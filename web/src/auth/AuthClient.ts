import type { Role, TokenRenewal } from '@yawar/shared';

export type { TokenRenewal };

export interface Session {
  name: string;
  /** Account email from the token; kept in memory only. */
  email?: string;
  roles: Role[];
}

/** Identity operations the UI needs, independent of the OIDC library. */
export interface AuthClient {
  /** Restores an existing single sign-on session or completes a login redirect. */
  init(): Promise<Session | null>;
  /**
   * What `init()` answered, if it has already answered, read synchronously (`undefined` while it is pending or after it
   * failed). It lets the first render start from the real state instead of "loading" when the session check was started
   * early (main.tsx) and has already settled. Optional: a client without it always starts in "loading".
   */
  snapshot?(): { session: Session | null } | undefined;
  login(returnTo: string): Promise<void>;
  /** Opens the identity provider sign-up form with the email already typed. */
  register(returnTo: string, email: string): Promise<void>;
  loginWithGoogle(returnTo: string): Promise<void>;
  logout(): Promise<void>;
  /** A valid access token, refreshed if it is about to expire. */
  getToken(): Promise<string | undefined>;
  /** What to do after the edge refused `sent` with a 403: see TokenRenewal. */
  renewToken(sent: string): Promise<TokenRenewal>;
  onSessionEnd(listener: () => void): () => void;
}
