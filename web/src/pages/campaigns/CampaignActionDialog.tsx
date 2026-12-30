import type { ApiResponse } from '@yawar/shared';
import { cancelCampaign, closeCampaign, launchCampaign, type Campaign, type Template } from '@yawar/shared/campaigns';
import { campaignsFailure, campaignsFailureText, needsReload, type CampaignsFailure } from '@yawar/shared/campaignsFailure';
import { audiencePeople, durationText } from '@yawar/shared/campaignsView';
import { useEffect, useRef, useState } from 'react';
import { useApi } from '../../api/context';
import { useAuth } from '../../auth/context';
import { Alert, Button, Modal } from '../../ui';
import { useRetryWait } from '../useRetryWait';
import { ACTION_LABEL, campaignPath, type CampaignAction } from './campaignsText';

const SEND = { launch: launchCampaign, cancel: cancelCampaign, close: closeCampaign } as const;

/** What the confirmation says before anything is sent. */
function descriptionOf(action: CampaignAction, { audience, durationDays }: Campaign): string {
  if (action === 'cancel') return 'Las invitaciones que aún no salieron se detienen; las que ya se enviaron quedan enviadas. No se puede deshacer.';
  if (action === 'close') return 'Las citas que se reserven desde ahora no se contarán en los resultados. No se puede deshacer.';
  // «menos de 5» already is a limit: no «hasta» before it.
  return `Se invitará ${audience.masked ? 'a' : 'hasta a'} ${audiencePeople(audience)}. El número se vuelve a contar al lanzar y puede ser menor. Estará abierta ${durationText(durationDays)}.`;
}

export interface CampaignActionDialogProps {
  action: CampaignAction;
  /** The campaign as last read, with the ETag of that read: the write sends it in If-Match. */
  response: ApiResponse<Campaign>;
  /** The campaign in words: its blood type and its point. */
  name: string;
  /** The text the donors receive, shown before a launch exactly as it will arrive. */
  template?: Template;
  onClose: () => void;
  /** The service took the write: its answer carries the campaign and its NEW ETag. */
  onDone: (action: CampaignAction, response: ApiResponse<Campaign>) => void;
  /** The copy on screen was old, or the outcome is unknown: the page reads the campaign again and says why. */
  onStale: (failure: CampaignsFailure) => void;
}

/**
 * The confirmation of a write of a campaign: nothing is sent before its button, the button sends once however many times it is
 * pressed, and while the request is out the dialog cannot be dismissed.
 */
export function CampaignActionDialog({ action, response, name, template, onClose, onDone, onStale }: CampaignActionDialogProps) {
  const api = useApi();
  const { login } = useAuth();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<CampaignsFailure>();
  const sending = useRef(false);
  const backButton = useRef<HTMLButtonElement>(null);
  const wait = useRetryWait(failure);

  // It opens on «Volver», so Enter by habit changes nothing.
  useEffect(() => backButton.current?.focus(), []);

  const send = async () => {
    if (sending.current) return;
    sending.current = true;
    setPending(true);
    setFailure(undefined);
    try {
      onDone(action, await SEND[action](api, response));
    } catch (error) {
      const failed = campaignsFailure(error, { write: true });
      if (needsReload(failed)) onStale(failed);
      else setFailure(failed);
    } finally {
      sending.current = false;
      setPending(false);
    }
  };

  const text = failure && campaignsFailureText(failure);
  return (
    <Modal
      open
      onClose={() => !pending && onClose()}
      title={`${ACTION_LABEL[action]}: ${name}`}
      closeLabel="Cerrar diálogo"
      closeDisabled={pending}
      description={descriptionOf(action, response.data)}
      footer={
        <>
          <Button ref={backButton} variant="secondary" disabled={pending} onClick={onClose}>
            Volver
          </Button>
          {failure?.kind === 'session-expired' ? (
            <Button onClick={() => void login(campaignPath(response.data.id))}>Ingresar de nuevo</Button>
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
      {action === 'launch' && template && (
        <>
          <p>Este es el mensaje que recibirán:</p>
          <p>
            <strong>{template.subject}</strong>
          </p>
          <p>{template.body}</p>
        </>
      )}
      {text && (
        <Alert tone="danger" title={text.title}>
          {text.detail && <p>{text.detail}</p>}
        </Alert>
      )}
    </Modal>
  );
}
