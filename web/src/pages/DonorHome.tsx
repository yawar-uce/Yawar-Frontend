import { useQuery } from '@tanstack/react-query';
import { getMyDonorProfile, type Consent } from '@yawar/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { useApi } from '../api/context';
import { useAuth } from '../auth/context';
import { isTransient, needsNewSignIn, profileErrorMessage, statusOf } from './donorMessages';

const PURPOSES: Record<Consent['purpose'], string> = {
  DATA_PROCESSING: 'Tratamiento de datos personales',
  COMMUNICATIONS: 'Comunicaciones y campañas',
};

const dateFormat = new Intl.DateTimeFormat('es-EC', { dateStyle: 'long' });

export function DonorHome() {
  const api = useApi();
  const { state, login } = useAuth();
  const { data, error, refetch } = useQuery({
    queryKey: ['donors', 'me'],
    queryFn: () => getMyDonorProfile(api),
    retry: (failures, failure) => failures < 1 && isTransient(statusOf(failure)),
  });
  // "Más tarde" lasts until the page is left; nothing is written to the browser.
  const [noticeDismissed, setNoticeDismissed] = useState(false);
  const name = state.status === 'authenticated' ? state.session.name : '';

  return (
    <>
      <h1>Portal del donante</h1>
      {name && <p className="greeting">Hola, {name}.</p>}

      {!data && !error && <p role="status">Cargando tu perfil…</p>}

      {!data && error && (
        <div role="alert">
          <p>{profileErrorMessage(statusOf(error))}</p>
          {needsNewSignIn(statusOf(error)) && (
            <button type="button" onClick={() => void login('/donor')}>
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
          {data.dataAgeSeconds !== undefined && (
            <p className="freshness" role="status">
              Actualizado hace {data.dataAgeSeconds} s.
            </p>
          )}
          {!data.data.profileComplete && !noticeDismissed && (
            <div className="notice">
              <p>
                Tu perfil está incompleto. No es obligatorio para continuar: solo se necesita para
                registrar una donación.
              </p>
              <p className="actions">
                <Link className="button" to="/donor/profile/edit">
                  Completar ahora
                </Link>{' '}
                <Link className="button secondary" to="/donor/profile">
                  Ver mi perfil
                </Link>{' '}
                <button type="button" className="secondary" onClick={() => setNoticeDismissed(true)}>
                  Más tarde
                </button>
              </p>
            </div>
          )}
          <p>
            <Link to="/donor/profile">Mi perfil</Link> ·{' '}
            <Link to="/donor/consents">Mis consentimientos</Link> ·{' '}
            <Link to="/donor/export">Descargar mis datos</Link>
          </p>
          <h2>Consentimientos activos</h2>
          <ul className="consents">
            {data.data.consents.map((consent) => (
              <li key={consent.purpose}>
                <strong>{PURPOSES[consent.purpose] ?? consent.purpose}</strong>
                <span className="visually-hidden">: </span>
                <span className="meta">
                  política {consent.policyVersion}, aceptado el{' '}
                  {dateFormat.format(new Date(consent.grantedAt))}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
