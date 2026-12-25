import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createDonationPoint,
  getDonationPoint,
  parseProblem,
  updateDonationPoint,
  type DayOfWeek,
  type PointResponse,
  type PointType,
} from '@yawar/shared';
import { draftToCreateRequest, draftToUpdateRequest, POINT_LIMITS } from '@yawar/shared/pointDraft';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { useApi } from '../api/context';
import { useAuth } from '../auth/context';
import { Alert, Button, buttonClassName, ButtonLink, Card, ErrorState, LoadingState, Select, TextInput } from '../ui';
import { isTransient, needsNewSignIn, statusOf } from './donorMessages';
import {
  ADD_WINDOW_ID,
  classifySaveFailure,
  collectErrors,
  DAY_OPTIONS,
  emptyValues,
  emptyWindow,
  fieldId,
  hasErrors,
  loadPointErrorMessage,
  SAVE_FAILURE_TEXT,
  serverFieldErrors,
  splitCoordinatePair,
  toDraft,
  valuesFromPoint,
  windowFieldId,
  type FormErrors,
  type PointFormValues,
  type SaveFailure,
  type SummaryItem,
  type TopField,
  type WindowField,
  type WindowValues,
} from './pointForm';
import { STAFF_POINTS_PATH } from './pointsAdminView';
import { directionsUrl, POINT_TYPE_LABEL } from './pointsView';
import { READ_RETRY } from './readRetry';
import './donor.css';
import './points.css';
import './pointsAdmin.css';

/** The point as read, with the version (ETag) the PUT must carry. */
interface Loaded {
  point: PointResponse;
  etag: string;
}

const NO_ERRORS: FormErrors = { fields: {}, windows: [] };
const SCHEDULES_ERROR_ID = 'point-schedules-error';
const TYPE_HINT: Record<PointType, string> = {
  FIXED: 'Permanente, sin fechas de inicio ni fin.',
  TEMPORARY: 'Una jornada con primer y último día.',
};

interface EditorProps {
  /** Present when editing. */
  loaded?: Loaded;
  /** Replaces what is on the screen with the current version of the point. */
  onReplace?: (loaded: Loaded) => void;
}

/** The form. One instance per version of the point: a new ETag remounts it with the values of that version. */
function PointEditor({ loaded, onReplace }: EditorProps) {
  const api = useApi();
  const { login } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const editing = loaded !== undefined;

  const [values, setValues] = useState<PointFormValues>(() => (loaded ? valuesFromPoint(loaded.point) : emptyValues()));
  const [submitted, setSubmitted] = useState(false);
  const [summary, setSummary] = useState<SummaryItem[] | null>(null);
  const [serverErrors, setServerErrors] = useState<FormErrors | null>(null);
  const [failure, setFailure] = useState<SaveFailure | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyReload, setBusyReload] = useState(false);
  // True from the moment a save starts until its answer: a second press in the same tick must not send a second request.
  const inFlight = useRef(false);
  const notice = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<string | null>(null);

  // What the user sees: the rules of the form once they tried to save, and what the server said until they change something.
  const local = useMemo(() => collectErrors(values), [values]);
  const shown: FormErrors = serverErrors ?? (submitted ? local.errors : NO_ERRORS);
  const fieldError = (field: TopField) => shown.fields[field];
  const windowError = (index: number, field: WindowField | 'row') => shown.windows[index]?.[field];

  // A control to focus once the render that created or removed it is on the page.
  useEffect(() => {
    const target = pendingFocus.current;
    pendingFocus.current = null;
    if (target) document.getElementById(target)?.focus();
  });

  // The summary and the alerts take the focus when they appear: a screen reader reads them and the keyboard is there.
  // A layout effect: the focus moves in the commit that shows them, not in a later task, so they are never on the page
  // with the focus still elsewhere.
  useLayoutEffect(() => {
    if (summary || failure) notice.current?.focus();
  }, [summary, failure]);

  function change(patch: Partial<PointFormValues>) {
    setValues((current) => ({ ...current, ...patch }));
    setServerErrors(null);
  }

  function changeWindow(key: string, patch: Partial<WindowValues>) {
    setValues((current) => ({
      ...current,
      schedules: current.schedules.map((window) => (window.key === key ? { ...window, ...patch } : window)),
    }));
    setServerErrors(null);
  }

  function addWindow() {
    const last = values.schedules.at(-1);
    const days = DAY_OPTIONS.map(([day]) => day);
    const nextDay: DayOfWeek = last ? days[(days.indexOf(last.dayOfWeek) + 1) % days.length] : 'MONDAY';
    const added = emptyWindow(nextDay);
    pendingFocus.current = windowFieldId(added.key, 'dayOfWeek');
    change({ schedules: [...values.schedules, added] });
  }

  /** The latitude takes a pair copied from a map ("-0.2102, -78.5043") and fills both coordinates. */
  function changeLatitude(text: string) {
    const pair = splitCoordinatePair(text);
    change(pair ?? { lat: text });
  }

  function removeWindow(key: string) {
    const index = values.schedules.findIndex((window) => window.key === key);
    const rest = values.schedules.filter((window) => window.key !== key);
    const neighbour = rest[index] ?? rest[index - 1];
    pendingFocus.current = neighbour ? windowFieldId(neighbour.key, 'dayOfWeek') : ADD_WINDOW_ID;
    change({ schedules: rest });
  }

  async function save() {
    const draft = toDraft(values);
    inFlight.current = true;
    setSaving(true);
    try {
      if (loaded) await updateDonationPoint(api, loaded.point.id, draftToUpdateRequest(draft), loaded.etag);
      else await createDonationPoint(api, draftToCreateRequest(draft));
      await queryClient.invalidateQueries({ queryKey: ['donation-points'] });
      if (loaded) queryClient.removeQueries({ queryKey: ['donation-point', loaded.point.id] });
      void navigate(STAFF_POINTS_PATH, { state: { notice: editing ? 'updated' : 'created' } });
    } catch (error) {
      inFlight.current = false;
      setSaving(false);
      const problem = parseProblem(error);
      const kind = classifySaveFailure(problem, !editing);
      if (kind.kind === 'invalid-fields') {
        const server = serverFieldErrors(problem.fields, values.schedules);
        setServerErrors(server.errors);
        setSummary(server.summary);
      }
      setFailure(kind);
    }
  }

  /** The one way to save: the button, Enter and every "try again" go through the same checks and the same guard. */
  function attemptSave() {
    if (inFlight.current) return;
    setFailure(null);
    setServerErrors(null);
    setSubmitted(true);
    if (hasErrors(local.errors)) {
      setSummary(local.summary);
      return;
    }
    setSummary(null);
    void save();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    attemptSave();
  }

  /** Reads the point again: its current data and the version a new save must carry. */
  async function readLatest(): Promise<Loaded | undefined> {
    if (!loaded) return undefined;
    setBusyReload(true);
    try {
      const latest = await getDonationPoint(api, loaded.point.id);
      return latest.etag ? { point: latest.data, etag: latest.etag } : undefined;
    } catch (error) {
      setFailure(classifySaveFailure(parseProblem(error)));
      return undefined;
    } finally {
      setBusyReload(false);
    }
  }

  async function loadCurrent() {
    const latest = await readLatest();
    if (!latest) return;
    if (latest.point.status === 'CLOSED') setFailure({ kind: 'closed' });
    else onReplace?.(latest);
  }

  const mapUrl = (() => {
    const draft = toDraft(values);
    return directionsUrl(draft.lat, draft.lon);
  })();
  // The summary is the one taken at the last save; it goes away when nothing it lists is wrong any more.
  const showSummary = summary !== null && summary.length > 0 && (serverErrors !== null || hasErrors(local.errors));
  const atLimit = values.schedules.length >= POINT_LIMITS.maxWindows;
  const retryable = failure !== null && (failure.kind === 'concurrent' || failure.kind === 'other');
  const discardLabel = 'Descartar mis cambios y cargar la versión actual';

  return (
    <Card>
      <form className="donor-form point-form" onSubmit={submit} noValidate>
        <div ref={notice} tabIndex={-1} className="point-form__notice">
          {showSummary && summary && (
            <Alert tone="danger" title={failure?.kind === 'invalid-fields' ? SAVE_FAILURE_TEXT['invalid-fields'] : 'Revisa estos datos antes de guardar.'}>
              <ul className="point-form__summary">
                {summary.map((item, index) => (
                  <li key={`${item.targetId}-${index}`}>
                    <a
                      href={`#${item.targetId}`}
                      onClick={(event) => {
                        event.preventDefault();
                        document.getElementById(item.targetId)?.focus();
                      }}
                    >
                      {item.message}
                    </a>
                  </li>
                ))}
              </ul>
            </Alert>
          )}
          {failure && failure.kind !== 'invalid-fields' && (
            <Alert tone={failure.kind === 'stale' || failure.kind === 'concurrent' ? 'warning' : 'danger'}>
              <p>{SAVE_FAILURE_TEXT[failure.kind]}</p>
              {failure.kind === 'invalid-point' && failure.detail && <p>{failure.detail}</p>}
              {failure.kind === 'stale' && (
                <p>
                  Tus cambios siguen en el formulario, sin guardar: puedes copiarlos desde ahí. Para guardar tendrás que cargar
                  la versión actual y volver a escribirlos; no se guardan encima del trabajo de la otra persona.
                </p>
              )}
              {failure.kind === 'maybe-created' && (
                <p>
                  <a href={STAFF_POINTS_PATH} target="_blank" rel="noopener noreferrer">
                    Ver la lista de puntos<span className="visually-hidden"> (se abre en una pestaña nueva)</span>
                  </a>
                  . Si el punto no aparece, puedes intentarlo de nuevo.
                </p>
              )}
              <div className="donor-actions">
                {(failure.kind === 'stale' || failure.kind === 'if-match-required') && (
                  <Button variant="secondary" loading={busyReload} onClick={() => void loadCurrent()}>
                    {discardLabel}
                  </Button>
                )}
                {failure.kind === 'maybe-created' && (
                  <Button variant="secondary" loading={saving} onClick={attemptSave}>
                    Intentar de nuevo
                  </Button>
                )}
                {(failure.kind === 'closed' || failure.kind === 'not-found' || failure.kind === 'forbidden') && (
                  <ButtonLink variant="secondary" to={STAFF_POINTS_PATH}>
                    Volver a la lista
                  </ButtonLink>
                )}
                {failure.kind === 'session' && <Button onClick={() => void login(location.pathname)}>Ingresar de nuevo</Button>}
                {retryable && (
                  <Button variant="secondary" loading={saving} onClick={attemptSave}>
                    Guardar de nuevo
                  </Button>
                )}
              </div>
            </Alert>
          )}
        </div>

        <TextInput
          label="Nombre del punto"
          id={fieldId('name')}
          required
          error={fieldError('name')}
          announceError={false}
          autoComplete="off"
          value={values.name}
          onChange={(event) => change({ name: event.target.value })}
        />
        <TextInput
          label="Dirección"
          id={fieldId('address')}
          required
          error={fieldError('address')}
          announceError={false}
          autoComplete="off"
          value={values.address}
          onChange={(event) => change({ address: event.target.value })}
        />

        {editing ? (
          <dl className="ui-field point-form__readonly">
            <dt className="ui-field__label">Tipo de punto</dt>
            <dd>
              <strong>{POINT_TYPE_LABEL[values.type]}</strong>. El tipo no se puede cambiar después de crear el punto.
            </dd>
          </dl>
        ) : (
          <div className="ui-field">
            <fieldset>
              <legend className="ui-field__label">Tipo de punto</legend>
              {(['FIXED', 'TEMPORARY'] as const).map((type) => (
                <div className="choice" key={type}>
                  <input
                    className="choice__input"
                    id={`point-type-${type}`}
                    type="radio"
                    name="point-type"
                    value={type}
                    checked={values.type === type}
                    aria-describedby={`point-type-${type}-hint`}
                    onChange={() => change({ type })}
                  />
                  <label className="choice__label" htmlFor={`point-type-${type}`}>
                    <span>
                      {POINT_TYPE_LABEL[type]}
                      <span className="point-form__choice-hint" id={`point-type-${type}-hint`}>
                        {' '}
                        — {TYPE_HINT[type]}
                      </span>
                    </span>
                  </label>
                </div>
              ))}
            </fieldset>
          </div>
        )}

        {values.type === 'TEMPORARY' && (
          <div className="point-form__pair">
            <TextInput
              label="Primer día"
              id={fieldId('validFrom')}
              type="date"
              required
              error={fieldError('validFrom')}
              announceError={false}
              value={values.validFrom}
              onChange={(event) => change({ validFrom: event.target.value })}
            />
            <TextInput
              label="Último día"
              id={fieldId('validTo')}
              type="date"
              required
              error={fieldError('validTo')}
              announceError={false}
              hint="Incluido. No puede ser anterior a hoy."
              value={values.validTo}
              onChange={(event) => change({ validTo: event.target.value })}
            />
          </div>
        )}

        <div className="point-form__pair">
          <TextInput
            label="Latitud"
            id={fieldId('lat')}
            required
            inputMode="decimal"
            autoComplete="off"
            hint="Número entre -90 y 90, por ejemplo -0.2102. Si copiaste las dos coordenadas juntas, pégalas aquí y se llenan los dos campos."
            error={fieldError('lat')}
            announceError={false}
            value={values.lat}
            onChange={(event) => changeLatitude(event.target.value)}
          />
          <TextInput
            label="Longitud"
            id={fieldId('lon')}
            required
            inputMode="decimal"
            autoComplete="off"
            hint="Número entre -180 y 180, por ejemplo -78.5043."
            error={fieldError('lon')}
            announceError={false}
            value={values.lon}
            onChange={(event) => change({ lon: event.target.value })}
          />
        </div>
        <p className="donor-note">
          Copia las coordenadas desde un mapa: en el computador, clic derecho sobre el lugar; en el teléfono, mantén pulsado el
          lugar. Así los donantes encuentran el punto.
          {mapUrl && (
            <>
              {' '}
              <a className={buttonClassName({ variant: 'ghost' })} href={mapUrl} target="_blank" rel="noopener noreferrer">
                Ver en el mapa<span className="visually-hidden"> (abre OpenStreetMap en una pestaña nueva)</span>
              </a>
            </>
          )}
        </p>

        <section className="point-form__schedule" aria-labelledby="point-schedule-title">
          <h2 id="point-schedule-title">Horario semanal</h2>
          <p className="donor-note">
            Hora de Ecuador. Cada horario se divide en cupos: el tiempo entre apertura y cierre debe ser múltiplo de los minutos
            por cupo, y los horarios de un mismo día no pueden cruzarse. Hasta {POINT_LIMITS.maxWindows} horarios.
          </p>
          {values.schedules.length === 0 && (
            <p className="point-form__empty">Este punto no tiene horarios. Agrega al menos uno para poder guardarlo.</p>
          )}
          {values.schedules.map((window, index) => {
            const number = index + 1;
            const context = <span className="visually-hidden"> del horario {number}</span>;
            const rowError = windowError(index, 'row');
            const rowErrorId = `${windowFieldId(window.key, 'dayOfWeek')}-row-error`;
            return (
              <fieldset key={window.key} className="point-window" aria-describedby={rowError ? rowErrorId : undefined}>
                <legend>Horario {number}</legend>
                <div className="point-window__grid">
                  <Select
                    label={<>Día{context}</>}
                    id={windowFieldId(window.key, 'dayOfWeek')}
                    required
                    value={window.dayOfWeek}
                    onChange={(event) => changeWindow(window.key, { dayOfWeek: event.target.value as DayOfWeek })}
                  >
                    {DAY_OPTIONS.map(([day, label]) => (
                      <option key={day} value={day}>
                        {label}
                      </option>
                    ))}
                  </Select>
                  <TextInput
                    label={<>Abre{context}</>}
                    id={windowFieldId(window.key, 'opens')}
                    type="time"
                    required
                    placeholder="HH:mm"
                    error={windowError(index, 'opens')}
                    announceError={false}
                    value={window.opens}
                    onChange={(event) => changeWindow(window.key, { opens: event.target.value })}
                  />
                  <TextInput
                    label={<>Cierra{context}</>}
                    id={windowFieldId(window.key, 'closes')}
                    type="time"
                    required
                    placeholder="HH:mm"
                    error={windowError(index, 'closes')}
                    announceError={false}
                    value={window.closes}
                    onChange={(event) => changeWindow(window.key, { closes: event.target.value })}
                  />
                  <TextInput
                    label={<>Minutos por cupo{context}</>}
                    id={windowFieldId(window.key, 'slotMinutes')}
                    required
                    inputMode="numeric"
                    autoComplete="off"
                    error={windowError(index, 'slotMinutes')}
                    announceError={false}
                    value={window.slotMinutes}
                    onChange={(event) => changeWindow(window.key, { slotMinutes: event.target.value })}
                  />
                  <TextInput
                    label={<>Personas por cupo{context}</>}
                    id={windowFieldId(window.key, 'capacity')}
                    required
                    inputMode="numeric"
                    autoComplete="off"
                    error={windowError(index, 'capacity')}
                    announceError={false}
                    value={window.capacity}
                    onChange={(event) => changeWindow(window.key, { capacity: event.target.value })}
                  />
                </div>
                {rowError && (
                  <p className="ui-field__error" id={rowErrorId}>
                    {rowError}
                  </p>
                )}
                {/* A point needs a window: the only row cannot be removed, so the form never gets to "no windows". */}
                {values.schedules.length > 1 && (
                  <Button variant="secondary" onClick={() => removeWindow(window.key)}>
                    Quitar{' '}
                    <span className="visually-hidden">horario {number}</span>
                  </Button>
                )}
              </fieldset>
            );
          })}
          {shown.schedules && (
            <p className="ui-field__error" id={SCHEDULES_ERROR_ID}>
              {shown.schedules}
            </p>
          )}
          <Button
            id={ADD_WINDOW_ID}
            variant="secondary"
            disabled={atLimit}
            aria-describedby={shown.schedules ? SCHEDULES_ERROR_ID : undefined}
            onClick={addWindow}
          >
            Agregar horario
          </Button>
          {atLimit && <p className="donor-note">Llegaste al máximo de {POINT_LIMITS.maxWindows} horarios.</p>}
        </section>

        <div className="donor-actions">
          <Button type="submit" loading={saving}>
            {saving ? 'Guardando…' : editing ? 'Guardar cambios' : 'Crear punto'}
          </Button>
          <ButtonLink variant="secondary" to={STAFF_POINTS_PATH}>
            Cancelar
          </ButtonLink>
        </div>
      </form>
    </Card>
  );
}

/** Loads the point to edit, with the ETag of that read, and keeps it as long as the user is on the screen. */
function EditPoint({ id }: { id: string }) {
  const api = useApi();
  const { login } = useAuth();
  const location = useLocation();
  const [replaced, setReplaced] = useState<Loaded | null>(null);
  const { data, error, refetch } = useQuery({
    queryKey: ['donation-point', id],
    queryFn: ({ signal }) => getDonationPoint(api, id, signal),
    // The ETag must stay the one of the read the user edits: a refetch behind their back would let a save overwrite
    // somebody else's change without a 412.
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    ...READ_RETRY,
  });

  const loaded: Loaded | null = replaced ?? (data?.etag ? { point: data.data, etag: data.etag } : null);

  if (!data && !error) return <LoadingState label="Cargando el punto…" />;
  if (error) {
    return (
      <div className="donor-state">
        <ErrorState
          title="No pudimos cargar el punto"
          detail={loadPointErrorMessage(statusOf(error))}
          onRetry={isTransient(statusOf(error)) ? () => void refetch() : undefined}
        />
        {needsNewSignIn(statusOf(error)) && <Button onClick={() => void login(location.pathname)}>Ingresar de nuevo</Button>}
      </div>
    );
  }
  if (!loaded) {
    return <ErrorState title="No pudimos cargar el punto" detail={loadPointErrorMessage(0)} onRetry={() => void refetch()} />;
  }
  if (loaded.point.status === 'CLOSED') {
    return (
      <Alert tone="warning" live={false}>
        <p>Este punto está cerrado y no se puede editar.</p>
        <ButtonLink variant="secondary" to={STAFF_POINTS_PATH}>
          Volver a la lista
        </ButtonLink>
      </Alert>
    );
  }
  return (
    <>
      <div role="status">
        {replaced && (
          <Alert tone="info" live={false}>
            <p>Cargamos la versión actual del punto. Revisa los datos antes de guardar.</p>
          </Alert>
        )}
      </div>
      <PointEditor key={loaded.etag} loaded={loaded} onReplace={setReplaced} />
    </>
  );
}

/** Create and edit form of a donation point (HU-10), for recruitment and administrator. */
export function StaffPointForm() {
  const { id } = useParams();
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    heading.current?.focus();
  }, [id]);

  return (
    <div className="donor-page points-admin">
      <h1 ref={heading} tabIndex={-1}>
        {id ? 'Editar punto' : 'Nuevo punto'}
      </h1>
      <p>
        <Link to={STAFF_POINTS_PATH}>Volver a la gestión de puntos</Link>
      </p>
      {id ? <EditPoint id={id} /> : <PointEditor />}
    </div>
  );
}
