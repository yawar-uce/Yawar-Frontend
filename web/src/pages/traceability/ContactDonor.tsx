import { useQueryClient } from '@tanstack/react-query';
import { formatEcuadorDateTime, idempotencyKey } from '@yawar/shared';
import { createContactRequest, listContactRequests, type ContactRequest } from '@yawar/shared/notifications';
import { notificationsFailure } from '@yawar/shared/notificationsFailure';
import { CONTACT_MESSAGE, contactStatusText, reachabilityText } from '@yawar/shared/notificationsView';
import { useState } from 'react';
import { Button, Modal } from '../../ui';
import { ReadError, WriteError } from '../notifications/Failures';
import { useAction } from '../useAction';
import { useRead } from '../useRead';
import { TRACE_QUERY_KEY } from './traceabilityText';

const TONE: Readonly<Record<string, string>> = { PENDING: 'info', SENT: 'success', FAILED: 'danger' };

/**
 * «Contactar al donante» in the detail of a unit, for the administrator only (/notifications/contact-requests): the messages
 * already sent and the button to send one more, after a confirmation. The message is fixed: there is nowhere to write a reason.
 * It reads with the chain, so «Actualizar» of the page refreshes it too. A chunk of its own: the other roles never download it.
 */
export default function ContactDonor({ donorId, path }: { donorId: string; path: string }) {
  const client = useQueryClient();
  const { data, failure, retry } = useRead(TRACE_QUERY_KEY, ['contact', donorId], (api, signal) => listContactRequests(api, donorId, signal), notificationsFailure);
  const { busy, failure: refused, run, reset } = useAction<ContactRequest>((error) => notificationsFailure(error, { write: true }));
  // One key per intent: it is made when the dialog opens and every retry in it sends the same.
  const [key, setKey] = useState<string>();

  const close = () => {
    setKey(undefined);
    reset();
  };
  const send = async () => {
    const sent = key && (await run(async (api) => (await createContactRequest(api, donorId, key)).data));
    if (!sent) return;
    close();
    await client.invalidateQueries({ queryKey: [...TRACE_QUERY_KEY, 'contact'] });
  };

  const canAsk = data?.reachability === 'REACHABLE' || data?.reachability === 'IN_APP_ONLY';
  return (
    <section className="inv-section" aria-labelledby="trace-contact">
      <h2 id="trace-contact">Contactar al donante</h2>
      {!data && !failure && <p className="donor-note">Cargando los mensajes al donante…</p>}
      {failure && <ReadError failure={failure} title="No pudimos cargar los mensajes al donante" path={path} onRetry={retry} />}
      {data && (
        <>
          <p>{reachabilityText(data.reachability)}</p>
          {canAsk && (
            <div>
              <Button variant="secondary" onClick={() => setKey(idempotencyKey())}>
                Pedir al donante que nos contacte
              </Button>
            </div>
          )}
          <div role="status">
            {data.items.length > 0 && (
              <ul className="inv-history" aria-label="Mensajes enviados al donante">
                {data.items.map(({ id, status, requestedAt }) => (
                  <li key={id}>
                    <p>
                      <span className={`inv-badge inv-badge--${TONE[status] ?? 'neutral'}`}>{contactStatusText(status)}</span> <time dateTime={requestedAt}>{formatEcuadorDateTime(requestedAt)}</time>
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
      <Modal
        open={key !== undefined}
        onClose={() => !busy && close()}
        title="Pedir al donante que nos contacte"
        closeLabel="Cerrar diálogo"
        closeDisabled={busy}
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={close}>
              Volver
            </Button>
            <Button loading={busy} onClick={() => void send()}>
              Enviar mensaje
            </Button>
          </>
        }
      >
        <p>El donante recibirá este mensaje, con los datos de contacto del banco:</p>
        <p>
          <strong>«{CONTACT_MESSAGE}»</strong>
        </p>
        <p>No se puede agregar texto ni el motivo. Queda registrado quién lo pidió y cuándo.</p>
        {refused && <WriteError failure={refused} path={path} />}
      </Modal>
    </section>
  );
}
