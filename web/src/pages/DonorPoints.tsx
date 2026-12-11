import { useInfiniteQuery } from '@tanstack/react-query';
import {
  effectiveRoles,
  formatEcuadorHour,
  groupSlotsByDay,
  listDonationPoints,
  summarizeSchedule,
  type PointResponse,
} from '@yawar/shared';
import { useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router';
import { useApi } from '../api/context';
import { useAuth } from '../auth/context';
import { Alert, Button, buttonClassName, Card, EmptyState, ErrorState, LoadingState } from '../ui';
import { isTransient, needsNewSignIn, statusOf } from './donorMessages';
import {
  directionsUrl,
  LOAD_MORE_ERROR,
  oldestDataAge,
  POINT_TYPE_LABEL,
  POINTS_PAGE_SIZE,
  pointsErrorMessage,
  pointsOf,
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
              <dt>{line.days}</dt>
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
              <span className="point__day">{day.label}</span>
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
            Cómo llegar{' '}
            <span className="visually-hidden">a {point.name} (abre OpenStreetMap en una pestaña nueva)</span>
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
  // Index of the first point that "Cargar más" will add: the focus moves there once it is on the page.
  const focusFrom = useRef<number | null>(null);

  const { data, error, refetch, fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError } = useInfiniteQuery({
    queryKey: ['donation-points'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => listDonationPoints(api, { page: pageParam, size: POINTS_PAGE_SIZE }),
    getNextPageParam: (last) => (last.data.hasNext ? last.data.page + 1 : undefined),
    retry: (failures, failure) => failures < 1 && isTransient(statusOf(failure)),
  });

  const points = useMemo(() => (data ? pointsOf(data.pages.map((page) => page.data)) : []), [data]);
  const age = data ? oldestDataAge(data.pages.map((page) => page.dataAgeSeconds)) : undefined;
  const isDonor = state.status === 'authenticated' && effectiveRoles(state.session.roles).includes('donor');

  useEffect(() => {
    heading.current?.focus();
  }, []);

  // The button that was pressed may disappear (last page): the focus goes to the first point it added.
  useEffect(() => {
    const from = focusFrom.current;
    if (from === null || points.length <= from) return;
    focusFrom.current = null;
    document.getElementById(headingId(points[from].id))?.parentElement?.focus();
  }, [points]);

  function loadMore() {
    focusFrom.current = points.length;
    void fetchNextPage();
  }

  return (
    <div className="donor-page points-page">
      <h1 ref={heading} tabIndex={-1}>
        Puntos de donación
      </h1>
      <p>
        <Link to={isDonor ? '/donor' : '/staff'}>{isDonor ? 'Volver al portal del donante' : 'Volver al portal del personal'}</Link>
      </p>
      <p className="donor-note">Los horarios son hora de Ecuador. Pronto podrás reservar desde aquí.</p>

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
              <p>{LOAD_MORE_ERROR}</p>
            </Alert>
          )}
          {hasNextPage && (
            <div className="points-more">
              <Button variant="secondary" loading={isFetchingNextPage} onClick={loadMore}>
                Cargar más
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
