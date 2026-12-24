import { formatUnitDateTime } from '@yawar/shared/inventoryView';
import { DELIVERY_CHANNELS, DELIVERY_STATUSES, listDeliveries, type Delivery, type DeliveryStatus } from '@yawar/shared/notifications';
import { notificationsFailure } from '@yawar/shared/notificationsFailure';
import { channelText, deliveryErrorText, deliveryStatusText, kindText } from '@yawar/shared/notificationsView';
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { Button, EmptyState, TextInput } from '../ui';
import { InventoryFrame, ReadError } from './inventory/InventoryFrame';
import { Pager } from './inventory/Pager';
import { OptionSelect } from './inventory/UnitBits';
import { DELIVERIES_PATH, NOTIFICATIONS_QUERY_KEY, shownText, STAFF_INBOX_PATH, TITLE_DELIVERIES } from './notifications/notificationsText';
import { pageOf, withPage } from './pageParam';
import { useRead } from './useRead';

const TONE: Readonly<Record<DeliveryStatus, string>> = { PENDING: 'info', SENT: 'success', FAILED: 'danger', CANCELLED: 'neutral' };
const STATUS_OPTIONS = DELIVERY_STATUSES.map((value) => ({ value, label: deliveryStatusText(value) }));
const CHANNEL_OPTIONS = DELIVERY_CHANNELS.map((value) => ({ value, label: channelText(value) }));

const dateOf = (text: string | null) => (text && /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : '');
const oneOf = <Value extends string>(list: readonly Value[], text: string | null): Value | '' => list.find((value) => value === text) ?? '';

/** Only the members this screen names are drawn: never an address, a chat nor the text of a message. */
function DeliveryEntry({ delivery }: { delivery: Delivery }) {
  const { kind, channel, status, attempts, errorCode, createdAt, nextAttemptAt, sentAt, donorId } = delivery;
  return (
    <li>
      <h2 className="inv-history__change">{kindText(kind)}</h2>
      <p>
        <span className={`inv-badge inv-badge--${TONE[status] ?? 'neutral'}`}>{deliveryStatusText(status)}</span> {channelText(channel)} · {attempts} {attempts === 1 ? 'intento' : 'intentos'}
      </p>
      {errorCode && <p>Motivo: {deliveryErrorText(errorCode)}.</p>}
      <p className="inv-history__meta">
        Creado: <time dateTime={createdAt}>{formatUnitDateTime(createdAt)}</time>
        {sentAt && ` · Enviado: ${formatUnitDateTime(sentAt)}`}
        {status === 'PENDING' && nextAttemptAt && ` · Próximo intento: ${formatUnitDateTime(nextAttemptAt)}`}
      </p>
      {donorId && <p className="inv-history__meta">Donante {donorId}</p>}
    </li>
  );
}

/** «Envíos de mensajes» (GET /notifications/deliveries) for audit and administration: what went out, by where and how it ended. */
export function StaffDeliveries() {
  const [params, setParams] = useSearchParams();
  const applied = {
    status: oneOf(DELIVERY_STATUSES, params.get('estado')),
    channel: oneOf(DELIVERY_CHANNELS, params.get('canal')),
    from: dateOf(params.get('desde')),
    to: dateOf(params.get('hasta')),
  };
  const key = JSON.stringify(applied);
  const [draft, setDraft] = useState({ key, values: applied });
  // The address changed by itself (back button, a link): the form follows it.
  if (draft.key !== key) setDraft({ key, values: applied });
  const { values } = draft;
  const [dateError, setDateError] = useState<string>();
  const edit = (change: Partial<typeof applied>) => setDraft({ key, values: { ...values, ...change } });
  const page = pageOf(params);
  const { data, failure, busy, retry, frame } = useRead(
    NOTIFICATIONS_QUERY_KEY,
    ['deliveries', key, page],
    (api, signal) => listDeliveries(api, { status: applied.status || undefined, channel: applied.channel || undefined, from: applied.from, to: applied.to, page }, signal),
    notificationsFailure,
    { paged: true },
  );

  const apply = (event: FormEvent) => {
    event.preventDefault();
    const wrong = Boolean(values.from && values.to && values.to < values.from);
    setDateError(wrong ? 'La fecha final no puede ser anterior a la inicial.' : undefined);
    if (wrong) return;
    const next = new URLSearchParams();
    for (const [name, value] of [['estado', values.status], ['canal', values.channel], ['desde', values.from], ['hasta', values.to]]) if (value) next.set(name, value);
    setParams(next);
  };
  const clear = () => {
    setDateError(undefined);
    setDraft({ key, values: { status: '', channel: '', from: '', to: '' } });
    setParams({});
  };

  return (
    <InventoryFrame
      title={TITLE_DELIVERIES}
      back={{ to: STAFF_INBOX_PATH, label: 'Volver a las notificaciones' }}
      note="Cada mensaje que salió por correo o Telegram, sin su texto ni la dirección. Las fechas son hora de Ecuador."
      status={frame.loading ? 'Cargando los envíos…' : data ? shownText(data, 'envío', 'envíos') : ''}
      {...frame}
    >
      <form className="inv-filters" aria-label="Filtros" noValidate onSubmit={apply}>
        <OptionSelect label="Estado" all="Todos" value={values.status} options={STATUS_OPTIONS} onChange={(status) => edit({ status })} />
        <OptionSelect label="Canal" all="Todos" value={values.channel} options={CHANNEL_OPTIONS} onChange={(channel) => edit({ channel })} />
        <TextInput label="Desde" type="date" value={values.from} error={dateError} onChange={(event) => edit({ from: event.target.value })} />
        <TextInput label="Hasta" type="date" value={values.to} onChange={(event) => edit({ to: event.target.value })} />
        <div className="inv-filters__actions">
          <Button type="submit">Filtrar</Button>
          <Button variant="secondary" onClick={clear}>
            Limpiar
          </Button>
        </div>
      </form>

      {failure && <ReadError failure={failure} title="No pudimos cargar los envíos" path={DELIVERIES_PATH} onRetry={retry} />}
      {data?.items.length === 0 && <EmptyState title="No hay envíos" description="Ningún envío coincide con los filtros elegidos." />}
      {data && data.items.length > 0 && (
        <>
          <ul className="inv-history" aria-label="Envíos">
            {data.items.map((delivery) => (
              <DeliveryEntry key={delivery.id} delivery={delivery} />
            ))}
          </ul>
          <Pager page={data.page} totalPages={data.totalPages} busy={busy} onPage={(next) => setParams(withPage(params, next))} />
        </>
      )}
    </InventoryFrame>
  );
}
