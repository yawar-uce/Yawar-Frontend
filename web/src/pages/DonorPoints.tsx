import { useInfiniteQuery } from '@tanstack/react-query';
import {
  effectiveRoles,
  formatEcuadorHour,
  groupSlotsByDay,
  listDonationPoints,
  summarizeSchedule,
  type PointResponse,
} from '@yawar/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useApi } from '../api/context';
import { useAuth } from '../auth/context';
import { Alert, Button, buttonClassName, Card, EmptyState, ErrorState, LoadingState } from '../ui';
import { isTransient, needsNewSignIn, statusOf } from './donorMessages';
import {
  capitalizeFirst,
  directionsUrl,
  LOAD_MORE_ERROR,
  NO_NEW_POINTS,
  oldestDataAge,
  POINT_TYPE_LABEL,
  POINTS_PAGE_SIZE,
  POINTS_STALE_TIME_MS,
  pointsErrorMessage,
  pointsOf,
  retryDelayMs,
  seatsLabel,
  validityLabel,
} from './pointsView';
import './donor.css';
import './points.css';

const headingId = (pointId: string) => `point-${pointId}`;

/** One point: where it is, when it opens and the places left in the next days. Nothing here books yet (YAW-239). */
function PointCard({ point }: { point: PointResponse }) {
  const schedule = summarizeSchedule(point.schedules);
  const days = groupSlotsByDay(point.freeSlots.filter((slot) => slot.free > 0));
  const validity = validityLabel(point);
  const directions = directionsUrl(point.lat, point.lon);

  return (
    <Card
      as="article"
      className="point"
      headingLevel={2}
      headingProps={{ tabIndex: -1 }}
      heading={<span id={headingId(point.id)}>{point.name}</span>}
    >
      <p className="point__meta">
        <span className="point__type">{POINT_TYPE_LABEL[point.type]}</span>
        {validity && <span>{validity}</span>}
      </p>
      <p className="point__address">{point.address}</p>

      <h3 className="point__subtitle">Horario semanal (hora de Ecuador)</h3>
      {schedule.length === 0 ? (
        <p>Este punto aún no tiene horario.</p>
      ) : (
        <dl className="point__schedule">
          {schedule.map((line) => (
            <div key={line.days}>
              <dt>{capitalizeFirst(line.days)}</dt>
              <dd>{line.windows.join(', ')}</dd>
            </div>
          ))}
        </dl>
      )}

      <h3 className="point__subtitle">Cupos de los próximos días</h3>
      {days.length === 0 ? (
        <p>{seatsLabel(0)} en los próximos días.</p>
      ) : (
        <ul className="point__days">
          {days.map((day) => (
            <li key={day.key}>
              <span className="point__day">{capitalizeFirst(day.label)}</span>
              <ul className="point__slots">
                {day.slots.map((slot) => (
                  <li key={slot.id}>
                    <span className="point__time">{formatEcuadorHour(slot.startsAt)}</span>
                    <span className="visually-hidden">: </span>
                    <span className="point__seats">{seatsLabel(slot.free)}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}

      {directions && (
        <p className="point__directions">
          <a className={buttonClassName({ variant: 'secondary' })} href={directions} target="_blank" rel="noopener noreferrer">
            Ver en el mapa{' '}
            <span className="visually-hidden">de {point.name} (abre OpenStreetMap en una pestaña nueva)</span>
          </a>
        </p>
      )}
    </Card>
  );
}

/** The open donation points with their schedule and free slots (HU-06). Any signed-in role may read them. */
export function DonorPoints() {
  const api = useApi();
  const { state, login } = useAuth();
  const heading = useRef<HTMLHeadingElement>(null);
  // The message that follows "Cargar más" when there is no new point to go to (the load failed, or held only repeats).
  const status = useRef<HTMLParagraphElement>(null);
  // Where the focus goes once the result of "Cargar más" is on the page: a point (by id) or the status message. Read once.
  const focusTarget = useRef<{ pointId: string } | 'status' | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  const [onlyRepeats, setOnlyRepeats] = useState(false);

  const { data, error, refetch, fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError } = useInfiniteQuery({
    queryKey: ['donation-points'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => listDonationPoints(api, { page: pageParam, size: POINTS_PAGE_SIZE }),
    getNextPageParam: (last) => (last.data.hasNext ? last.data.page + 1 : undefined),
    staleTime: POINTS_STALE_TIME_MS,
    retry: (failures, failure) => failures < 1 && isTransient(statusOf(failure)),
    retryDelay: (failures, failure) => retryDelayMs(failures, failure),
  });

  const points = useMemo(() => (data ? pointsOf(data.pages.map((page) => page.data)) : []), [data]);
  const age = data ? oldestDataAge(data.pages.map((page) => page.dataAgeSeconds)) : undefined;
  const isDonor = state.status === 'authenticated' && effectiveRoles(state.session.roles).includes('donor');

  useEffect(() => {
    heading.current?.focus();
  }, []);

  // The button that was pressed may disappear (last page) and would leave the focus on the page: it goes to the first point
  // the page added, or to the message that says why there is none. The target is used once, so a later change of the list
  // never takes the focus.
  useEffect(() => {
    const target = focusTarget.current;
    focusTarget.current = null;
    if (target === null) return;
    const element = target === 'status' ? status.current : document.getElementById(headingId(target.pointId))?.parentElement;
    (element ?? heading.current)?.focus();
  }, [focusTick]);

  async function loadMore() {
    const before = points.length;
    setOnlyRepeats(false);
    const result = await fetchNextPage();
    const after = result.data ? pointsOf(result.data.pages.map((page) => page.data)) : [];
    if (!result.isError && after.length > before) {
      focusTarget.current = { pointId: after[before].id };
    } else {
      focusTarget.current = 'status';
      setOnlyRepeats(!result.isError);
    }
    setFocusTick((tick) => tick + 1);
  }

  return (
    <div className="donor-page points-page">
      <h1 ref={heading} tabIndex={-1}>
        Puntos de donación
      </h1>
      <p>
        <Link to={isDonor ? '/donor' : '/staff'}>{isDonor ? 'Volver al portal del donante' : 'Volver al portal del personal'}</Link>
      </p>
      <p className="donor-note">
        Los horarios son hora de Ecuador.{isDonor ? ' Pronto podrás reservar desde aquí.' : ''}
      </p>

      {!data && !error && <LoadingState label="Cargando los puntos…" />}

      {!data && error && (
        <div className="donor-state">
          <ErrorState
            title="No pudimos cargar los puntos"
            detail={pointsErrorMessage(error)}
            onRetry={isTransient(statusOf(error)) ? () => void refetch() : undefined}
          />
          {needsNewSignIn(statusOf(error)) && <Button onClick={() => void login('/donor/points')}>Ingresar de nuevo</Button>}
        </div>
      )}

      {data && (
        <>
          {age !== undefined && (
            <p className="donor-freshness" role="status">
              Actualizado hace {age} s.
            </p>
          )}

          {points.length === 0 ? (
            <EmptyState title="Aún no hay puntos de donación abiertos." description="Vuelve a revisar más tarde." />
          ) : (
            <ul className="points-list">
              {points.map((point) => (
                <li key={point.id}>
                  <PointCard point={point} />
                </li>
              ))}
            </ul>
          )}

          {isFetchNextPageError && (
            <Alert tone="danger">
              <p ref={status} tabIndex={-1} className="points-status">
                {LOAD_MORE_ERROR}
              </p>
            </Alert>
          )}
          {onlyRepeats && !isFetchNextPageError && (
            <p ref={status} tabIndex={-1} className="points-status" role="status">
              {NO_NEW_POINTS}
            </p>
          )}
          {hasNextPage && (
            <div className="points-more">
              <Button variant="secondary" loading={isFetchingNextPage} onClick={() => void loadMore()}>
                Cargar más
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
