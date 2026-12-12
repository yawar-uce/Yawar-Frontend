import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getMyDonorProfile,
  parseProblem,
  requestBloodTypeCorrection,
  updateMyDonorProfile,
  type DonorResponse,
} from '@yawar/shared';
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useApi } from '../api/context';
import { useAuth } from '../auth/context';
import { Alert, Button, ButtonLink, Card, ErrorState, Field, LoadingState, Select, TextInput } from '../ui';
import {
  STALE_PROFILE_MESSAGE,
  correctionErrorMessage,
  type DonorFailure,
  donorFailureOf,
  isTransient,
  needsNewSignIn,
  profileErrorMessage,
  saveErrorMessage,
  statusOf,
} from './donorMessages';
import {
  editedFields,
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

/** Said after a 412 when the donor had changed something: those fields keep what was typed or chosen, the rest is fresh. */
const KEPT_EDITS_NOTE = 'Mantuvimos los cambios que habías hecho en el formulario.';

const SEX_OPTIONS = [
  ['FEMALE', 'Femenino'],
  ['MALE', 'Masculino'],
] as const;

interface EditFormProps {
  profile: DonorResponse;
  etag: string | undefined;
  stale: boolean;
  /** What the donor had changed when the save was refused with a 412: it goes on top of the fresh profile. */
  kept: Partial<ProfileFormValues> | undefined;
  onStale: (edited: Partial<ProfileFormValues>) => void;
}

/** One form per version of the profile: a new ETag remounts it with the fresh values and what the donor had edited. */
function EditForm({ profile, etag, stale, kept, onStale }: EditFormProps) {
  const api = useApi();
  const { login } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [values, setValues] = useState<ProfileFormValues>(() => ({ ...valuesFromProfile(profile), ...kept }));
  const [errors, setErrors] = useState<ProfileFormErrors>({});
  // The date control: while it holds a partial or impossible entry it reports '' (which must not be saved as "no date") and
  // `validity.badInput`. Chrome fires no input event for a partial entry, so the flag is read here, at submit, not in onChange.
  const birthDateInput = useRef<HTMLInputElement>(null);
  const [saveFailure, setSaveFailure] = useState<DonorFailure | null>(null);
  const [saving, setSaving] = useState(false);
  // The field that takes the focus once the screen shows why (see the layout effect). A new object per request, so asking for
  // the same field twice moves the focus twice.
  const [focusRequest, setFocusRequest] = useState<{ name: FieldName } | null>(null);
  // The name the chosen point had in the list when it was chosen: a later read may no longer list it (see selectorView).
  const [chosenLabel, setChosenLabel] = useState<string | undefined>(undefined);
  // The list of points is read for the selector only: it never blocks the rest of the form (RN-11).
  const catalog = usePointCatalog();
  const selector = selectorView({ status: catalog.status, catalog: catalog.data }, profile.preferredPointId ?? '', {
    id: values.preferredPointId,
    label: chosenLabel,
  });

  // Focus moves after the errors are in the page, not before: the control is read together with its message.
  useLayoutEffect(() => {
    if (focusRequest) document.getElementById(fieldId(focusRequest.name))?.focus();
  }, [focusRequest]);

  function change<K extends FieldName>(name: K, value: ProfileFormValues[K]) {
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaveFailure(null);

    const found = validate(values, new Date(), { birthDateBadInput: birthDateInput.current?.validity.badInput ?? false });
    setErrors(found);
    const first = FIELD_ORDER.find((name) => found[name]);
    if (first) {
      setFocusRequest({ name: first });
      return;
    }
    if (!etag) {
      setSaveFailure({ status: 0 });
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
      if (status === 412) onStale(editedFields(profile, values));
      else if (status === 400 && parseProblem(failure).fields.includes('preferredPointId')) {
        // The service names the point among the invalid fields: say it at the selector; the focus follows once it is rendered.
        setErrors({ preferredPointId: POINT_INVALID });
        setFocusRequest({ name: 'preferredPointId' });
      } else setSaveFailure(donorFailureOf(failure));
    }
  }

  const problems = FIELD_ORDER.filter((name) => errors[name]);

  return (
    <Card>
      <form className="donor-form" onSubmit={(event) => void submit(event)} noValidate>
        {stale && (
          <Alert tone="warning">
            <p>
              {STALE_PROFILE_MESSAGE}
              {kept !== undefined && Object.keys(kept).length > 0 && ` ${KEPT_EDITS_NOTE}`}
            </p>
          </Alert>
        )}
        {problems.length > 0 && (
          <Alert tone="danger">
            <p>Revisa los campos marcados antes de guardar.</p>
          </Alert>
        )}
        {saveFailure !== null && (
          <Alert tone="danger">
            <p>{saveErrorMessage(saveFailure)}</p>
            {needsNewSignIn(saveFailure.status) && (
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
          onChange={(event) => {
            setChosenLabel(selector.options.find((option) => option.id === event.target.value)?.label);
            change('preferredPointId', event.target.value);
          }}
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

type CorrectionState = 'idle' | 'sending' | 'sent' | { failed: DonorFailure };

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
      setCorrection({ failed: donorFailureOf(failure) });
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
  // What the donor had edited when a 412 came: the next form starts with it on top of the fresh profile.
  const [kept, setKept] = useState<Partial<ProfileFormValues> | undefined>(undefined);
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
            detail={profileErrorMessage(donorFailureOf(error))}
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
            kept={kept}
            onStale={(edited) => {
              setStale(true);
              setKept(edited);
              void refetch();
            }}
          />
          <BloodTypeSection profile={data.data} />
        </>
      )}
    </div>
  );
}
