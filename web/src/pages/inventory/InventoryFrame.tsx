import { inventoryFailureText, isInventoryRetryable, needsSignIn, type InventoryFailure, type InventorySubject } from '@yawar/shared/inventoryFailure';
import { useAuth } from '../../auth/context';
import { Button, ErrorState } from '../../ui';
import { useRetryWait } from './useInventory';

export interface ReadErrorProps {
  failure: InventoryFailure;
  title: string;
  subject?: InventorySubject;
  /** Where signing in again returns to. */
  path: string;
  onRetry: () => void;
}

/** The titles of the services have no final full stop: one is added when a detail follows. */
const oneLine = (title: string, detail?: string) => (detail ? `${title.replace(/\.$/, '')}. ${detail}` : title);

/**
 * A failed read: the text of the service as it came (or the fixed text of a gateway answer), «Reintentar» only for a failure
 * that may pass, never before the Retry-After of a 429, and «Ingresar de nuevo» after a 401.
 */
export function ReadError({ failure, title, subject = 'stock', path, onRetry }: ReadErrorProps) {
  const { login } = useAuth();
  const wait = useRetryWait(failure);
  const text = inventoryFailureText(failure, subject);
  const detail = failure.kind === 'rate-limited' && wait > 0 ? `Podrás reintentar en ${wait} s.` : oneLine(text.title, text.detail);
  return (
    <div className="donor-state">
      <ErrorState title={title} detail={detail} onRetry={isInventoryRetryable(failure) && wait === 0 ? onRetry : undefined} />
      {needsSignIn(failure) && <Button onClick={() => void login(path)}>Ingresar de nuevo</Button>}
    </div>
  );
}

export { PageFrame as InventoryFrame, type PageFrameProps as InventoryFrameProps } from '../PageFrame';
