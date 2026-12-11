import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  effectiveRoles,
  ecuadorDayKey,
  getDonationPoint,
  getMyDonorProfile,
  listDonationPoints,
  summarizeSchedule,
  type FreeSlot,
  type PointResponse,
} from '@yawar/shared';
import { withPreferredFirst } from '@yawar/shared/preferredPoint';
import { Star } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useApi } from '../api/context';
import { useAuth } from '../auth/context';
import { Alert, Button, buttonClassName, Card, EmptyState, ErrorState, Icon, LoadingState } from '../ui';
import type { BookingOutcome } from './booking/BookingDialog';
import { createBookingIntents, DONATION_POINTS_QUERY_KEY } from './booking/bookingFlow';
import { bookedText } from './booking/bookingMessages';
import { EligibilityNotice } from './booking/EligibilityNotice';
import { SlotPicker } from './booking/SlotPicker';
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
  PREFERRED_POINT_MARK,
  retryDelayMs,
  validityLabel,
} from './pointsView';
import './donor.css';
import './points.css';

// The confirmation dialog is only needed once a donor picks a slot, so it is a chunk of its own.
const BookingDialog = lazy(() => import('./booking/BookingDialog').then((module) => ({ default: module.BookingDialog })));

const headingId = (pointId: string) => `point-${pointId}`;

/** The slot the donor picked (step 1 of booking) and the point it belongs to. */
interface Chosen {
  point: PointResponse;
  slot: FreeSlot;
}

/** What the page says after a booking dialog closed. `link` offers "Mis citas". */
interface Notice {
  tone: 'success' | 'warning';
  text: string;
  link: boolean;
}

/** One point: where it is, when it opens and the places left in the next days; a donor can book one of them. */
function PointCard({
  point,
  canBook,
  preferred,
  onPick,
}: {
  point: PointResponse;
  canBook: boolean;
  /** The donor chose this point in the profile: it is listed first and says so. */
  preferred: boolean;
  onPick: (point: PointResponse, slot: FreeSlot) => void;
}) {
  const schedule = summarizeSchedule(point.schedules);
  const validity = validityLabel(point);
  const directions = directionsUrl(point.lat, point.lon);

  const weekly = (
    <>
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
    </>
  );
  const slots = (
    <>
      <h3 className="point__subtitle">Cupos de los próximos días</h3>
      <SlotPicker point={point} action={canBook ? 'Reservar' : undefined} onPick={(slot) => onPick(point, slot)} />
    </>
  );

  return (
    <Card
      as="article"
      className="point"
      headingLevel={2}
      headingProps={{ tabIndex: -1 }}
      heading={<span id={headingId(point.id)}>{point.name}</span>}
    >
      {preferred && (
        // Text with an icon: the mark never depends on colour. Static, inside the card, so it adds no live region.
        <p className="point__preferred">
          <Icon icon={Star} size={16} />
          <span>{PREFERRED_POINT_MARK}</span>
        </p>
      )}
      <p className="point__meta">
        <span className="point__type">{POINT_TYPE_LABEL[point.type]}</span>
        {validity && <span>{validity}</span>}
      </p>
      <p className="point__address">{point.address}</p>

      {/* A donor came to book: on a phone the slots come before the weekly schedule, so they are not below a long list. */}
      {canBook ? slots : weekly}
      {canBook ? weekly : slots}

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

/** Where the focus goes once the page has changed: a point (by id), the message of "Cargar más", or the slots of a day. */
type FocusTarget = { pointId: string } | 'status' | { slotsOf: { pointId: string; day: string } } | null;

/**
 * The open donation points with their schedule and free slots (HU-06). Any signed-in role may read them; a donor may also
 * book one of the free slots (HU-07): choose the slot here, confirm in the dialog, read the result.
 */
export function DonorPoints() {
  const api = useApi();
  const { state, login } = useAuth();
  const queryClient = useQueryClient();
  const heading = useRef<HTMLHeadingElement>(null);
  // The message that follows "Cargar más" when there is no new point to go to (the load failed, or held only repeats).
  const status = useRef<HTMLParagraphElement>(null);
  // Read once, by the effect that follows a change of the page.
  const focusTarget = useRef<FocusTarget>(null);
  const [focusTick, setFocusTick] = useState(0);
  const [onlyRepeats, setOnlyRepeats] = useState(false);
  // The Idempotency-Key of the booking in progress lives here, in memory, for as long as the page does.
  const [intents] = useState(() => createBookingIntents());
  const [picked, setPicked] = useState<Chosen | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  const { data, error, refetch, fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError } = useInfiniteQuery({
    queryKey: DONATION_POINTS_QUERY_KEY,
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

  // The preferred point of the profile (YAW-248) goes first. The profile is the one of «Mi perfil» (same query), read only for a
  // donor; a point that is not on the pages loaded so far is read by its id. A closed point answers 404 and is simply not
  // shown, and so does any failure of these two reads: the list of points never waits for them nor depends on them.
  const profile = useQuery({
    queryKey: ['donors', 'me'],
    queryFn: () => getMyDonorProfile(api),
    enabled: isDonor,
    staleTime: POINTS_STALE_TIME_MS,
    retry: false,
  });
  const preferredId = profile.data?.data.preferredPointId ?? null;
  const loadedPreferred = preferredId === null ? undefined : points.find((point) => point.id === preferredId);
  const lookup = useQuery({
    queryKey: [...DONATION_POINTS_QUERY_KEY, 'preferred', preferredId],
    queryFn: ({ signal }) => getDonationPoint(api, String(preferredId), signal),
    enabled: data !== undefined && preferredId !== null && loadedPreferred === undefined,
    staleTime: POINTS_STALE_TIME_MS,
    retry: false,
  });
  const preferred = loadedPreferred ?? (preferredId === null ? undefined : lookup.data?.data);
  const shown = useMemo(() => withPreferredFirst(points, preferred), [points, preferred]);

  useEffect(() => {
    heading.current?.focus();
  }, []);

  // The button that was pressed may disappear (last page, or a slot that is gone) and would leave the focus on the page: it
  // goes to a point, to the message that says why there is none, or to the slots of the same day. The target is used once,
  // so a later change of the list never takes the focus.
  useEffect(() => {
    const target = focusTarget.current;
    focusTarget.current = null;
    if (target === null) return;
    let element: HTMLElement | null | undefined;
    if (target === 'status') {
      element = status.current;
    } else if ('slotsOf' in target) {
      const { pointId, day } = target.slotsOf;
      const ofPoint = `[data-slot-point="${pointId}"]`;
      element =
        document.querySelector<HTMLElement>(`${ofPoint}[data-slot-day="${day}"]`) ??
        document.querySelector<HTMLElement>(ofPoint) ??
        document.getElementById(headingId(pointId))?.parentElement;
    } else {
      element = document.getElementById(headingId(target.pointId))?.parentElement;
    }
    (element ?? heading.current)?.focus();
  }, [focusTick]);

  function moveFocusTo(target: Exclude<FocusTarget, null>) {
    focusTarget.current = target;
    setFocusTick((tick) => tick + 1);
  }

  async function loadMore() {
    // What the donor already sees, the preferred point included: only a point that was not on screen is worth the focus.
    const known = new Set(shown.map((point) => point.id));
    setOnlyRepeats(false);
    const result = await fetchNextPage();
    const after = result.data ? pointsOf(result.data.pages.map((page) => page.data)) : [];
    const firstNew = after.find((point) => !known.has(point.id));
    if (!result.isError && firstNew) {
      moveFocusTo({ pointId: firstNew.id });
    } else {
      setOnlyRepeats(!result.isError);
      moveFocusTo('status');
    }
  }

  // Step 1 of booking: the donor chose a slot. Another slot than the one of the last confirmation is another intent.
  function choose(point: PointResponse, slot: FreeSlot) {
    intents.switchTo(slot.id);
    setNotice(null);
    setPicked({ point, slot });
  }

  async function closeBooking(outcome: BookingOutcome) {
    const closed = picked;
    setPicked(null);
    if (closed === null) return;
    const { point, slot } = closed;

    if (outcome.kind === 'booked') {
      setNotice({ tone: 'success', text: bookedText(point.name, outcome.appointment.startsAt), link: true });
      moveFocusTo({ pointId: point.id });
    } else if (outcome.kind === 'refresh') {
      setNotice({ tone: 'warning', text: outcome.notice, link: false });
      // The slots on screen are out of date: read them again, then put the focus on what is left of the same point and day.
      await queryClient.invalidateQueries({ queryKey: DONATION_POINTS_QUERY_KEY });
      moveFocusTo({ slotsOf: { pointId: point.id, day: ecuadorDayKey(slot.startsAt) } });
    }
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
        Los horarios son hora de Ecuador.{isDonor ? ' Elige un horario para reservar tu cita.' : ''}
      </p>

      {isDonor && <EligibilityNotice />}
      {/*
        What the page says after the dialog closed. The booked text was already announced by the status of the dialog, so its
        notice is visible but not live (a second announcement of the same sentence); the warning that the slots were read again
        is news, and goes in a live region mounted with the page, empty, and filled afterwards.
      */}
      <div role="status" className="booking-notice">
        {notice?.tone === 'warning' && (
          <Alert tone="warning" live={false}>
            <p>{notice.text}</p>
          </Alert>
        )}
      </div>
      <div className="booking-notice">
        {notice?.tone === 'success' && (
          <Alert tone="success" live={false}>
            <p>{notice.text}</p>
            {notice.link && <Link to="/donor/appointments">Ver mis citas</Link>}
          </Alert>
        )}
      </div>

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

          {shown.length === 0 ? (
            <EmptyState title="Aún no hay puntos de donación abiertos." description="Vuelve a revisar más tarde." />
          ) : (
            <ul className="points-list">
              {shown.map((point) => (
                <li key={point.id}>
                  <PointCard point={point} canBook={isDonor} preferred={point.id === preferredId} onPick={choose} />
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

      {isDonor && picked && (
        <Suspense fallback={null}>
          {/* One dialog per slot: another slot is another dialog, with its own state, never one reused by the browser. */}
          <BookingDialog
            key={picked.slot.id}
            point={picked.point}
            slot={picked.slot}
            intents={intents}
            onClose={(outcome) => void closeBooking(outcome)}
          />
        </Suspense>
      )}
    </div>
  );
}
