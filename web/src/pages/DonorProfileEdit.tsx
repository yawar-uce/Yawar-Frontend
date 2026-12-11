import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getMyDonorProfile,
  parseProblem,
  requestBloodTypeCorrection,
  updateMyDonorProfile,
  type DonorResponse,
} from '@yawar/shared';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useApi } from '../api/context';
import { useAuth } from '../auth/context';
import { Alert, Button, ButtonLink, Card, ErrorState, Field, LoadingState, Select, TextInput } from '../ui';
import {
  STALE_PROFILE_MESSAGE,
  correctionErrorMessage,
  isTransient,
  needsNewSignIn,
  profileErrorMessage,
  saveErrorMessage,
  statusOf,
} from './donorMessages';
import {
  FIELD_ORDER,
  isoDate,
  toRequest,
  validate,
  valuesFromProfile,
  type FieldName,
  type ProfileFormErrors,
  type ProfileFormValues,
} from './profileForm';
import {
  NO_PREFERENCE,
  POINT_INVALID,
  POINTS_ERROR,
  PREFERRED_POINT_LABEL,
  selectorView,
} from './preferredPointView';
import { usePointCatalog } from './usePointCatalog';
import './donor.css';

// The control id is the field name, so Field derives the error id `<name>-error` that the tests and the focus code use.
const fieldId = (name: FieldName) => name;
const hintId = (name: FieldName) => `${name}-hint`;

/** What the two fields the first donation needs say about themselves: needed to donate, never to save. */
const FIRST_DONATION_HINT = 'Necesario para registrar una donación.';

const SEX_OPTIONS = [
  ['FEMALE', 'Femenino'],
  ['MALE', 'Masculino'],
] as const;

interface EditFormProps {
  profile: DonorResponse;
  etag: string | undefined;
  stale: boolean;
  onStale: () => void;
}

/** One form per version of the profile: a new ETag remounts it with the fresh values. */
function EditForm({ profile, etag, stale, onStale }: EditFormProps) {
  const api = useApi();
  const { login } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [values, setValues] = useState<ProfileFormValues>(() => valuesFromProfile(profile));
  const [errors, setErrors] = useState<ProfileFormErrors>({});
  // The date control: while it holds a partial or impossible entry it reports '' (which must not be saved as "no date") and
  // `validity.badInput`. Chrome fires no input event for a partial entry, so the flag is read here, at submit, not in onChange.
  const birthDateInput = useRef<HTMLInputElement>(null);
  const [failedStatus, setFailedStatus] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  // The list of points is read for the selector only: it never blocks the rest of the form (RN-11).
  const catalog = usePointCatalog();
  const selector = selectorView({ status: catalog.status, catalog: catalog.data }, profile.preferredPointId ?? '');

  function change<K extends FieldName>(name: K, value: ProfileFormValues[K]) {
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setFailedStatus(null);

    const found = validate(values, new Date(), { birthDateBadInput: birthDateInput.current?.validity.badInput ?? false });
    setErrors(found);
    const first = FIELD_ORDER.find((name) => found[name]);
    if (first) {
      document.getElementById(fieldId(first))?.focus();
      return;
    }
    if (!etag) {
      setFailedStatus(0);
      return;
    }

    setSaving(true);
    try {
      const saved = await updateMyDonorProfile(api, toRequest(profile, values), etag);
      queryClient.setQueryData(['donors', 'me'], saved);
      navigate('/donor/profile', { state: { saved: true } });
    } catch (failure) {
      const status = failure instanceof Error ? statusOf(failure) : 0;
      setSaving(false);
      if (status === 412) onStale();
      else if (status === 400 && parseProblem(failure).fields.includes('preferredPointId')) {
        // The service names the point among the invalid fields: say it at the selector and put the focus there.
        setErrors({ preferredPointId: POINT_INVALID });
        document.getElementById(fieldId('preferredPointId'))?.focus();
      } else setFailedStatus(status);
    }
  }

  const problems = FIELD_ORDER.filter((name) => errors[name]);

  return (
    <Card>
      <form className="donor-form" onSubmit={(event) => void submit(event)} noValidate>
        {stale && (
          <Alert tone="warning">
            <p>{STALE_PROFILE_MESSAGE}</p>
          </Alert>
        )}
        {problems.length > 0 && (
          <Alert tone="danger">
            <p>Revisa los campos marcados antes de guardar.</p>
          </Alert>
        )}
        {failedStatus !== null && (
          <Alert tone="danger">
            <p>{saveErrorMessage(failedStatus)}</p>
            {needsNewSignIn(failedStatus) && (
              <Button variant="secondary" onClick={() => void login('/donor/profile/edit')}>
                Ingresar de nuevo
              </Button>
            )}
          </Alert>
        )}

        {/* Nothing is mandatory to save (RF-03, RN-11): these two are needed only to record the first donation, and the
            form says so instead of blocking the save. They are not `required`, natively or by ARIA. */}
        <p className="donor-note">Puedes guardar lo que quieras ahora y completar el resto cuando quieras.</p>

        <Field
          label="Fecha de nacimiento"
          hint={FIRST_DONATION_HINT}
          id={fieldId('birthDate')}
          error={errors.birthDate}
          announceError={false}
        >
          {(control) => (
            <input
              {...control}
              ref={birthDateInput}
              className="ui-input"
              type="date"
              autoComplete="bday"
              max={isoDate(new Date())}
              value={values.birthDate}
              onChange={(event) => change('birthDate', event.target.value)}
            />
          )}
        </Field>

        <div className="ui-field">
          <fieldset aria-describedby={hintId('sex')}>
            <legend className="ui-field__label">Sexo</legend>
            <p id={hintId('sex')} className="ui-field__hint">
              {FIRST_DONATION_HINT}
            </p>
            {SEX_OPTIONS.map(([value, label], index) => {
              // The first radio takes the field id, so the sex has a stable anchor like every other field.
              const id = index === 0 ? fieldId('sex') : `${fieldId('sex')}-${value}`;
              return (
                <div className="choice" key={value}>
                  <input
                    className="choice__input"
                    id={id}
                    type="radio"
                    name="sex"
                    value={value}
                    checked={values.sex === value}
                    onChange={() => change('sex', value)}
                  />
                  <label className="choice__label" htmlFor={id}>
                    {label}
                  </label>
                </div>
              );
            })}
          </fieldset>
        </div>

        <TextInput
          label="Peso en kg (opcional)"
          id={fieldId('weightKg')}
          error={errors.weightKg}
          announceError={false}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={values.weightKg}
          onChange={(event) => change('weightKg', event.target.value)}
        />

        <TextInput
          label="Teléfono (opcional)"
          id={fieldId('phone')}
          error={errors.phone}
          announceError={false}
          type="tel"
          autoComplete="tel"
          placeholder="+593990000000"
          value={values.phone}
          onChange={(event) => change('phone', event.target.value)}
        />

        <TextInput
          label="Usuario de Telegram (opcional)"
          id={fieldId('telegramUsername')}
          error={errors.telegramUsername}
          announceError={false}
          type="text"
          autoComplete="off"
          autoCapitalize="none"
          value={values.telegramUsername}
          onChange={(event) => change('telegramUsername', event.target.value)}
        />

        <Select
          label="Canal preferido para que te contactemos"
          id={fieldId('preferredChannel')}
          error={errors.preferredChannel}
          announceError={false}
          value={values.preferredChannel}
          onChange={(event) =>
            change('preferredChannel', event.target.value as ProfileFormValues['preferredChannel'])
          }
        >
          <option value="">Sin preferencia</option>
          <option value="TELEGRAM">Telegram</option>
          <option value="EMAIL">Correo electrónico</option>
          <option value="PUSH">Notificaciones en la app</option>
        </Select>

        <Select
          label={PREFERRED_POINT_LABEL}
          id={fieldId('preferredPointId')}
          error={errors.preferredPointId}
          announceError={false}
          hint={selector.hint}
          value={values.preferredPointId}
          onChange={(event) => change('preferredPointId', event.target.value)}
        >
          <option value="">{NO_PREFERENCE}</option>
          {selector.options.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </Select>
        {catalog.isError && (
          // Not a live region: it is already on the page when the form loads, and saving still works.
          <Alert tone="warning" live={false}>
            <p>{POINTS_ERROR}</p>
            <Button variant="secondary" loading={catalog.isFetching} onClick={() => void catalog.refetch()}>
              Reintentar cargar los puntos
            </Button>
          </Alert>
        )}

        <div className="donor-actions">
          <Button type="submit" loading={saving}>
            {saving ? 'Guardando…' : 'Guardar cambios'}
          </Button>
          <ButtonLink variant="secondary" to="/donor/profile">
            Cancelar
          </ButtonLink>
        </div>
      </form>
    </Card>
  );
}

type CorrectionState = 'idle' | 'sending' | 'sent' | { failed: number };

/** The blood type is shown, never edited here: once staff confirm it, only staff change it. */
function BloodTypeSection({ profile }: { profile: DonorResponse }) {
  const api = useApi();
  const [correction, setCorrection] = useState<CorrectionState>('idle');

  async function ask() {
    setCorrection('sending');
    try {
      await requestBloodTypeCorrection(api);
      setCorrection('sent');
    } catch (failure) {
      setCorrection({ failed: failure instanceof Error ? statusOf(failure) : 0 });
    }
  }

  return (
    <Card as="section" heading="Tipo de sangre">
      <div className="donor-stack">
        <p>
          {profile.bloodType
            ? `${profile.bloodType} (${profile.bloodTypeConfirmed ? 'confirmado por el personal' : 'declarado, sin confirmar'})`
            : 'Sin registrar'}
        </p>
        {profile.bloodTypeConfirmed && (
          <>
            <p>
              El personal ya confirmó tu tipo de sangre, por eso no puedes cambiarlo aquí. Si crees
              que hay un error, pide una corrección.
            </p>
            <div>
              <Button
                variant="secondary"
                disabled={correction === 'sending' || correction === 'sent'}
                onClick={() => void ask()}
              >
                Pedir corrección al personal
              </Button>
            </div>
            {/* Always mounted, text swapped: this is what makes screen readers announce the result. */}
            <div role="status">
              {correction === 'sent' && (
                <Alert tone="success" live={false}>
                  <p>Enviamos tu solicitud. El personal revisará tu tipo de sangre.</p>
                </Alert>
              )}
            </div>
            {typeof correction === 'object' && (
              <Alert tone="danger">
                <p>{correctionErrorMessage(correction.failed)}</p>
              </Alert>
            )}
          </>
        )}
      </div>
    </Card>
  );
}

export function DonorProfileEdit() {
  const api = useApi();
  const { login } = useAuth();
  const heading = useRef<HTMLHeadingElement>(null);
  const [stale, setStale] = useState(false);
  const { data, error, refetch } = useQuery({
    queryKey: ['donors', 'me'],
    queryFn: () => getMyDonorProfile(api),
    retry: (failures, failure) => failures < 1 && isTransient(statusOf(failure)),
  });

  useEffect(() => {
    heading.current?.focus();
  }, []);

  return (
    <div className="donor-page">
      <h1 ref={heading} tabIndex={-1}>
        Editar mi perfil
      </h1>
      <p>
        <Link to="/donor/profile">Volver a mi perfil</Link>
      </p>

      {!data && !error && <LoadingState label="Cargando tu perfil…" />}

      {!data && error && (
        <div className="donor-state">
          <ErrorState
            title="No pudimos cargar tu perfil"
            detail={profileErrorMessage(statusOf(error))}
            onRetry={isTransient(statusOf(error)) ? () => void refetch() : undefined}
          />
          {needsNewSignIn(statusOf(error)) && (
            <Button onClick={() => void login('/donor/profile/edit')}>Ingresar de nuevo</Button>
          )}
        </div>
      )}

      {data && (
        <>
          <EditForm
            key={data.etag ?? 'no-etag'}
            profile={data.data}
            etag={data.etag}
            stale={stale}
            onStale={() => {
              setStale(true);
              void refetch();
            }}
          />
          <BloodTypeSection profile={data.data} />
        </>
      )}
    </div>
  );
}
