import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { listMyAppointments, type AppointmentResponse } from '@yawar/shared';
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useApi } from '../api/context';
import { useAuth } from '../auth/context';
import { Alert, Button, ButtonLink, Card, EmptyState, ErrorState, LoadingState } from '../ui';
import {
  APPOINTMENTS_PAGE_SIZE,
  APPOINTMENTS_QUERY_KEY,
  APPOINTMENTS_STALE_TIME_MS,
  appointmentsErrorMessage,
  appointmentsOf,
  groupAppointments,
  isUpcoming,
  LOAD_MORE_APPOINTMENTS_ERROR,
  NO_NEW_APPOINTMENTS,
  statusLabel,
  whenLabel,
} from './appointmentsView';
import { canChange, canReschedule, REFRESHED_TEXT } from './appointments/appointmentActions';
import { AppointmentCode } from './appointments/AppointmentCode';
import type { CancelOutcome } from './appointments/CancelDialog';
import type { RescheduleOutcome } from './appointments/RescheduleDialog';
import { slotWhen } from './booking/bookingMessages';
import { isTransient, needsNewSignIn, statusOf } from './donorMessages';
import { oldestDataAge, retryDelayMs } from './pointsView';
import './appointments.css';
import './donor.css';

// The dialogs are only needed once the donor asks to change an appointment: a chunk of their own each.
const CancelDialog = lazy(() => import('./appointments/CancelDialog').then((module) => ({ default: module.CancelDialog })));
const RescheduleDialog = lazy(() => import('./appointments/RescheduleDialog').then((module) => ({ default: module.RescheduleDialog })));

const headingId = (appointmentId: string) => `appointment-${appointmentId}`;

/** The longest wait a browser timer accepts (2^31 - 1 ms, about 24 days); a longer one fires at once. */
const MAX_TIMER_MS = 2_147_483_647;

/**
 * "Now" for the grouping of the list: the moment the list was read, or the start of the next upcoming appointment once the
 * page has stayed open past it. One timer waits for that start (never a poll), so an appointment that has begun leaves the
 * upcoming section, and its actions with it, on time. The timer is cleared when the list changes and when the page closes.
 */
function useNow(items: readonly AppointmentResponse[], readAt: number): number {
  const [clock, setClock] = useState(0);
  const now = Math.max(readAt, clock);

  useEffect(() => {
    const starts = items.filter((item) => isUpcoming(item, now)).map((item) => Date.parse(item.startsAt));
    if (starts.length === 0) return undefined;
    const next = Math.min(...starts);
    const timer = setTimeout(() => setClock(Math.max(Date.now(), next + 1)), Math.min(Math.max(next - Date.now(), 0) + 1, MAX_TIMER_MS));
    return () => clearTimeout(timer);
  }, [items, now]);

  return now;
}

type Dialog = { kind: 'cancel' | 'reschedule'; item: AppointmentResponse };

/** What the page says after a dialog closed. */
interface Notice {
  tone: 'success' | 'warning';
  text: string;
  /** False when the dialog already announced this text (the reschedule says it in its status): shown, not read out twice. */
  live: boolean;
}

interface Actions {
  now: number;
  onCancel: (item: AppointmentResponse) => void;
  onReschedule: (item: AppointmentResponse) => void;
}

/** One appointment: where, when and how it stands. */
function AppointmentCard({ item, actions }: { item: AppointmentResponse; actions: Actions }) {
  const { now } = actions;
  const when = slotWhen(item.startsAt);
  return (
    <Card
      as="article"
      className="appointment"
      headingLevel={3}
      headingProps={{ tabIndex: -1 }}
      heading={<span id={headingId(item.id)}>{item.pointName}</span>}
    >
      <p className="appointment__meta">
        <span className="appointment__status">{statusLabel(item, now)}</span>
      </p>
      <p className="appointment__when">
        <time dateTime={item.startsAt}>{whenLabel(item.startsAt)}</time>
      </p>
      <p className="appointment__address">{item.pointAddress}</p>
      {/* The code staff finds the donor by at reception: only on an appointment that is still to come. */}
      {isUpcoming(item, now) && <AppointmentCode appointmentId={item.id} />}
      {canChange(item, now) && (
        <div className="appointment__actions">
          {canReschedule(item, now) && (
            <Button variant="secondary" aria-label={`Reprogramar la cita ${when}`} onClick={() => actions.onReschedule(item)}>
              Reprogramar
            </Button>
          )}
          <Button variant="secondary" aria-label={`Cancelar cita ${when}`} onClick={() => actions.onCancel(item)}>
            Cancelar cita
          </Button>
        </div>
      )}
    </Card>
  );
}

function AppointmentList({ items, actions }: { items: AppointmentResponse[]; actions: Actions }) {
  return (
    <ul className="appointments-list">
      {items.map((item) => (
        <li key={item.id}>
          <AppointmentCard item={item} actions={actions} />
        </li>
      ))}
    </ul>
  );
}

/** The donor's appointments (HU-07, HU-08): the ones coming first, then the history. */
export function DonorAppointments() {
  const api = useApi();
  const queryClient = useQueryClient();
  const { login } = useAuth();
  const heading = useRef<HTMLHeadingElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  // Where the focus goes once the result of "Cargar más" is on the page: an appointment (by id) or the status message.
  const focusTarget = useRef<{ appointmentId: string } | 'status' | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  const [onlyRepeats, setOnlyRepeats] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  // When the appointment that was acted on leaves "upcoming", the opener of the dialog is gone: the focus goes to the title.
  const focusTitle = useRef(false);

  const { data, dataUpdatedAt, error, refetch, fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError } = useInfiniteQuery({
    queryKey: APPOINTMENTS_QUERY_KEY,
    initialPageParam: 0,
    queryFn: ({ pageParam }) => listMyAppointments(api, { page: pageParam, size: APPOINTMENTS_PAGE_SIZE }),
    getNextPageParam: (last) => (last.data.hasNext ? last.data.page + 1 : undefined),
    staleTime: APPOINTMENTS_STALE_TIME_MS,
    retry: (failures, failure) => failures < 1 && isTransient(statusOf(failure)),
    retryDelay: (failures, failure) => retryDelayMs(failures, failure),
  });

  const items = useMemo(() => (data ? appointmentsOf(data.pages.map((page) => page.data)) : []), [data]);
  const age = data ? oldestDataAge(data.pages.map((page) => page.dataAgeSeconds)) : undefined;
  // "Now" is the moment the list was read, moved forward by a timer when the page stays open past the next start: render
  // stays pure and an appointment that has started moves to the history without a new request.
  const now = useNow(items, dataUpdatedAt);
  const { upcoming, history } = useMemo(() => groupAppointments(items, now), [items, now]);

  // Focus is moved before the browser paints, so it is already in place when the view changes (and tests can rely on it).
  useLayoutEffect(() => {
    heading.current?.focus();
  }, []);

  useEffect(() => {
    if (dialog === null && focusTitle.current) {
      focusTitle.current = false;
      heading.current?.focus();
    }
  }, [dialog]);

  function closeDialog(outcome: CancelOutcome | RescheduleOutcome) {
    if (outcome.kind === 'dismissed') {
      setDialog(null);
      return;
    }
    if (outcome.kind === 'refresh') void queryClient.invalidateQueries({ queryKey: APPOINTMENTS_QUERY_KEY });
    setNotice({
      tone: outcome.kind === 'refresh' ? 'warning' : 'success',
      text: outcome.kind === 'refresh' ? `${outcome.text} ${REFRESHED_TEXT}` : outcome.text,
      // The cancel dialog closes at once, so the page is the only one to say it; the reschedule dialog said it in its own status.
      live: outcome.kind !== 'rescheduled',
    });
    focusTitle.current = true;
    setDialog(null);
  }

  // The button that was pressed may disappear (last page) and would leave the focus on the page: it goes to the first
  // appointment the page added, or to the message that says why there is none. The target is used once. It stays a passive
  // effect: the appointments of the new page reach the DOM in a render of their own, which may come after this state change.
  useEffect(() => {
    const target = focusTarget.current;
    focusTarget.current = null;
    if (target === null) return;
    const element = target === 'status' ? status.current : document.getElementById(headingId(target.appointmentId))?.parentElement;
    (element ?? heading.current)?.focus();
  }, [focusTick]);

  async function loadMore() {
    const before = items.length;
    setOnlyRepeats(false);
    const result = await fetchNextPage();
    const after = result.data ? appointmentsOf(result.data.pages.map((page) => page.data)) : [];
    if (!result.isError && after.length > before) {
      focusTarget.current = { appointmentId: after[before].id };
    } else {
      focusTarget.current = 'status';
      setOnlyRepeats(!result.isError);
    }
    setFocusTick((tick) => tick + 1);
  }

  const actions: Actions = {
    now,
    onCancel: (item) => setDialog({ kind: 'cancel', item }),
    onReschedule: (item) => setDialog({ kind: 'reschedule', item }),
  };

  return (
    <div className="donor-page appointments-page">
      <h1 ref={heading} tabIndex={-1}>
        Mis citas
      </h1>
      <p>
        <Link to="/donor">Volver al portal del donante</Link>
      </p>
      <p className="donor-note">Los horarios son hora de Ecuador.</p>
      {/* Mounted empty with the page, so what a cancel or a list read again says is announced politely. */}
      <div role="status" className="appointments-notice">
        {notice?.live && (
          <Alert tone={notice.tone} live={false}>
            <p>{notice.text}</p>
          </Alert>
        )}
      </div>
      {/* A reschedule was announced by its dialog: the page shows it without reading it out a second time. */}
      <div className="appointments-notice">
        {notice !== null && !notice.live && (
          <Alert tone={notice.tone} live={false}>
            <p>{notice.text}</p>
          </Alert>
        )}
      </div>

      {!data && !error && <LoadingState label="Cargando tus citas…" />}

      {!data && error && (
        <div className="donor-state">
          <ErrorState
            title="No pudimos cargar tus citas"
            detail={appointmentsErrorMessage(error)}
            onRetry={isTransient(statusOf(error)) ? () => void refetch() : undefined}
          />
          {needsNewSignIn(statusOf(error)) && <Button onClick={() => void login('/donor/appointments')}>Ingresar de nuevo</Button>}
        </div>
      )}

      {data && (
        <>
          {age !== undefined && (
            <p className="donor-freshness" role="status">
              Actualizado hace {age} s.
            </p>
          )}

          {items.length === 0 ? (
            <EmptyState
              title="Aún no tienes citas."
              description="Cuando reserves una, la verás aquí."
              action={<ButtonLink to="/donor/points">Ver puntos de donación</ButtonLink>}
            />
          ) : (
            <>
              <section aria-labelledby="appointments-upcoming" className="appointments-section">
                <h2 id="appointments-upcoming">{upcoming.length === 1 ? 'Tu próxima cita' : 'Tus próximas citas'}</h2>
                {upcoming.length === 0 ? (
                  <p className="appointments-none">
                    No tienes citas próximas. <Link to="/donor/points">Ver puntos de donación</Link>
                  </p>
                ) : (
                  <AppointmentList items={upcoming} actions={actions} />
                )}
              </section>
              {history.length > 0 && (
                <section aria-labelledby="appointments-history" className="appointments-section">
                  <h2 id="appointments-history">Historial</h2>
                  <AppointmentList items={history} actions={actions} />
                </section>
              )}
            </>
          )}

          {isFetchNextPageError && (
            <Alert tone="danger">
              <p ref={status} tabIndex={-1} className="appointments-status">
                {LOAD_MORE_APPOINTMENTS_ERROR}
              </p>
            </Alert>
          )}
          {onlyRepeats && !isFetchNextPageError && (
            <p ref={status} tabIndex={-1} className="appointments-status" role="status">
              {NO_NEW_APPOINTMENTS}
            </p>
          )}
          {hasNextPage && (
            <div className="appointments-more">
              <Button variant="secondary" loading={isFetchingNextPage} onClick={() => void loadMore()}>
                Cargar más
              </Button>
            </div>
          )}
        </>
      )}

      {dialog !== null && (
        <Suspense fallback={null}>
          {dialog.kind === 'cancel' ? (
            <CancelDialog appointment={dialog.item} onClose={closeDialog} />
          ) : (
            <RescheduleDialog appointment={dialog.item} onClose={closeDialog} />
          )}
        </Suspense>
      )}
    </div>
  );
}
