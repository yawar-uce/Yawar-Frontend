import { useInfiniteQuery } from '@tanstack/react-query';
import { effectiveRoles, listDonationPoints } from '@yawar/shared';
import { appointmentReference, referencesOf } from '@yawar/shared/appointmentReference';
import { INTAKE_PAGE_SIZE_DEFAULT, listIntakeAppointments, type IntakeAppointmentResponse } from '@yawar/shared/intake';
import { intakeDays, type IntakeDayKey } from '@yawar/shared/intakeDays';
import { intakeFailure } from '@yawar/shared/intakeFailure';
import { CalendarCheck, CircleAlert, CircleCheck, CircleX, TriangleAlert, type LucideIcon } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useApi } from '../api/context';
import { useAuth } from '../auth/context';
import { Alert, Button, ButtonLink, Card, EmptyState, ErrorState, Icon, Select, Table, type TableColumn } from '../ui';
import { isTransient, needsNewSignIn, statusOf } from './donorMessages';
import {
  canRetryList,
  CHOOSE_POINT,
  DAY_KEYS,
  DAY_LABEL,
  dayHeading,
  FLAG_LABEL,
  flagsOf,
  hourLabel,
  IDENTIFY_IN_PERSON,
  INTAKE_QUERY_KEY,
  INTAKE_STALE_TIME_MS,
  intakeLinesOf,
  intakeListErrorMessage,
  intakePointsErrorMessage,
  lineIsToday,
  LOAD_MORE_INTAKE_ERROR,
  NEW_DAY_TEXT,
  NO_APPOINTMENTS,
  NO_APPOINTMENTS_DETAIL,
  pointOptionLabel,
  POINTS_PAGE_ERROR,
  recordAvailability,
  resultSummary,
  STAFF_INTAKE_PATH,
  STATUS_LABEL,
  type IntakeFlag,
} from './intakeView';
import { CodeValue } from './appointments/AppointmentCode';
import { CONFIRMED_TEXT } from './bloodType/bloodTypeText';
import { codeName, COLLISION_NOTE, isExtended } from './appointments/codeDisplay';
import { createRecordIntents } from './intake/recordFlow';
import type { RecordOutcome } from './intake/RecordDonationDialog';
import { oldestDataAge, POINTS_PAGE_SIZE, POINTS_STALE_TIME_MS, pointsOf } from './pointsView';
import { useEcuadorClock } from './useEcuadorClock';
import { useWideScreen } from './useWideScreen';
import { READ_RETRY } from './readRetry';
import './donor.css';
import './intake.css';

const lineId = (appointmentId: string) => `intake-line-${appointmentId}`;

const STATUS_ICON: Readonly<Record<IntakeAppointmentResponse['status'], LucideIcon>> = {
  BOOKED: CalendarCheck,
  COMPLETED: CircleCheck,
  NO_SHOW: CircleX,
};

const FLAG_ICON: Readonly<Record<IntakeFlag, LucideIcon>> = {
  'profile-incomplete': TriangleAlert,
  'not-eligible-today': CircleAlert,
};

/** The state of a line, with an icon and its words: never colour alone. */
function StatusChip({ line }: { line: IntakeAppointmentResponse }) {
  return (
    <span className={`intake__chip intake__chip--${line.status === 'COMPLETED' ? 'done' : 'plain'}`}>
      <Icon icon={STATUS_ICON[line.status]} size={16} />
      {STATUS_LABEL[line.status]}
    </span>
  );
}

/** What stands in the way of recording the donation of a line that still waits, as text with an icon. */
function Flags({ line }: { line: IntakeAppointmentResponse }) {
  const flags = flagsOf(line);
  if (flags.length === 0) return <span className="visually-hidden">Sin avisos</span>;
  return (
    <ul className="intake__flags">
      {flags.map((flag) => (
        <li key={flag}>
          <span className="intake__chip intake__chip--flag">
            <Icon icon={FLAG_ICON[flag]} size={16} />
            {FLAG_LABEL[flag]}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The hour of the line, a target for the focus once "Cargar más" has added lines. */
function Hour({ line }: { line: IntakeAppointmentResponse }) {
  return (
    <span id={lineId(line.appointmentId)} className="intake__hour" tabIndex={-1}>
      <time dateTime={line.startsAt}>{hourLabel(line)}</time>
    </span>
  );
}

/**
 * The code of a line, the same one the donor reads in «Mis citas»: the last 6 characters of the id of the appointment, or more
 * when another line of this list ends the same way (see referencesOf). Staff matches the code, then verifies the document.
 */
type Codes = ReadonlyMap<string, string>;

const codeOf = (line: IntakeAppointmentResponse, codes: Codes) => codes.get(line.appointmentId) ?? appointmentReference(line.appointmentId);

/** The code, grouped and spelled for a screen reader; longer than the default, it says another line ends the same way. */
function Reference({ line, codes }: { line: IntakeAppointmentResponse; codes: Codes }) {
  const code = codeOf(line, codes);
  return (
    <span className="intake__ref">
      <CodeValue code={code} />
      {isExtended(code) && <span className="intake__ref-note">{COLLISION_NOTE}</span>}
    </span>
  );
}

interface Actions {
  /**
   * The moment the screen last read the clock of the device. A line is "today" when its own day, in Ecuador, is the day of this
   * moment: the donation is recorded on the day of the appointment only, whichever day is selected.
   */
  now: Date;
  codes: Codes;
  onRecord: (line: IntakeAppointmentResponse) => void;
  /** Absent for a role that may not confirm a blood type: then no line offers it. */
  onConfirmType?: (line: IntakeAppointmentResponse) => void;
}

/** «Confirmar tipo de sangre» of the donor of a line, on every line: the list does not say whether the type is confirmed. */
function TypeAction({ line, actions }: { line: IntakeAppointmentResponse; actions: Actions }) {
  if (!actions.onConfirmType) return null;
  return (
    <Button variant="secondary" onClick={() => actions.onConfirmType?.(line)}>
      Confirmar tipo de sangre{' '}
      <span className="visually-hidden">
        de la cita de las {hourLabel(line)}, {codeName(codeOf(line, actions.codes))}
      </span>
    </Button>
  );
}

/**
 * The action of a line: «Registrar donación» for a booked line of today, otherwise the reason there is none (another day, a flag
 * of the service) and nothing for a closed line. The name of the button carries the hour and the code, so a list of buttons is
 * told apart.
 */
function LineAction({ line, actions }: { line: IntakeAppointmentResponse; actions: Actions }) {
  const availability = recordAvailability(line, lineIsToday(line, actions.now));
  if (availability.kind === 'none') return null;
  if (availability.kind === 'available') {
    return (
      <Button variant="secondary" onClick={() => actions.onRecord(line)}>
        Registrar donación{' '}
        <span className="visually-hidden">
          de la cita de las {hourLabel(line)}, {codeName(codeOf(line, actions.codes))}
        </span>
      </Button>
    );
  }
  return <p className="intake__why">{availability.text}</p>;
}

function columnsFor(actions: Actions): ReadonlyArray<TableColumn<IntakeAppointmentResponse>> {
  return [
    { key: 'hour', header: 'Hora (Ecuador)', render: (line) => <Hour line={line} /> },
    { key: 'ref', header: 'Cita', render: (line) => <Reference line={line} codes={actions.codes} /> },
    { key: 'status', header: 'Estado', render: (line) => <StatusChip line={line} /> },
    { key: 'flags', header: 'Avisos', render: (line) => <Flags line={line} /> },
    {
      key: 'action',
      header: 'Acción',
      render: (line) => (
        <div className="intake__actions">
          <LineAction line={line} actions={actions} />
          <TypeAction line={line} actions={actions} />
        </div>
      ),
    },
  ];
}

/** One line on a narrow screen: the same facts, stacked, with the action at the bottom. */
function LineCard({ line, actions }: { line: IntakeAppointmentResponse; actions: Actions }) {
  const action = recordAvailability(line, lineIsToday(line, actions.now)).kind !== 'none';
  return (
    <Card
      as="article"
      className="intake__card"
      headingLevel={2}
      heading={<Hour line={line} />}
      footer={
        action || actions.onConfirmType ? (
          <div className="intake__actions">
            <LineAction line={line} actions={actions} />
            <TypeAction line={line} actions={actions} />
          </div>
        ) : undefined
      }
    >
      <p className="intake__card-ref">
        <span aria-hidden="true">Cita </span>
        <Reference line={line} codes={actions.codes} />
      </p>
      <p className="intake__card-status">
        <StatusChip line={line} />
      </p>
      <Flags line={line} />
    </Card>
  );
}

/** What the screen says after the dialog closed: the result, in the one live region. */
interface Notice {
  tone: 'success' | 'info' | 'warning';
  text: string;
}

/** Where the focus goes when the dialog ended with something to read: the line that was acted on, or the title. */
const HEADING_TARGET = '#heading';

// The dialog is only needed once the staff member asks to record a donation: a chunk of its own.
const RecordDonationDialog = lazy(() => import('./intake/RecordDonationDialog').then((module) => ({ default: module.RecordDonationDialog })));
const ConfirmBloodTypeDialog = lazy(() => import('./bloodType/ConfirmBloodTypeDialog').then((module) => ({ default: module.ConfirmBloodTypeDialog })));

/** The intake of a donation point (HU-11): the appointments of a point and day, for recruitment staff. */
export function StaffIntake() {
  const api = useApi();
  const { state, login } = useAuth();
  const mayConfirmType = state.status === 'authenticated' && effectiveRoles(state.session.roles).includes('recruitment');
  // The line whose donor's blood type is being confirmed. In memory only: the donor id never goes to the URL of the page.
  const [typing, setTyping] = useState<IntakeAppointmentResponse | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const wide = useWideScreen();
  // The days are counted from the clock of the device (never while rendering): read when the screen opens, when the staff member
  // chooses something, when the window comes back to the foreground and at the midnight of Ecuador, so a screen left open
  // overnight turns to the new day by itself. The API reads its own clock and answers 400 for a day it does not accept.
  const { now, refresh: refreshNow } = useEcuadorClock();
  const days = useMemo(() => intakeDays(now), [now]);
  const [dayKey, setDayKey] = useState<IntakeDayKey>('today');
  const [chosenPoint, setChosenPoint] = useState('');
  // Where the focus goes once "Cargar más" has added lines (the first new one) or a dialog has ended: a line, or the title. A new
  // object per request, so asking for the same place twice moves the focus twice; the effect below uses it once.
  const [focusRequest, setFocusRequest] = useState<{ target: string } | null>(null);
  // The list (point and day) that could not be read again before "Cargar más" (see loadMore); another list is another story.
  const [refreshFailedFor, setRefreshFailedFor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  // The line whose donation is being confirmed, what the screen says about the last result, and the keys of the intents (in
  // memory only: they survive a closed dialog so a retry after a lost answer reuses the same one).
  const [recording, setRecording] = useState<IntakeAppointmentResponse | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [intents] = useState(createRecordIntents);

  const pointsQuery = useInfiniteQuery({
    // The same query as the staff points screen, so both share one cache entry and one invalidation.
    queryKey: ['donation-points', 'staff'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => listDonationPoints(api, { page: pageParam, size: POINTS_PAGE_SIZE }),
    getNextPageParam: (last) => (last.data.hasNext ? last.data.page + 1 : undefined),
    staleTime: POINTS_STALE_TIME_MS,
    ...READ_RETRY,
  });
  const points = useMemo(() => (pointsQuery.data ? pointsOf(pointsQuery.data.pages.map((page) => page.data)) : []), [pointsQuery.data]);
  // A choice needs every point: the rest of the pages is read as soon as the first arrives (a request after another, no timer).
  const { hasNextPage: morePoints, isFetchingNextPage: fetchingPoints, isFetchNextPageError: pointsPageFailed, fetchNextPage: fetchMorePoints } = pointsQuery;
  useEffect(() => {
    if (morePoints && !fetchingPoints && !pointsPageFailed) void fetchMorePoints();
  }, [morePoints, fetchingPoints, pointsPageFailed, fetchMorePoints]);
  const pointsReady = pointsQuery.data !== undefined && !morePoints;

  // A single open point needs no choice; otherwise nothing is chosen until the staff member does it. Nothing is remembered.
  const onlyPoint = pointsReady && points.length === 1 ? points[0].id : '';
  const pointId = points.some((point) => point.id === chosenPoint) ? chosenPoint : onlyPoint;
  const date = days.find((day) => day.key === dayKey)?.date ?? days[1].date;
  const listKey = `${pointId}|${date}`;

  const list = useInfiniteQuery({
    queryKey: [...INTAKE_QUERY_KEY, pointId, date],
    enabled: pointId !== '',
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => listIntakeAppointments(api, pointId, date, pageParam, INTAKE_PAGE_SIZE_DEFAULT, signal),
    getNextPageParam: (last) => (last.data.hasNext ? last.data.page + 1 : undefined),
    staleTime: INTAKE_STALE_TIME_MS,
    ...READ_RETRY,
  });
  const lines = useMemo(() => (list.data ? intakeLinesOf(list.data.pages.map((page) => page.data)) : []), [list.data]);
  const codes = useMemo(() => referencesOf(lines.map((line) => line.appointmentId)), [lines]);
  const listFailure = list.error ? intakeFailure(list.error) : undefined;
  const age = oldestDataAge([
    ...(pointsQuery.data?.pages.map((page) => page.dataAgeSeconds) ?? []),
    ...(list.data?.pages.map((page) => page.dataAgeSeconds) ?? []),
  ]);

  // Focus is moved before the browser paints, so it is already in place when the view changes (and tests can rely on it).
  useLayoutEffect(() => {
    heading.current?.focus();
  }, []);

  // A passive effect on purpose: when a dialog ends, Modal gives the focus back to the button that opened it in the cleanup of its
  // own effect, and this one runs after it, so the focus ends on the line (the button may be gone: the line is completed).
  useEffect(() => {
    if (focusRequest === null) return;
    const { target } = focusRequest;
    (target === HEADING_TARGET ? heading.current : (document.getElementById(lineId(target)) ?? heading.current))?.focus();
  }, [focusRequest]);

  /**
   * «Registrar donación»: the clock of the device is read again at this moment, not trusted from the last render. A screen left
   * open past the midnight of Ecuador, in a tab that slept, must not open a confirmation for a line that is not today any more.
   */
  const startRecording = useCallback(
    (line: IntakeAppointmentResponse) => {
      const fresh = refreshNow();
      if (lineIsToday(line, fresh)) {
        setNotice(null);
        setRecording(line);
        return;
      }
      // The new day replaces the list, so the line the person pressed is gone: the focus goes to the title.
      setNotice({ tone: 'warning', text: NEW_DAY_TEXT });
      setFocusRequest({ target: HEADING_TARGET });
    },
    [refreshNow],
  );

  function closeRecording(outcome: RecordOutcome) {
    const line = recording;
    setRecording(null);
    if (outcome.kind === 'dismissed' || line === null) return;
    setNotice({ tone: outcome.kind === 'recorded' ? 'success' : outcome.tone, text: outcome.notice });
    if (outcome.kind === 'refresh' && outcome.failure.kind === 'appointment-not-today') refreshNow();
    // A line that may disappear after the list is read again (cancelled, gone) leaves the focus on the title.
    const stays = outcome.kind === 'recorded' || outcome.failure.kind === 'donation-already-recorded' || outcome.failure.kind === 'appointment-not-today';
    setFocusRequest({ target: stays ? line.appointmentId : HEADING_TARGET });
  }

  function refreshList() {
    setNotice(null);
    refreshNow();
    void list.refetch();
  }

  const actions = useMemo<Actions>(
    () => ({ now, codes, onRecord: startRecording, onConfirmType: mayConfirmType ? setTyping : undefined }),
    [now, codes, startRecording, mayConfirmType],
  );
  const columns = useMemo(() => columnsFor(actions), [actions]);

  async function loadMore() {
    // The pages are read by offset: a line cancelled since the list was read would move the next page up and hide one line.
    // When what is loaded may be out of date it is read again first (all its pages, from the first), then the next one.
    setRefreshFailedFor(null);
    setLoadingMore(true);
    try {
      let loaded = list.data;
      // Checked against the clock now: the flag of the query is only updated by a timer.
      if (list.isStale || Date.now() - list.dataUpdatedAt >= INTAKE_STALE_TIME_MS) {
        const fresh = await list.refetch();
        if (fresh.isError) {
          setRefreshFailedFor(listKey);
          return;
        }
        loaded = fresh.data;
      }
      const before = loaded ? intakeLinesOf(loaded.pages.map((page) => page.data)).length : lines.length;
      const result = await list.fetchNextPage();
      const after = result.data ? intakeLinesOf(result.data.pages.map((page) => page.data)) : [];
      if (!result.isError && after.length > before) {
        setFocusRequest({ target: after[before].appointmentId });
      }
    } finally {
      setLoadingMore(false);
    }
  }

  // A page that could not be read, or a list that could not be read again before the next page: said in the one live region.
  const moreFailed = list.isFetchNextPageError || refreshFailedFor === listKey;

  const loadingPoints = pointsQuery.data === undefined && !pointsQuery.error;
  const loadingList = pointId !== '' && list.data === undefined && !list.error;
  // The one live region of the view: it is always mounted, and says what is loading and then how many appointments there are.
  const statusText = loadingPoints
    ? 'Cargando los puntos…'
    : loadingList
      ? 'Cargando las citas…'
      : list.data
        ? resultSummary(lines.length, dayKey, list.hasNextPage)
        : '';

  return (
    <div className="donor-page intake-page">
      <h1 ref={heading} tabIndex={-1}>
        Recepción de donantes
      </h1>
      <p>
        <Link to="/staff">Volver al portal del personal</Link>
      </p>
      <p className="donor-note">Los horarios son hora de Ecuador. {IDENTIFY_IN_PERSON}</p>

      {/* The one live region of the view: what is loading, how many lines there are, and the errors of a later page, so none of
          them is a second region. */}
      <div role="status" className="intake__status">
        {notice ? (
          <Alert tone={notice.tone} live={false}>
            <p>{notice.text}</p>
          </Alert>
        ) : (
          <p className="intake__status-text">
            {(loadingPoints || loadingList) && <span className="ui-loading__spinner" aria-hidden="true" />}
            {statusText}
          </p>
        )}
        {pointsPageFailed && (
          <Alert tone="danger" live={false}>
            <p>{POINTS_PAGE_ERROR}</p>
          </Alert>
        )}
        {moreFailed && (
          <Alert tone="danger" live={false}>
            <p>{LOAD_MORE_INTAKE_ERROR}</p>
          </Alert>
        )}
      </div>
      {pointsPageFailed && (
        <div>
          <Button variant="secondary" loading={fetchingPoints} onClick={() => void fetchMorePoints()}>
            Reintentar cargar los puntos
          </Button>
        </div>
      )}

      {pointsQuery.data === undefined && pointsQuery.error && (
        <div className="donor-state">
          <ErrorState
            title="No pudimos cargar los puntos"
            detail={intakePointsErrorMessage(pointsQuery.error)}
            onRetry={isTransient(statusOf(pointsQuery.error)) ? () => void pointsQuery.refetch() : undefined}
          />
          {needsNewSignIn(statusOf(pointsQuery.error)) && <Button onClick={() => void login(STAFF_INTAKE_PATH)}>Ingresar de nuevo</Button>}
        </div>
      )}

      {pointsReady && points.length === 0 && (
        <EmptyState
          title="No hay puntos de donación abiertos."
          description="Cuando haya un punto abierto, sus citas aparecerán aquí."
          action={<ButtonLink to="/staff/points">Gestión de puntos</ButtonLink>}
        />
      )}

      {pointsQuery.data !== undefined && points.length > 0 && (
        <div className="intake__controls">
          <Select
            label="Punto de donación"
            value={pointId}
            onChange={(event) => {
              refreshNow();
              setNotice(null);
              setChosenPoint(event.target.value);
            }}
          >
            {onlyPoint === '' && <option value="">Elige un punto</option>}
            {points.map((point) => (
              <option key={point.id} value={point.id}>
                {pointOptionLabel(point, points)}
              </option>
            ))}
          </Select>
          <fieldset className="intake__days">
            <legend>Día</legend>
            <div className="intake__day-options">
              {DAY_KEYS.map((key) => (
                <div className="choice" key={key}>
                  <input
                    className="choice__input"
                    type="radio"
                    name="intake-day"
                    id={`intake-day-${key}`}
                    value={key}
                    checked={dayKey === key}
                    onChange={() => {
                      refreshNow();
                      setNotice(null);
                      setDayKey(key);
                    }}
                  />
                  <label className="choice__label" htmlFor={`intake-day-${key}`}>
                    {DAY_LABEL[key]}
                  </label>
                </div>
              ))}
            </div>
          </fieldset>
        </div>
      )}

      {pointsReady && points.length > 0 && pointId === '' && <p className="donor-note">{CHOOSE_POINT}</p>}

      {listFailure && !list.data && (
        <div className="donor-state">
          <ErrorState
            title="No pudimos cargar las citas"
            detail={intakeListErrorMessage(listFailure)}
            onRetry={
              canRetryList(listFailure)
                ? () => {
                    refreshNow();
                    void list.refetch();
                  }
                : undefined
            }
          />
          {listFailure.kind === 'session-expired' && <Button onClick={() => void login(STAFF_INTAKE_PATH)}>Ingresar de nuevo</Button>}
        </div>
      )}

      {list.data && (
        <section aria-labelledby="intake-list-title" className="intake__list">
          <div className="intake__list-head">
            <h2 id="intake-list-title">{dayHeading(date)}</h2>
            <Button variant="secondary" loading={list.isFetching && !loadingMore} onClick={refreshList}>
              Actualizar
            </Button>
          </div>
          {age !== undefined && <p className="donor-freshness">Actualizado hace {age} s.</p>}

          {lines.length === 0 ? (
            <EmptyState title={NO_APPOINTMENTS} description={NO_APPOINTMENTS_DETAIL} />
          ) : wide ? (
            <Table
              caption={dayHeading(date)}
              captionHidden
              className="intake__table"
              columns={columns}
              rows={lines}
              getRowKey={(line) => line.appointmentId}
              rowHeaderKey="hour"
            />
          ) : (
            <ul className="intake__cards">
              {lines.map((line) => (
                <li key={line.appointmentId}>
                  <LineCard line={line} actions={actions} />
                </li>
              ))}
            </ul>
          )}

          {list.hasNextPage && (
            <div className="intake__more">
              <Button variant="secondary" loading={loadingMore} onClick={() => void loadMore()}>
                Cargar más
              </Button>
            </div>
          )}
        </section>
      )}

      {typing !== null && (
        <Suspense fallback={null}>
          <ConfirmBloodTypeDialog
            donorId={typing.donorId}
            returnTo={STAFF_INTAKE_PATH}
            subject={
              <>
                Cita de las {hourLabel(typing)} · <CodeValue code={codeOf(typing, codes)} />
              </>
            }
            onClose={(confirmed) => {
              setTyping(null);
              if (confirmed) setNotice({ tone: 'success', text: CONFIRMED_TEXT });
            }}
          />
        </Suspense>
      )}

      {recording !== null && (
        <Suspense fallback={null}>
          <RecordDonationDialog
            line={recording}
            code={codeOf(recording, codes)}
            pointName={points.find((point) => point.id === pointId)?.name ?? ''}
            intents={intents}
            onClose={closeRecording}
          />
        </Suspense>
      )}
    </div>
  );
}
