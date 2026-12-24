import { canRepeat, notificationsFailureText, type NotificationsFailure } from '@yawar/shared/notificationsFailure';
import { useAuth } from '../../auth/context';
import { Alert, Button, ErrorState } from '../../ui';
import { useRetryWait } from '../useRetryWait';

export interface ErrorProps {
  failure: NotificationsFailure;
  /** Where signing in again returns to. */
  path: string;
}

function SignInAgain({ failure, path }: ErrorProps) {
  const { login } = useAuth();
  return failure.kind === 'session-expired' ? <Button onClick={() => void login(path)}>Ingresar de nuevo</Button> : null;
}

/** A write that failed: what happened and, after a 401, the way to sign in again. The button that failed can be pressed again. */
export function WriteError(props: ErrorProps) {
  const { title, detail } = notificationsFailureText(props.failure);
  return (
    <Alert tone="danger" title={title}>
      {detail && <p>{detail}</p>}
      <SignInAgain {...props} />
    </Alert>
  );
}

/** A read that failed: «Reintentar» only when it may pass, and never before the Retry-After of a 429. */
export function ReadError({ title, onRetry, ...props }: ErrorProps & { title: string; onRetry: () => void }) {
  const { failure } = props;
  const wait = useRetryWait(failure);
  const text = notificationsFailureText(failure);
  const said = text.detail ? `${text.title.replace(/\.$/, '')}. ${text.detail}` : text.title;
  return (
    <div className="donor-state">
      <ErrorState title={title} detail={wait > 0 ? `Podrás reintentar en ${wait} s.` : said} onRetry={canRepeat(failure) && wait === 0 ? onRetry : undefined} />
      <SignInAgain {...props} />
    </div>
  );
}
