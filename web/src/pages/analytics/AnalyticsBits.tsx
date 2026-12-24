import { analyticsFailureText, canRepeat, type AnalyticsFailure } from '@yawar/shared/analyticsFailure';
import { useAuth } from '../../auth/context';
import { Button, ErrorState } from '../../ui';
import { useRetryWait } from '../useRetryWait';

export interface ReadErrorProps {
  failure: AnalyticsFailure;
  title: string;
  /** Where signing in again returns to. */
  path: string;
  onRetry: () => void;
}

/**
 * A read of analytics that failed: the fixed words of this client, or the ones of the service for a code the contract names,
 * and the generic ones for anything else. «Reintentar» only when it may pass, never before the Retry-After of a 429, and
 * «Ingresar de nuevo» after a 401.
 */
export function ReadError({ failure, title, path, onRetry }: ReadErrorProps) {
  const { login } = useAuth();
  const wait = useRetryWait(failure);
  const text = analyticsFailureText(failure);
  const said = text.detail ? `${text.title.replace(/\.$/, '')}. ${text.detail}` : text.title;
  return (
    <div className="donor-state">
      <ErrorState title={title} detail={wait > 0 ? `Podrás reintentar en ${wait} s.` : said} onRetry={canRepeat(failure) && wait === 0 ? onRetry : undefined} />
      {failure.kind === 'session-expired' && <Button onClick={() => void login(path)}>Ingresar de nuevo</Button>}
    </div>
  );
}
