import { UNSUBSCRIBE_CODE_MAX, unsubscribeFromCampaigns } from '@yawar/shared/notifications';
import { notificationsFailure, type NotificationsFailure } from '@yawar/shared/notificationsFailure';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useApi } from '../api/context';
import { Alert, Button } from '../ui';
import './donor.css';
import { CHANNELS_PATH } from './notifications/notificationsText';
import { useRetryWait } from './useRetryWait';

const STILL = 'Los avisos de tus citas seguirán llegando.';

/**
 * `/unsubscribe#<code>`: the link at the foot of a campaign invitation. Public: it needs no session and never starts a sign-in.
 *
 * The code travels after the «#», which browsers do not send to any server. It is read once, taken out of the address at once
 * (replacing the history entry, so «back» does not bring it back) and kept only in the memory of this page: never in the
 * storage of the browser, in a cookie or in the console. Opening the link asks nothing: mail scanners and previews open links
 * too, so only the button unsubscribes. The service answers the same to a good, a used, an expired and a made-up code, and so does
 * the page: it never says whether a code belongs to somebody.
 */
export function Unsubscribe() {
  const api = useApi();
  const location = useLocation();
  const navigate = useNavigate();
  const [code, setCode] = useState(() => location.hash.slice(1));
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<NotificationsFailure>();
  const sending = useRef(false);
  const wait = useRetryWait(failure);

  useEffect(() => {
    if (location.hash) void navigate({ pathname: location.pathname, search: location.search }, { replace: true });
  }, [location, navigate]);

  const send = async () => {
    if (sending.current) return;
    sending.current = true;
    setPending(true);
    setFailure(undefined);
    try {
      await unsubscribeFromCampaigns(api, code);
      setDone(true);
      // Used: nothing keeps it any longer.
      setCode('');
    } catch (error) {
      setFailure(notificationsFailure(error, { write: true }));
    } finally {
      sending.current = false;
      setPending(false);
    }
  };

  const usable = code.length >= 1 && code.length <= UNSUBSCRIBE_CODE_MAX && failure?.kind !== 'invalid-request';

  return (
    <>
      <h1>Invitaciones a donar</h1>
      {done ? (
        <>
          <Alert tone="success" title="Listo. No te enviaremos más invitaciones a donar.">
            <p>{STILL}</p>
          </Alert>
          <p>Si cambias de opinión, ingresa a Yawar y enciende «Recibir invitaciones a donar» en «Canal de los avisos».</p>
        </>
      ) : usable ? (
        <>
          <p>Si confirmas, dejaremos de enviarte invitaciones a donar.</p>
          <p>{STILL}</p>
          {failure &&
            (failure.kind === 'rate-limited' ? (
              <Alert tone="danger" title="Demasiados intentos en poco tiempo.">
                <p>Espera un momento y vuelve a intentarlo.</p>
              </Alert>
            ) : (
              <Alert tone="danger" title="No pudimos confirmar tu pedido.">
                <p>Inténtalo de nuevo: repetirlo no causa ningún problema.</p>
              </Alert>
            ))}
          <div className="donor-actions">
            <Button loading={pending} disabled={wait > 0} onClick={() => void send()}>
              {wait > 0 ? `Podrás intentarlo en ${wait} s` : 'No recibir más invitaciones'}
            </Button>
          </div>
        </>
      ) : (
        <>
          <Alert tone="warning" live={false} title="Este enlace está incompleto">
            <p>No pudimos leer el código del enlace. Ábrelo de nuevo desde el mensaje que recibiste.</p>
          </Alert>
          <p>Puedes hacerlo desde la app: ingresa a Yawar, abre «Notificaciones», luego «Canal de los avisos» y apaga «Recibir invitaciones a donar».</p>
          <Link to={CHANNELS_PATH}>Ir a «Canal de los avisos»</Link>
        </>
      )}
    </>
  );
}
