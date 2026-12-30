import { useQuery } from '@tanstack/react-query';
import { getMyDonorProfile } from '@yawar/shared';
import { createTelegramLink, deleteTelegramLink, getSettings, updateSettings, type Channel, type NotificationSettings, type TelegramLink } from '@yawar/shared/notifications';
import { notificationsFailure } from '@yawar/shared/notificationsFailure';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useApi } from '../api/context';
import { Alert, Button, Card } from '../ui';
import { ReadError, WriteError } from './notifications/Failures';
import { CHANNELS_PATH, DONOR_INBOX_PATH, NOTIFICATIONS_QUERY_KEY, TITLE_CHANNELS } from './notifications/notificationsText';
import { linkedText, TelegramLinkBox } from './notifications/TelegramLinkBox';
import { PageFrame } from './PageFrame';
import { READ_RETRY } from './readRetry';
import { useAction } from './useAction';
import { useRead } from './useRead';

const NOT_LINKED = 'Vincula primero tu cuenta de Telegram.';
const INVITATIONS_ON = 'Volverás a recibir invitaciones a donar.';
const INVITATIONS_OFF = 'Ya no recibirás invitaciones a donar. Los avisos de tus citas siguen llegando.';
const writeFailure = (error: unknown) => notificationsFailure(error, { write: true });

function nowText({ effectiveChannel, email }: NotificationSettings): string {
  if (effectiveChannel === 'TELEGRAM') return 'Ahora te escribimos por Telegram.';
  if (effectiveChannel === 'EMAIL') return `Ahora te escribimos por correo electrónico${email ? ` (${email})` : ''}.`;
  return 'Por ahora solo verás los mensajes aquí: no tenemos un correo verificado ni un Telegram vinculado.';
}

const Consent = ({ name, given }: { name: string; given: boolean }) => (
  <li>
    <strong>{name}</strong>: {given ? 'Los recibes.' : 'No los recibes.'}
  </li>
);

/**
 * «Canal de los avisos» (GET and PUT /notifications/settings): by where the donor is written to, the connection with Telegram and
 * which messages depend on a consent. The service has the last word: what is on screen is what it answers, and a change over an
 * older version (412) reads it again. Nothing polls: coming back from Telegram gives the window the focus, and that reads.
 *
 * «Invitaciones a donar» is a switch of its own: it is not a consent and it does not touch the messages of the appointments. It
 * saves at once, with the channel the service has (never the one chosen and not saved). A service that does not send the value
 * yet gets no switch: nothing is assumed.
 */
export function DonorChannels() {
  const api = useApi();
  const { response, data, failure, retry, frame } = useRead(NOTIFICATIONS_QUERY_KEY, ['settings'], (client, signal) => getSettings(client, signal), notificationsFailure, {
    // Coming back from Telegram a few seconds later has to read them again.
    staleTime: 0,
  });
  // Only to start from what the donor said there; without it the screen works the same.
  const profile = useQuery({ queryKey: ['donors', 'me'], queryFn: () => getMyDonorProfile(api), ...READ_RETRY });
  const [choice, setChoice] = useState<Channel>();
  const [notLinked, setNotLinked] = useState(false);
  const [done, setDone] = useState('');
  const save = useAction<NotificationSettings>(writeFailure);
  const connect = useAction<TelegramLink>(writeFailure);
  const disconnect = useAction<boolean>(writeFailure);
  const invite = useAction<NotificationSettings>(writeFailure);

  const linked = data?.telegram.linked === true;
  const preferred = profile.data?.data.preferredChannel;
  // The service does not know the profile: until Telegram is connected, the choice made there is the starting point.
  const suggested = preferred === 'TELEGRAM' && data?.channel === 'EMAIL' && data.telegram.available && !linked;
  const stored = suggested || data?.channel === 'TELEGRAM' ? 'TELEGRAM' : 'EMAIL';
  const chosen = choice ?? stored;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setDone('');
    setNotLinked(chosen === 'TELEGRAM' && !linked);
    if (!response || (chosen === 'TELEGRAM' && !linked)) return;
    const saved = await save.run(async (client) => (await updateSettings(client, chosen, response)).data);
    if (saved) setDone(`Guardado. ${nowText(saved)}`);
    setChoice(undefined);
    await frame.onRefresh();
  };
  const unlink = async () => {
    setDone('');
    if (!(await disconnect.run(async (client) => Boolean(await deleteTelegramLink(client))))) return;
    connect.reset();
    setChoice(undefined);
    setDone('Telegram quedó desvinculado.');
    await frame.onRefresh();
  };
  const toggleInvitations = async () => {
    if (!response || response.data.campaignInvitations === undefined) return;
    setDone('');
    const campaignInvitations = !response.data.campaignInvitations;
    const saved = await invite.run(async (client) => (await updateSettings(client, response.data.channel, response, { campaignInvitations })).data);
    if (saved) setDone(campaignInvitations ? INVITATIONS_ON : INVITATIONS_OFF);
    await frame.onRefresh();
  };
  const ask = () => {
    setNotLinked(false);
    void connect.run(async (client) => (await createTelegramLink(client)).data);
  };

  const link = connect.result;
  const safe = link?.url.startsWith('https://t.me/');
  const options: ReadonlyArray<readonly [Channel, string]> = [
    ['EMAIL', 'Correo electrónico'],
    ['TELEGRAM', 'Telegram'],
  ];

  return (
    <PageFrame
      title={TITLE_CHANNELS}
      back={{ to: DONOR_INBOX_PATH, label: 'Volver a las notificaciones' }}
      note="Todos los mensajes quedan también en tus notificaciones."
      status={frame.loading ? 'Cargando tu canal…' : done}
      {...frame}
    >
      {failure && <ReadError failure={failure} title="No pudimos cargar tu canal" path={CHANNELS_PATH} onRetry={retry} />}
      {data && (
        <>
          <Card as="section" heading="Por dónde te escribimos">
            <p>{nowText(data)}</p>
            {(data.channel === 'PUSH' || preferred === 'PUSH') && (
              <Alert tone="info" live={false}>
                Los avisos en el teléfono todavía no existen: por ahora te llegarán por correo.
              </Alert>
            )}
            {suggested && <p>En tu perfil elegiste Telegram. Vincúlalo más abajo para recibirlos por ahí.</p>}
            <form className="donor-form" onSubmit={(event) => void submit(event)}>
              <fieldset>
                <legend className="ui-field__label">Canal</legend>
                {options.map(([value, label]) => (
                  <div className="choice" key={value}>
                    <input
                      className="choice__input"
                      id={`canal-${value}`}
                      type="radio"
                      name="canal"
                      checked={chosen === value}
                      disabled={value === 'TELEGRAM' && !data.telegram.available}
                      onChange={() => setChoice(value)}
                    />
                    <label className="choice__label" htmlFor={`canal-${value}`}>
                      {label}
                    </label>
                  </div>
                ))}
              </fieldset>
              {notLinked && !linked && <Alert tone="danger">{NOT_LINKED}</Alert>}
              {save.failure && <WriteError failure={save.failure} path={CHANNELS_PATH} />}
              <Button type="submit" loading={save.busy}>
                Guardar canal
              </Button>
            </form>
          </Card>

          <Card as="section" heading="Tu Telegram">
            {!data.telegram.available ? (
              <p>Por ahora solo podemos escribirte por correo.</p>
            ) : linked ? (
              <>
                <p>{linkedText(data.telegram.linkedAt)}</p>
                <Button variant="secondary" loading={disconnect.busy} onClick={() => void unlink()}>
                  Desvincular Telegram
                </Button>
              </>
            ) : link && safe ? (
              <TelegramLinkBox link={link} busy={connect.busy} onRenew={ask} />
            ) : (
              <>
                <p>Vincúlalo para recibir los mensajes en un chat con el bot de Yawar.</p>
                <Button variant="secondary" loading={connect.busy} onClick={ask}>
                  Vincular Telegram
                </Button>
              </>
            )}
            {link && !safe && <Alert tone="danger">No pudimos preparar el enlace. Inténtalo de nuevo más tarde.</Alert>}
            {(connect.failure ?? disconnect.failure) && <WriteError failure={(connect.failure ?? disconnect.failure)!} path={CHANNELS_PATH} />}
          </Card>

          {data.campaignInvitations !== undefined && (
            <Card as="section" heading="Invitaciones a donar">
              <p>Te escribimos cuando hace falta sangre de tu tipo. Si las apagas, seguirás recibiendo los avisos de tus citas.</p>
              <div className="choice">
                <input
                  className="choice__input"
                  id="invitaciones-a-donar"
                  type="checkbox"
                  role="switch"
                  checked={data.campaignInvitations}
                  aria-busy={invite.busy}
                  onChange={() => void toggleInvitations()}
                />
                <label className="choice__label" htmlFor="invitaciones-a-donar">
                  Recibir invitaciones a donar
                </label>
              </div>
              <p className="donor-note">Apagarlas no cambia tus consentimientos.</p>
              {invite.failure && <WriteError failure={invite.failure} path={CHANNELS_PATH} />}
            </Card>
          )}

          <Card as="section" heading="Tus consentimientos">
            <p>Algunos mensajes dependen de lo que aceptaste:</p>
            <ul>
              <Consent name="Mensajes de tus citas" given={data.consents.dataProcessing} />
              <Consent name="«Ya puedes volver a donar»" given={data.consents.communications} />
            </ul>
            <Link to="/donor/consents">Cambiar mis consentimientos</Link>
          </Card>
        </>
      )}
    </PageFrame>
  );
}
