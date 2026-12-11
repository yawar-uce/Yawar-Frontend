import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getMyDonorProfile,
  requestBloodTypeCorrection,
  updateMyDonorProfile,
  type DonorResponse,
} from '@yawar/shared';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useApi } from '../api/context';
import { useAuth } from '../auth/context';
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

const fieldId = (name: FieldName) => `field-${name}`;
const errorId = (name: FieldName) => `${name}-error`;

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
  const [failedStatus, setFailedStatus] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  function change<K extends FieldName>(name: K, value: ProfileFormValues[K]) {
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
  }

  /** Props that tie an input to its error message. */
  const describe = (name: FieldName) => ({
    id: fieldId(name),
    'aria-invalid': errors[name] ? true : undefined,
    'aria-describedby': errors[name] ? errorId(name) : undefined,
  });

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setFailedStatus(null);

    const found = validate(values);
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
      else setFailedStatus(status);
    }
  }

  const problems = FIELD_ORDER.filter((name) => errors[name]);

  return (
    <form className="sheet" onSubmit={(event) => void submit(event)} noValidate>
      {stale && (
        <div role="alert">
          <p>{STALE_PROFILE_MESSAGE}</p>
        </div>
      )}
      {problems.length > 0 && (
        <div role="alert">
          <p>Revisa los campos marcados antes de guardar.</p>
        </div>
      )}
      {failedStatus !== null && (
        <div role="alert">
          <p>{saveErrorMessage(failedStatus)}</p>
          {needsNewSignIn(failedStatus) && (
            <button type="button" onClick={() => void login('/donor/profile/edit')}>
              Ingresar de nuevo
            </button>
          )}
        </div>
      )}

      <p className="hint">Los campos con * son obligatorios para registrar una donación.</p>

      <label htmlFor={fieldId('birthDate')}>Fecha de nacimiento *</label>
      <input
        {...describe('birthDate')}
        type="date"
        max={isoDate(new Date())}
        required
        value={values.birthDate}
        onChange={(event) => change('birthDate', event.target.value)}
      />
      {errors.birthDate && (
        <p id={errorId('birthDate')} className="error">
          {errors.birthDate}
        </p>
      )}

      <fieldset aria-describedby={errors.sex ? errorId('sex') : undefined}>
        <legend>Sexo *</legend>
        {(
          [
            ['FEMALE', 'Femenino'],
            ['MALE', 'Masculino'],
          ] as const
        ).map(([value, label], index) => (
          <div className="check" key={value}>
            <input
              id={index === 0 ? fieldId('sex') : `${fieldId('sex')}-${value}`}
              type="radio"
              name="sex"
              value={value}
              checked={values.sex === value}
              aria-invalid={errors.sex ? true : undefined}
              onChange={() => change('sex', value)}
            />
            <label htmlFor={index === 0 ? fieldId('sex') : `${fieldId('sex')}-${value}`}>
              {label}
            </label>
          </div>
        ))}
      </fieldset>
      {errors.sex && (
        <p id={errorId('sex')} className="error">
          {errors.sex}
        </p>
      )}

      <label htmlFor={fieldId('weightKg')}>Peso en kg (opcional)</label>
      <input
        {...describe('weightKg')}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={values.weightKg}
        onChange={(event) => change('weightKg', event.target.value)}
      />
      {errors.weightKg && (
        <p id={errorId('weightKg')} className="error">
          {errors.weightKg}
        </p>
      )}

      <label htmlFor={fieldId('phone')}>Teléfono (opcional)</label>
      <input
        {...describe('phone')}
        type="tel"
        autoComplete="tel"
        placeholder="+593990000000"
        value={values.phone}
        onChange={(event) => change('phone', event.target.value)}
      />
      {errors.phone && (
        <p id={errorId('phone')} className="error">
          {errors.phone}
        </p>
      )}

      <label htmlFor={fieldId('telegramUsername')}>Usuario de Telegram (opcional)</label>
      <input
        {...describe('telegramUsername')}
        type="text"
        autoComplete="off"
        autoCapitalize="none"
        value={values.telegramUsername}
        onChange={(event) => change('telegramUsername', event.target.value)}
      />
      {errors.telegramUsername && (
        <p id={errorId('telegramUsername')} className="error">
          {errors.telegramUsername}
        </p>
      )}

      <label htmlFor={fieldId('preferredChannel')}>Canal preferido para que te contactemos</label>
      <select
        {...describe('preferredChannel')}
        value={values.preferredChannel}
        onChange={(event) =>
          change('preferredChannel', event.target.value as ProfileFormValues['preferredChannel'])
        }
      >
        <option value="">Sin preferencia</option>
        <option value="TELEGRAM">Telegram</option>
        <option value="EMAIL">Correo electrónico</option>
        <option value="PUSH">Notificaciones en la app</option>
      </select>

      <p className="actions">
        <button type="submit" disabled={saving}>
          {saving ? 'Guardando…' : 'Guardar cambios'}
        </button>{' '}
        <Link className="button secondary" to="/donor/profile">
          Cancelar
        </Link>
      </p>
    </form>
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
    <section aria-labelledby="blood-type-heading">
      <h2 id="blood-type-heading">Tipo de sangre</h2>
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
          <button
            type="button"
            className="secondary"
            disabled={correction === 'sending' || correction === 'sent'}
            onClick={() => void ask()}
          >
            Pedir corrección al personal
          </button>
          {correction === 'sent' && (
            <p role="status">Enviamos tu solicitud. El personal revisará tu tipo de sangre.</p>
          )}
          {typeof correction === 'object' && (
            <div role="alert">
              <p>{correctionErrorMessage(correction.failed)}</p>
            </div>
          )}
        </>
      )}
    </section>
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
    <>
      <h1 ref={heading} tabIndex={-1}>
        Editar mi perfil
      </h1>
      <p>
        <Link to="/donor/profile">Volver a mi perfil</Link>
      </p>

      {!data && !error && <p role="status">Cargando tu perfil…</p>}

      {!data && error && (
        <div role="alert">
          <p>{profileErrorMessage(statusOf(error))}</p>
          {needsNewSignIn(statusOf(error)) && (
            <button type="button" onClick={() => void login('/donor/profile/edit')}>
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
    </>
  );
}
