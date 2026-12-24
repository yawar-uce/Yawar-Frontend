import type { InventoryFailure } from '@yawar/shared/inventoryFailure';
import { needsSignIn } from '@yawar/shared/inventoryFailure';
import { notificationsFailureText } from '@yawar/shared/notificationsFailure';
import { useAuth } from '../../auth/context';
import { Alert, Button } from '../../ui';

/** A write that failed: what happened and, after a 401, the way to sign in again. The button that failed can be pressed again. */
export function WriteError({ failure, path }: { failure: InventoryFailure; path: string }) {
  const { login } = useAuth();
  const { title, detail } = notificationsFailureText(failure);
  return (
    <Alert tone="danger" title={title}>
      {detail && <p>{detail}</p>}
      {needsSignIn(failure) && <Button onClick={() => void login(path)}>Ingresar de nuevo</Button>}
    </Alert>
  );
}
