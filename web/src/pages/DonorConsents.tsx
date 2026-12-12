import { useQuery, useQueryClient } from '@tanstack/react-query';
import { changeMyConsent, getMyDonorProfile, type Consent } from '@yawar/shared';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useApi } from '../api/context';
import { useAuth } from '../auth/context';
import { Alert, Button, Card, ErrorState, LoadingState } from '../ui';
import {
  consentErrorMessage,
  type DonorFailure,
  donorFailureOf,
  isTransient,
  needsNewSignIn,
  profileErrorMessage,
  statusOf,
} from './donorMessages';
import './donor.css';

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
  const [changeFailure, setChangeFailure] = useState<DonorFailure | null>(null);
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
    setChangeFailure(null);
    try {
      const saved = await changeMyConsent(api, 'COMMUNICATIONS', !communications);
      // The answer carries the new ETag, which the profile edit form needs.
      queryClient.setQueryData(['donors', 'me'], saved);
      const active = saved.data.consents.some((consent) => consent.purpose === 'COMMUNICATIONS');
      setMessage(active ? GRANTED_MESSAGE : REVOKED_MESSAGE);
    } catch (failure) {
      setChangeFailure(donorFailureOf(failure));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="donor-page">
      <h1 ref={heading} tabIndex={-1}>
        Mis consentimientos
      </h1>
      <p>
        <Link to="/donor/profile">Volver a mi perfil</Link>
      </p>

      {!data && !error && <LoadingState label="Cargando tus consentimientos…" />}

      {!data && error && (
        <div className="donor-state">
          <ErrorState
            detail={profileErrorMessage(donorFailureOf(error))}
            onRetry={isTransient(statusOf(error)) ? () => void refetch() : undefined}
          />
          {needsNewSignIn(statusOf(error)) && (
            <Button onClick={() => void login('/donor/consents')}>Ingresar de nuevo</Button>
          )}
        </div>
      )}

      {data && (
        <>
          {/* The live region stays on the page; the message is put inside it, so it is announced. */}
          <div className="donor-live" role="status">
            {message && (
              <Alert tone="success" live={false}>
                <p>{message}</p>
              </Alert>
            )}
          </div>
          {changeFailure !== null && (
            <Alert tone="danger">
              <p>{consentErrorMessage(changeFailure)}</p>
              {needsNewSignIn(changeFailure.status) && (
                <Button variant="secondary" onClick={() => void login('/donor/consents')}>
                  Ingresar de nuevo
                </Button>
              )}
            </Alert>
          )}

          <Card as="section" heading="Tratamiento de datos personales">
            <div className="donor-stack">
              <p>
                Activo. Lo necesitamos para guardar tu perfil y gestionar tus donaciones. No se puede
                retirar desde aquí: retirarlo significa eliminar tu cuenta.{' '}
                <Link to="/donor/delete-account">Eliminar mi cuenta</Link>
              </p>
              {consentDetail(dataProcessing) && <p className="donor-detail">{consentDetail(dataProcessing)}</p>}
            </div>
          </Card>

          <Card as="section" heading="Comunicaciones y campañas">
            <div className="donor-stack">
              <p>
                Mensajes de campañas de donación por tu canal preferido. Es opcional y empieza
                desactivado; puedes cambiarlo cuando quieras.
              </p>
              <div className="choice choice--check">
                <input
                  className="choice__input"
                  id="consent-communications"
                  type="checkbox"
                  checked={communications !== undefined}
                  disabled={saving}
                  onChange={() => void toggle()}
                />
                <label className="choice__label" htmlFor="consent-communications">
                  Quiero recibir mensajes de campañas
                </label>
              </div>
              {consentDetail(communications) && <p className="donor-detail">{consentDetail(communications)}</p>}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
