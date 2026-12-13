import { useQuery } from '@tanstack/react-query';
import { formatLocalDate, getMyDonorProfile, type Consent } from '@yawar/shared';
import { useState } from 'react';
import { useApi } from '../api/context';
import { useAuth } from '../auth/context';
import { Alert, Button, ButtonLink, Card, EmptyState, ErrorState, LoadingState } from '../ui';
import { DASHBOARD_CARDS, DASHBOARD_TITLES } from './dashboard/dashboardConfig';
import { CardGrid, DashboardPage } from './dashboard/RoleDashboard';
import { donorFailureOf, isTransient, needsNewSignIn, profileErrorMessage, statusOf } from './donorMessages';
import { READ_RETRY } from './readRetry';

const PURPOSES: Record<Consent['purpose'], string> = {
  DATA_PROCESSING: 'Tratamiento de datos personales',
  COMMUNICATIONS: 'Comunicaciones y campañas',
};

const dateFormat = new Intl.DateTimeFormat('es-EC', { dateStyle: 'long' });

/** The donor's dashboard: what they can do, plus the consents they gave. The profile is read once for both. */
export function DonorHome() {
  const api = useApi();
  const { login } = useAuth();
  const { data, error, refetch } = useQuery({
    queryKey: ['donors', 'me'],
    queryFn: () => getMyDonorProfile(api),
    ...READ_RETRY,
  });
  // "Más tarde" lasts until the page is left; nothing is written to the browser.
  const [noticeDismissed, setNoticeDismissed] = useState(false);

  return (
    <DashboardPage title={DASHBOARD_TITLES.donor}>
      {!data && !error && <LoadingState label="Cargando tu perfil…" />}

      {!data && error && (
        <div className="dash__state">
          <ErrorState
            title="No pudimos cargar tu perfil"
            detail={profileErrorMessage(donorFailureOf(error))}
            onRetry={isTransient(statusOf(error)) ? () => void refetch() : undefined}
          />
          {needsNewSignIn(statusOf(error)) && <Button onClick={() => void login('/donor')}>Ingresar de nuevo</Button>}
        </div>
      )}

      {data && (
        <>
          {data.dataAgeSeconds !== undefined && (
            <p className="dash__freshness" role="status">
              Actualizado hace {data.dataAgeSeconds} s.
            </p>
          )}
          {!data.data.profileComplete && !noticeDismissed && (
            // A persistent notice with three controls, not a status change: static, so it is not announced as a live region.
            <Alert live={false} title="Tu perfil está incompleto">
              <p className="dash-notice__text">
                No es obligatorio para continuar: solo se necesita para registrar una donación.
              </p>
              <div className="dash__actions">
                <ButtonLink to="/donor/profile/edit">Completar ahora</ButtonLink>
                <ButtonLink variant="secondary" to="/donor/profile">
                  Ver mi perfil
                </ButtonLink>
                <Button variant="secondary" onClick={() => setNoticeDismissed(true)}>
                  Más tarde
                </Button>
              </div>
            </Alert>
          )}

          {data.data.nextEligibleDate && (
            // The minimum interval between donations is running (RN-01): said here, so the donor does not learn it from a refused booking.
            <p className="donor-note">Podrás donar de nuevo desde el {formatLocalDate(data.data.nextEligibleDate)}.</p>
          )}

          <CardGrid cards={DASHBOARD_CARDS.donor} />

          <Card as="section" heading="Consentimientos activos">
            {data.data.consents.length === 0 ? (
              <EmptyState
                title="No tienes consentimientos activos"
                description="Aquí verás lo que aceptes cuando lo hagas."
              />
            ) : (
              <ul className="dash-consents">
                {data.data.consents.map((consent) => (
                  <li key={consent.purpose}>
                    <strong>{PURPOSES[consent.purpose] ?? consent.purpose}</strong>
                    <span className="visually-hidden">: </span>
                    <span className="meta">
                      política {consent.policyVersion}, aceptado el {dateFormat.format(new Date(consent.grantedAt))}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </DashboardPage>
  );
}
