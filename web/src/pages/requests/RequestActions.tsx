import type { ApiResponse } from '@yawar/shared';
import { cancelRequest, deliverRequest, dispatchRequest, type BloodRequest } from '@yawar/shared/distribution';
import { distributionFailure, distributionFailureText, mustReload, type DistributionFailure } from '@yawar/shared/distributionFailure';
import { requestActionsOf, type RequestAction } from '@yawar/shared/distributionView';
import { etagOf } from '@yawar/shared/inventory';
import { logClientBug, needsSignIn } from '@yawar/shared/inventoryFailure';
import { useEffect, useRef, useState } from 'react';
import { useApi } from '../../api/context';
import { useAuth } from '../../auth/context';
import { Alert, Button, Modal } from '../../ui';
import { useRetryWait } from '../inventory/useInventory';
import { ACTION_LABEL, requestName, requestPath } from './requestsText';

const SEND = { cancel: cancelRequest, dispatch: dispatchRequest, deliver: deliverRequest } as const;

const DESCRIPTION: Readonly<Record<RequestAction, string>> = {
  cancel: 'Las unidades reservadas volverán al inventario. No se puede deshacer.',
  dispatch: 'Confirma que las unidades salen hacia el hospital.',
  deliver: 'Confirma que el hospital recibió las unidades.',
};

export interface RequestActionDialogProps {
  action: RequestAction;
  /** The request as last read, and the ETag of that read: the write sends it in If-Match. */
  response: ApiResponse<BloodRequest>;
  onClose: () => void;
  /** The service took the write: its answer carries the request and its NEW ETag. */
  onDone: (action: RequestAction, response: ApiResponse<BloodRequest>) => void;
  /** Reads the request again; resolves with the fresh one, or undefined when the read failed. */
  onReload: () => Promise<BloodRequest | undefined>;
  /** After a reload the request no longer admits the action: the dialog closes and the page says why. */
  onGone: (failure: DistributionFailure) => void;
}

/**
 * The confirmation of a write of a request: nothing is sent before its button, and while the request is out the dialog cannot be
 * dismissed. A rejection that means the copy on screen is old reads the request again before anything else.
 */
export function RequestActionDialog({ action, response, onClose, onDone, onReload, onGone }: RequestActionDialogProps) {
  const api = useApi();
  const { login } = useAuth();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<DistributionFailure>();
  const sending = useRef(false);
  const backButton = useRef<HTMLButtonElement>(null);
  const wait = useRetryWait(failure);
  const { id } = response.data;

  // It opens on «Volver», so Enter by habit changes nothing.
  useEffect(() => backButton.current?.focus(), []);

  const send = async () => {
    if (sending.current) return;
    sending.current = true;
    setPending(true);
    setFailure(undefined);
    try {
      onDone(action, await SEND[action](api, id, etagOf(response)));
    } catch (error) {
      const failed = distributionFailure(error, { write: true });
      logClientBug(failed, `POST /requests/{id}/${action}`);
      const fresh = mustReload(failed) ? await onReload() : undefined;
      if (fresh && !requestActionsOf(fresh)[action]) onGone(failed);
      else setFailure(failed);
    } finally {
      sending.current = false;
      setPending(false);
    }
  };

  const text = failure && distributionFailureText(failure);
  return (
    <Modal
      open
      onClose={() => !pending && onClose()}
      title={`${ACTION_LABEL[action]}: ${requestName(response.data)}`}
      closeLabel="Cerrar diálogo"
      closeDisabled={pending}
      description={DESCRIPTION[action]}
      footer={
        <>
          <Button ref={backButton} variant="secondary" disabled={pending} onClick={onClose}>
            Volver
          </Button>
          {failure && needsSignIn(failure) ? (
            <Button onClick={() => void login(requestPath(id))}>Ingresar de nuevo</Button>
          ) : (
            failure?.kind !== 'forbidden' && (
              <Button variant={action === 'cancel' ? 'danger' : 'primary'} loading={pending} disabled={wait > 0} onClick={() => void send()}>
                {wait > 0 ? `Reintentar en ${wait} s` : ACTION_LABEL[action]}
              </Button>
            )
          )}
        </>
      }
    >
      {text && (
        <Alert tone="danger" title={text.title}>
          {text.detail && <p>{text.detail}</p>}
        </Alert>
      )}
    </Modal>
  );
}
