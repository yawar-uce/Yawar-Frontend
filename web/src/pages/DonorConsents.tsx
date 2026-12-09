import { useQuery, useQueryClient } from '@tanstack/react-query';
import { changeMyConsent, getMyDonorProfile, type Consent } from '@yawar/shared';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useApi } from '../api/context';
import { useAuth } from '../auth/context';
import {
  consentErrorMessage,
  isTransient,
  needsNewSignIn,
  profileErrorMessage,
  statusOf,
} from './donorMessages';

const dateFormat = new Intl.DateTimeFormat('es-EC', { dateStyle: 'long' });

const GRANTED_MESSAGE = 'Aceptaste recibir mensajes de campañas.';
const REVOKED_MESSAGE = 'Ya no recibirás mensajes de campañas.';

function consentDetail(consent: Consent | undefined): string | null {
  if (!consent) return null;
  return `Política ${consent.policyVersion}, aceptado el ${dateFormat.format(new Date(consent.grantedAt))}.`;
}

export function DonorConsents() {
  const api = useApi();
  const { login } = useAuth();
  const queryClient = useQueryClient();
  const heading = useRef<HTMLHeadingElement>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [failedStatus, setFailedStatus] = useState<number | null>(null);
  const { data, error, refetch } = useQuery({
    queryKey: ['donors', 'me'],
    queryFn: () => getMyDonorProfile(api),
    retry: (failures, failure) => failures < 1 && isTransient(statusOf(failure)),
  });

  useEffect(() => {
    heading.current?.focus();
  }, []);

  const consents = data?.data.consents ?? [];
  const dataProcessing = consents.find((consent) => consent.purpose === 'DATA_PROCESSING');
  const communications = consents.find((consent) => consent.purpose === 'COMMUNICATIONS');

  /** Asks the server for the new state and shows what it answers, never what was asked. */
  async function toggle() {
    if (saving) return;
    setSaving(true);
    setMessage('');
    setFailedStatus(null);
    try {
      const saved = await changeMyConsent(api, 'COMMUNICATIONS', !communications);
      // The answer carries the new ETag, which the profile edit form needs.
      queryClient.setQueryData(['donors', 'me'], saved);
      const active = saved.data.consents.some((consent) => consent.purpose === 'COMMUNICATIONS');
      setMessage(active ? GRANTED_MESSAGE : REVOKED_MESSAGE);
    } catch (failure) {
      setFailedStatus(failure instanceof Error ? statusOf(failure) : 0);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <h1 ref={heading} tabIndex={-1}>
        Mis consentimientos
      </h1>
      <p>
        <Link to="/donor/profile">Volver a mi perfil</Link>
      </p>

      {!data && !error && <p role="status">Cargando tus consentimientos…</p>}

      {!data && error && (
        <div role="alert">
          <p>{profileErrorMessage(statusOf(error))}</p>
          {needsNewSignIn(statusOf(error)) && (
            <button type="button" onClick={() => void login('/donor/consents')}>
              Ingresar de nuevo
            </button>
          )}
          {isTransient(statusOf(error)) && (
            <button type="button" onClick={() => void refetch()}>
              Reintentar
            </button>
          )}
        </div>
      )}

      {data && (
        <>
          <div role="status">{message && <p>{message}</p>}</div>
          {failedStatus !== null && (
            <div role="alert">
              <p>{consentErrorMessage(failedStatus)}</p>
              {needsNewSignIn(failedStatus) && (
                <button type="button" onClick={() => void login('/donor/consents')}>
                  Ingresar de nuevo
                </button>
              )}
            </div>
          )}

          <section aria-labelledby="data-processing-heading">
            <h2 id="data-processing-heading">Tratamiento de datos personales</h2>
            <p>
              Activo. Lo necesitamos para guardar tu perfil y gestionar tus donaciones. No se puede
              retirar desde aquí: retirarlo significa eliminar tu cuenta.{' '}
              <Link to="/donor/delete-account">Eliminar mi cuenta</Link>
            </p>
            {consentDetail(dataProcessing) && <p className="meta">{consentDetail(dataProcessing)}</p>}
          </section>

          <section aria-labelledby="communications-heading">
            <h2 id="communications-heading">Comunicaciones y campañas</h2>
            <p>
              Mensajes de campañas de donación por tu canal preferido. Es opcional y empieza
              desactivado; puedes cambiarlo cuando quieras.
            </p>
            <div className="check">
              <input
                id="consent-communications"
                type="checkbox"
                checked={communications !== undefined}
                disabled={saving}
                onChange={() => void toggle()}
              />
              <label htmlFor="consent-communications">Quiero recibir mensajes de campañas</label>
            </div>
            {consentDetail(communications) && <p className="meta">{consentDetail(communications)}</p>}
          </section>
        </>
      )}
    </>
  );
}
