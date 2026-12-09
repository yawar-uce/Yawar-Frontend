import { useQuery } from '@tanstack/react-query';
import { getMyDonorProfile, type DonorResponse } from '@yawar/shared';
import { useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router';
import { useApi } from '../api/context';
import { useAuth } from '../auth/context';
import { isTransient, needsNewSignIn, profileErrorMessage, statusOf } from './donorMessages';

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

  useEffect(() => {
    heading.current?.focus();
  }, []);

  const profile = data?.data;
  const missing = profile ? missingLabels(profile.missingFields) : [];

  return (
    <>
      <h1 ref={heading} tabIndex={-1}>
        Mi perfil
      </h1>
      <p>
        <Link to="/donor">Volver al portal del donante</Link>
      </p>

      {saved && <p role="status">Cambios guardados.</p>}

      {!data && !error && <p role="status">Cargando tu perfil…</p>}

      {!data && error && (
        <div role="alert">
          <p>{profileErrorMessage(statusOf(error))}</p>
          {needsNewSignIn(statusOf(error)) && (
            <button type="button" onClick={() => void login('/donor/profile')}>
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

      {data && profile && (
        <>
          {data.dataAgeSeconds !== undefined && (
            <p className="freshness" role="status">
              Actualizado hace {data.dataAgeSeconds} s.
            </p>
          )}
          {!profile.profileComplete && (
            <p className="notice">
              Tu perfil está incompleto
              {missing.length > 0 && <>: falta {missing.join(' y ')}</>}. Solo se necesita para
              registrar una donación; puedes seguir usando Yawar sin completarlo.
            </p>
          )}
          <h2>Mis datos</h2>
          <p>
            <Link className="button" to="/donor/profile/edit">
              Editar mis datos
            </Link>
            {' '}
            <Link className="button secondary" to="/donor/consents">
              Mis consentimientos
            </Link>
            {' '}
            <Link className="button secondary" to="/donor/export">
              Descargar mis datos
            </Link>
          </p>
          <p className="danger-zone">
            <Link to="/donor/delete-account">Eliminar mi cuenta</Link>
          </p>
          <dl className="profile">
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
              <dt>Tipo de sangre</dt>
              <dd>
                {profile.bloodType
                  ? `${profile.bloodType} (${profile.bloodTypeConfirmed ? 'confirmado por el personal' : 'declarado, sin confirmar'})`
                  : EMPTY}
              </dd>
            </div>
          </dl>
        </>
      )}
    </>
  );
}
