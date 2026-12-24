import { formatEcuadorDateTime } from '@yawar/shared';
import { listNotifications, markAllRead, markRead, type Notification } from '@yawar/shared/notifications';
import { notificationsFailure } from '@yawar/shared/notificationsFailure';
import { internalLink } from '@yawar/shared/notificationsView';
import { useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Button, EmptyState } from '../ui';
import { Pager } from './inventory/Pager';
import { ReadError, WriteError } from './notifications/Failures';
import { CHANNELS_PATH, DONOR_INBOX_PATH, linkText, NOTIFICATIONS_QUERY_KEY, shownText, STAFF_INBOX_PATH, TITLE_INBOX } from './notifications/notificationsText';
import { PageFrame } from './PageFrame';
import { pageOf, withPage } from './pageParam';
import { useAction } from './useAction';
import { useRead } from './useRead';

interface MessageProps {
  message: Notification;
  busy: boolean;
  /** Resolves once the message is read and the list says so. */
  onRead: () => Promise<void>;
}

function Message({ message, busy, onRead }: MessageProps) {
  const { title, body, createdAt, readAt } = message;
  const heading = useRef<HTMLHeadingElement>(null);
  const link = internalLink(message.link);
  return (
    <li>
      <h2 ref={heading} tabIndex={-1} className="inv-history__change">
        {title}
      </h2>
      {/* Beside the heading, not inside it: the name of the message is its title. */}
      <p className="inv-history__meta">
        {!readAt && <span className="inv-badge inv-badge--info">Sin leer</span>} <time dateTime={createdAt}>{formatEcuadorDateTime(createdAt)}</time>
      </p>
      <p>{body}</p>
      {(link || !readAt) && (
        <div className="donor-actions">
          {link && (
            <Link to={link} aria-label={`${linkText(link)}: ${title}`} onClick={() => void (!readAt && onRead())}>
              {linkText(link)}
            </Link>
          )}
          {!readAt && (
            <Button
              variant="secondary"
              disabled={busy}
              aria-label={`Marcar como leído: ${title}`}
              onClick={() => {
                // The button goes away with the mark: the focus stays on its message.
                void onRead().then(() => heading.current?.focus());
              }}
            >
              Marcar como leído
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * «Notificaciones» (GET /notifications) for every role: the messages of the caller, 20 a page, the newest first. The service
 * decides whose they are. Nothing polls: it reads on opening, on focus and on «Actualizar».
 */
function Inbox({ path, back }: { path: string; back?: { to: string; label: string } }) {
  const [params, setParams] = useSearchParams();
  const page = pageOf(params);
  const { data, failure, busy, retry, frame } = useRead(NOTIFICATIONS_QUERY_KEY, ['inbox', page], (api, signal) => listNotifications(api, { page }, signal), notificationsFailure, { paged: true });
  const mark = useAction<boolean>((error) => notificationsFailure(error, { write: true }));
  const [done, setDone] = useState('');

  const read = async (id?: string) => {
    setDone('');
    const marked = await mark.run(async (api) => {
      await (id === undefined ? markAllRead(api) : markRead(api, id));
      return true;
    });
    if (marked) setDone(id === undefined ? 'Todos los mensajes están leídos.' : 'Mensaje marcado como leído.');
    // Also after a failure: a message that is not there any more has to go.
    await frame.onRefresh();
  };

  return (
    <PageFrame
      title={TITLE_INBOX}
      back={back}
      note="Las fechas son hora de Ecuador."
      status={frame.loading ? 'Cargando los mensajes…' : done || (data ? shownText(data, 'mensaje', 'mensajes') : '')}
      {...frame}
    >
      {path === DONOR_INBOX_PATH && (
        <p>
          <Link to={CHANNELS_PATH}>Elegir por dónde te escribimos</Link>
        </p>
      )}
      {failure && <ReadError failure={failure} title="No pudimos cargar los mensajes" path={path} onRetry={retry} />}
      {mark.failure && <WriteError failure={mark.failure} path={path} />}
      {data?.items.length === 0 && <EmptyState title="No tienes mensajes" description="Aquí verás lo que pase con tus citas, tus solicitudes y las existencias." />}
      {data && data.items.length > 0 && (
        <>
          <div className="donor-actions">
            <Button variant="secondary" loading={mark.busy} onClick={() => void read()}>
              Marcar todos como leídos
            </Button>
          </div>
          <ul className="inv-history" aria-label="Mensajes">
            {data.items.map((message) => (
              <Message key={message.id} message={message} busy={mark.busy} onRead={() => read(message.id)} />
            ))}
          </ul>
          <Pager page={data.page} totalPages={data.totalPages} busy={busy} onPage={(next) => setParams(withPage(params, next))} />
        </>
      )}
    </PageFrame>
  );
}

export const DonorInbox = () => <Inbox path={DONOR_INBOX_PATH} back={{ to: '/donor', label: 'Volver al portal del donante' }} />;
export const StaffInbox = () => <Inbox path={STAFF_INBOX_PATH} />;
