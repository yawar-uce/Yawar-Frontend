import { useInfiniteQuery } from '@tanstack/react-query';
import { listDonationPoints } from '@yawar/shared';
import { referenceLabel, referencesOf } from '@yawar/shared/appointmentReference';
import { INTAKE_PAGE_SIZE_DEFAULT, listIntakeAppointments, type IntakeAppointmentResponse } from '@yawar/shared/intake';
import { intakeDays, type IntakeDayKey } from '@yawar/shared/intakeDays';
import { intakeFailure } from '@yawar/shared/intakeFailure';
import { CalendarCheck, CircleAlert, CircleCheck, CircleX, TriangleAlert, type LucideIcon } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
  LOAD_MORE_INTAKE_ERROR,
  NO_APPOINTMENTS,
  NO_APPOINTMENTS_DETAIL,
  pointOptionLabel,
  POINTS_PAGE_ERROR,
  resultSummary,
  STAFF_INTAKE_PATH,
  STATUS_LABEL,
  type IntakeFlag,
} from './intakeView';
import { oldestDataAge, POINTS_PAGE_SIZE, POINTS_STALE_TIME_MS, pointsOf, retryDelayMs } from './pointsView';
import { useEcuadorClock } from './useEcuadorClock';
import { useWideScreen } from './useWideScreen';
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

const reference = (line: IntakeAppointmentResponse, codes: Codes) => (
  <span className="intake__ref">{referenceLabel(line.appointmentId, codes.get(line.appointmentId)?.length)}</span>
);

function columnsFor(codes: Codes): ReadonlyArray<TableColumn<IntakeAppointmentResponse>> {
  return [
    { key: 'hour', header: 'Hora (Ecuador)', render: (line) => <Hour line={line} /> },
    { key: 'ref', header: 'Cita', render: (line) => reference(line, codes) },
    { key: 'status', header: 'Estado', render: (line) => <StatusChip line={line} /> },
    { key: 'flags', header: 'Avisos', render: (line) => <Flags line={line} /> },
  ];
}

/** One line on a narrow screen: the same facts, stacked. */
function LineCard({ line, codes }: { line: IntakeAppointmentResponse; codes: Codes }) {
  return (
    <Card as="article" className="intake__card" headingLevel={2} heading={<Hour line={line} />}>
      <p className="intake__card-ref">{reference(line, codes)}</p>
      <p className="intake__card-status">
        <StatusChip line={line} />
      </p>
      <Flags line={line} />
    </Card>
  );
}

/** The intake of a donation point (HU-11): the appointments of a point and day, for recruitment staff. */
export function StaffIntake() {
  const api = useApi();
  const { login } = useAuth();
  const heading = useRef<HTMLHeadingElement>(null);
  const wide = useWideScreen();
  // The days are counted from the clock of the device (never while rendering): read when the screen opens, when the staff member
  // chooses something, when the window comes back to the foreground and at the midnight of Ecuador, so a screen left open
  // overnight turns to the new day by itself. The API reads its own clock and answers 400 for a day it does not accept.
  const { now, refresh: refreshNow } = useEcuadorClock();
  const days = useMemo(() => intakeDays(now), [now]);
  const [dayKey, setDayKey] = useState<IntakeDayKey>('today');
  const [chosenPoint, setChosenPoint] = useState('');
  // Where the focus goes once "Cargar más" has added lines: the first new one. Read once.
  const focusTarget = useRef<string | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  // The list (point and day) that could not be read again before "Cargar más" (see loadMore); another list is another story.
  const [refreshFailedFor, setRefreshFailedFor] = useState<string | null>(null);

  const pointsQuery = useInfiniteQuery({
    // The same query as the staff points screen, so both share one cache entry and one invalidation.
    queryKey: ['donation-points', 'staff'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => listDonationPoints(api, { page: pageParam, size: POINTS_PAGE_SIZE }),
    getNextPageParam: (last) => (last.data.hasNext ? last.data.page + 1 : undefined),
    staleTime: POINTS_STALE_TIME_MS,
    retry: (failures, failure) => failures < 1 && isTransient(statusOf(failure)),
    retryDelay: (failures, failure) => retryDelayMs(failures, failure),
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
    retry: (failures, failure) => failures < 1 && isTransient(statusOf(failure)),
    retryDelay: (failures, failure) => retryDelayMs(failures, failure),
  });
  const lines = useMemo(() => (list.data ? intakeLinesOf(list.data.pages.map((page) => page.data)) : []), [list.data]);
  const codes = useMemo(() => referencesOf(lines.map((line) => line.appointmentId)), [lines]);
  const columns = useMemo(() => columnsFor(codes), [codes]);
  const listFailure = list.error ? intakeFailure(list.error) : undefined;
  const age = oldestDataAge([
    ...(pointsQuery.data?.pages.map((page) => page.dataAgeSeconds) ?? []),
    ...(list.data?.pages.map((page) => page.dataAgeSeconds) ?? []),
  ]);

  // Focus is moved before the browser paints, so it is already in place when the view changes (and tests can rely on it).
  useLayoutEffect(() => {
    heading.current?.focus();
  }, []);

  useEffect(() => {
    const target = focusTarget.current;
    focusTarget.current = null;
    if (target === null) return;
    (document.getElementById(lineId(target)) ?? heading.current)?.focus();
  }, [focusTick]);

  async function loadMore() {
    // The pages are read by offset: a line cancelled since the list was read would move the next page up and hide one line.
    // When what is loaded may be out of date it is read again first (all its pages, from the first), then the next one.
    setRefreshFailedFor(null);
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
      focusTarget.current = after[before].appointmentId;
      setFocusTick((tick) => tick + 1);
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
        <p className="intake__status-text">
          {(loadingPoints || loadingList) && <span className="ui-loading__spinner" aria-hidden="true" />}
          {statusText}
        </p>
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
          <Select label="Punto de donación" value={pointId} onChange={(event) => { refreshNow(); setChosenPoint(event.target.value); }}>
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
          <h2 id="intake-list-title">{dayHeading(date)}</h2>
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
                  <LineCard line={line} codes={codes} />
                </li>
              ))}
            </ul>
          )}

          {list.hasNextPage && (
            <div className="intake__more">
              <Button variant="secondary" loading={list.isFetching} onClick={() => void loadMore()}>
                Cargar más
              </Button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
