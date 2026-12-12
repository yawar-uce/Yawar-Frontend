import { useQuery } from '@tanstack/react-query';
import { getMyDonorProfile, type DonorResponse } from '@yawar/shared';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { useApi } from '../api/context';
import { useAuth } from '../auth/context';
import { Alert, Button, ButtonLink, Card, ErrorState, LoadingState } from '../ui';
import { donorFailureOf, isTransient, needsNewSignIn, profileErrorMessage, statusOf } from './donorMessages';
import { preferredPointText, PREFERRED_POINT_LABEL } from './preferredPointView';
import { useSavedPoint } from './usePointCatalog';
import './donor.css';

const EMPTY = 'Sin registrar';

const dateFormat = new Intl.DateTimeFormat('es-EC', { dateStyle: 'long', timeZone: 'UTC' });

const SEX: Record<NonNullable<DonorResponse['sex']>, string> = {
  FEMALE: 'Femenino',
  MALE: 'Masculino',
};

const CHANNEL: Record<NonNullable<DonorResponse['preferredChannel']>, string> = {
  TELEGRAM: 'Telegram',
  EMAIL: 'Correo electrónico',
  PUSH: 'Notificaciones en la app',
};

const MISSING: Record<string, string> = {
  birthDate: 'fecha de nacimiento',
  sex: 'sexo',
};

/** Labels of the mandatory fields still empty; fields this screen does not know are left out. */
export function missingLabels(fields: readonly string[]): string[] {
  return fields.flatMap((field) => (field in MISSING ? [MISSING[field]] : []));
}

function formatDate(value: string | null): string {
  if (!value) return EMPTY;
  // A plain date (yyyy-mm-dd) is read as UTC midnight, so it never shifts a day.
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? EMPTY : dateFormat.format(date);
}

export function DonorProfile() {
  const api = useApi();
  const { login } = useAuth();
  const heading = useRef<HTMLHeadingElement>(null);
  // Set by the edit form after a successful save; router state, nothing is written to the browser.
  const saved = (useLocation().state as { saved?: boolean } | null)?.saved === true;
  const { data, error, refetch } = useQuery({
    queryKey: ['donors', 'me'],
    queryFn: () => getMyDonorProfile(api),
    retry: (failures, failure) => failures < 1 && isTransient(statusOf(failure)),
  });

  const [announced, setAnnounced] = useState(false);

  useEffect(() => {
    heading.current?.focus();
  }, []);

  // Fill the (already mounted) status region a moment later: a region that appears with its text is not announced.
  useEffect(() => {
    if (!saved) return undefined;
    const timer = setTimeout(() => setAnnounced(true), 100);
    return () => clearTimeout(timer);
  }, [saved]);

  const profile = data?.data;
  const missing = profile ? missingLabels(profile.missingFields) : [];
  // The profile holds the id only: the name comes from one read of that point, made only when there is a point to name.
  const savedPointId = profile?.preferredPointId ?? null;
  const savedPoint = useSavedPoint(savedPointId);
  const point = preferredPointText(
    { status: savedPoint.status, point: savedPoint.data?.data, failure: savedPoint.error ? statusOf(savedPoint.error) : undefined },
    savedPointId,
  );

  return (
    <div className="donor-page">
      <h1 ref={heading} tabIndex={-1}>
        Mi perfil
      </h1>
      <p>
        <Link to="/donor">Volver al portal del donante</Link>
      </p>

      {/* The region is mounted empty and filled after the first render, so screen readers announce the message. */}
      <div role="status">
        {announced && (
          <Alert tone="success" live={false}>
            Cambios guardados.
          </Alert>
        )}
      </div>

      {!data && !error && <LoadingState label="Cargando tu perfil…" />}

      {!data && error && (
        <div className="donor-state">
          <ErrorState
            title="No pudimos cargar tu perfil"
            detail={profileErrorMessage(donorFailureOf(error))}
            onRetry={isTransient(statusOf(error)) ? () => void refetch() : undefined}
          />
          {needsNewSignIn(statusOf(error)) && (
            <Button onClick={() => void login('/donor/profile')}>Ingresar de nuevo</Button>
          )}
        </div>
      )}

      {data && profile && (
        <>
          {data.dataAgeSeconds !== undefined && (
            <p className="donor-freshness" role="status">
              Actualizado hace {data.dataAgeSeconds} s.
            </p>
          )}
          {!profile.profileComplete && (
            // Already on the page when it loads and not blocking: a static notice, not a live region.
            <Alert live={false}>
              <p>
                Tu perfil está incompleto
                {missing.length > 0 && <>: falta {missing.join(' y ')}</>}. Solo se necesita para
                registrar una donación; puedes seguir usando Yawar sin completarlo.
              </p>
            </Alert>
          )}
          <Card
            as="section"
            heading="Mis datos"
            footer={
              <div className="donor-actions">
                <ButtonLink to="/donor/profile/edit">Editar mis datos</ButtonLink>
                <ButtonLink variant="secondary" to="/donor/consents">
                  Mis consentimientos
                </ButtonLink>
                <ButtonLink variant="secondary" to="/donor/export">
                  Descargar mis datos
                </ButtonLink>
              </div>
            }
          >
            <dl className="donor-dl">
              <div>
                <dt>Fecha de nacimiento</dt>
                <dd>{formatDate(profile.birthDate)}</dd>
              </div>
              <div>
                <dt>Sexo</dt>
                <dd>{profile.sex ? SEX[profile.sex] : EMPTY}</dd>
              </div>
              <div>
                <dt>Peso</dt>
                <dd>{profile.weightKg === null ? EMPTY : `${profile.weightKg} kg`}</dd>
              </div>
              <div>
                <dt>Teléfono</dt>
                <dd>{profile.phone ?? EMPTY}</dd>
              </div>
              <div>
                <dt>Usuario de Telegram</dt>
                <dd>{profile.telegramUsername ? `@${profile.telegramUsername}` : EMPTY}</dd>
              </div>
              <div>
                <dt>Canal preferido</dt>
                <dd>{profile.preferredChannel ? CHANNEL[profile.preferredChannel] : EMPTY}</dd>
              </div>
              <div>
                <dt>{PREFERRED_POINT_LABEL}</dt>
                <dd>
                  {point.text}
                  {point.address && <span className="donor-dl__detail">{point.address}</span>}
                </dd>
              </div>
              <div>
                <dt>Tipo de sangre</dt>
                <dd>
                  {profile.bloodType
                    ? `${profile.bloodType} (${profile.bloodTypeConfirmed ? 'confirmado por el personal' : 'declarado, sin confirmar'})`
                    : EMPTY}
                </dd>
              </div>
            </dl>
          </Card>
          <p>
            <ButtonLink variant="danger" to="/donor/delete-account">
              Eliminar mi cuenta
            </ButtonLink>
          </p>
        </>
      )}
    </div>
  );
}
