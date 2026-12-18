import { useQueryClient } from '@tanstack/react-query';
import {
  formatEcuadorDay,
  formatEcuadorHour,
  isRetryableWithSameKey,
  type AppointmentFailure,
  type AppointmentResponse,
  type FreeSlot,
  type PointResponse,
} from '@yawar/shared';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useApi } from '../../api/context';
import { useAuth } from '../../auth/context';
import { Alert, Button, ButtonLink, Modal } from '../../ui';
import { appointmentReference } from '@yawar/shared/appointmentReference';
import { AppointmentCode } from '../appointments/AppointmentCode';
import { codeName } from '../appointments/codeDisplay';
import { APPOINTMENTS_QUERY_KEY } from '../appointmentsView';
import { capitalizeFirst } from '../pointsView';
import { bookWithRetries, DONATION_POINTS_QUERY_KEY, type BookingIntents, type BookingProgress } from './bookingFlow';
import { BUSY_WAIT_TEXT, failureView, PREPARING_TEXT, refreshNotice, SENDING_TEXT } from './bookingFailures';
import { bookedText } from './bookingMessages';
import { forgetEligibleFrom, rememberEligibleFrom } from './EligibilityNotice';
import './booking.css';

/** How the dialog ended, for the page behind it. */
export type BookingOutcome =
  | { kind: 'dismissed' }
  | { kind: 'booked'; appointment: AppointmentResponse }
  /**
   * The answer says the slots on screen are out of date: the page reads them again and says `notice`, which the dialog words
   * (the texts of the failures stay in this lazy chunk, not in the page).
   */
  | { kind: 'refresh'; failure: AppointmentFailure; notice: string };

export interface BookingDialogProps {
  point: PointResponse;
  slot: FreeSlot;
  intents: BookingIntents;
  onClose: (outcome: BookingOutcome) => void;
}

type View =
  | { phase: 'confirm' }
  | { phase: 'sending'; progress: BookingProgress }
  | { phase: 'failed'; failure: AppointmentFailure }
  | { phase: 'done'; appointment: AppointmentResponse };

function progressText(progress: BookingProgress): string {
  if (progress.kind === 'sending') return SENDING_TEXT;
  return progress.reason === 'donor-not-ready' ? PREPARING_TEXT : BUSY_WAIT_TEXT;
}

/**
 * Steps 2 and 3 of booking (step 1 is choosing the slot): the donor checks the point, the day and the hour (Ecuador time) and
 * confirms; the answer is the same dialog, with the appointment or with what went wrong and the way on. The request carries
 * the Idempotency-Key of this intent (see BookingIntents), so every retry of the confirmation is safe. A second press while the
 * request is out is ignored, and the dialog cannot be closed while it is.
 */
export function BookingDialog({ point, slot, intents, onClose }: BookingDialogProps) {
  const api = useApi();
  const { login } = useAuth();
  const queryClient = useQueryClient();
  const [view, setView] = useState<View>({ phase: 'confirm' });
  // True from the first press until the flow ends: a second press, or a click on a retry, does not start another one.
  const running = useRef(false);
  const waits = useRef<AbortController | null>(null);
  const primary = useRef<HTMLElement | null>(null);

  const requestOut = view.phase === 'sending' && view.progress.kind === 'sending';
  const failure = view.phase === 'failed' ? failureView(view.failure) : null;
  // The request may or may not have been applied, or nothing was done yet but the same one can be sent again: the donor may
  // want to look at her appointments, and the lists on screen may be out of date.
  const unsettled = view.phase === 'failed' && isRetryableWithSameKey(view.failure);

  // The focus starts on the main action and follows it when the dialog changes what it offers. A change of view moves it before
  // the browser paints, so it is already in place when the new view is shown. The first time it has to wait for the effect of
  // Modal, which opens the dialog: a button of a dialog that is not open yet cannot take the focus.
  const shown = useRef(false);
  useLayoutEffect(() => {
    if (shown.current) primary.current?.focus();
  }, [view.phase]);
  useEffect(() => {
    shown.current = true;
    primary.current?.focus();
  }, []);

  // Closing the dialog stops the waits between attempts; a request that is out is never cancelled.
  useEffect(() => () => waits.current?.abort(), []);

  async function confirm() {
    if (running.current) return;
    running.current = true;
    const controller = new AbortController();
    waits.current = controller;
    // The key is made here, on the first confirmation of this slot, and kept by every retry of it.
    const key = intents.keyFor(slot.id);
    setView({ phase: 'sending', progress: { kind: 'sending' } });

    const result = await bookWithRetries(api, slot.id, key, {
      signal: controller.signal,
      onProgress: (progress) => {
        if (!controller.signal.aborted) setView({ phase: 'sending', progress });
      },
    });
    running.current = false;

    // A 201 is never dropped, also when the dialog was closed or unmounted while the request was out (the donor left the page):
    // the appointment exists, so the key is spent, the notice is stale and both lists must be read again. Only the screen of
    // the dialog is skipped, because it is gone.
    if (result.kind === 'booked') {
      intents.discard(slot.id);
      forgetEligibleFrom(queryClient);
      reconcile();
      if (!controller.signal.aborted) setView({ phase: 'done', appointment: result.appointment });
      return;
    }
    if (result.kind === 'aborted' || controller.signal.aborted) return;

    // A final answer ends the intent: the next confirmation is another one. A failure whose result is unknown keeps the key.
    if (!isRetryableWithSameKey(result.failure)) intents.discard(slot.id);
    if (result.failure.kind === 'not-eligible' && result.failure.nextEligibleDate !== undefined) {
      rememberEligibleFrom(queryClient, result.failure.nextEligibleDate);
    }
    setView({ phase: 'failed', failure: result.failure });
  }

  /** Reads the points and the appointments again: what is on screen may no longer be what the service holds. */
  function reconcile() {
    void queryClient.invalidateQueries({ queryKey: DONATION_POINTS_QUERY_KEY });
    void queryClient.invalidateQueries({ queryKey: APPOINTMENTS_QUERY_KEY });
  }

  function finish() {
    if (requestOut) return;
    waits.current?.abort();
    // The donor leaves without knowing whether the booking exists (a lost answer, a busy service): the lists are read again,
    // so a booking that did go through shows up and a slot that was taken does not.
    if (unsettled) reconcile();
    if (view.phase === 'done') onClose({ kind: 'booked', appointment: view.appointment });
    else if (failure?.action === 'refresh' && view.phase === 'failed') {
      onClose({ kind: 'refresh', failure: view.failure, notice: refreshNotice(view.failure, point.name) });
    } else onClose({ kind: 'dismissed' });
  }

  const setPrimary = (element: HTMLElement | null) => {
    primary.current = element;
  };

  let action: ReactNode;
  if (view.phase === 'done' || failure?.action === 'my-appointments') {
    action = (
      <ButtonLink ref={setPrimary} to="/donor/appointments">
        Ver mis citas
      </ButtonLink>
    );
  } else if (failure?.action === 'refresh') {
    action = (
      <Button ref={setPrimary} onClick={finish}>
        Ver otros horarios
      </Button>
    );
  } else if (failure?.action === 'sign-in') {
    action = (
      <Button ref={setPrimary} onClick={() => void login('/donor/points')}>
        Ingresar de nuevo
      </Button>
    );
  } else if (failure?.action === 'close') {
    action = (
      <Button ref={setPrimary} onClick={finish}>
        Cerrar
      </Button>
    );
  } else {
    action = (
      <Button ref={setPrimary} loading={view.phase === 'sending'} onClick={() => void confirm()}>
        {view.phase === 'failed' ? 'Reintentar' : 'Confirmar reserva'}
      </Button>
    );
  }
  // "Cerrar" is the main action of a failure that has nothing else to offer: it needs no second button.
  const secondary =
    failure?.action === 'close' ? null : (
      <>
        {unsettled && (
          <ButtonLink variant="secondary" to="/donor/appointments" onClick={reconcile}>
            Ver mis citas
          </ButtonLink>
        )}
        <Button variant="secondary" disabled={requestOut} onClick={finish}>
          {view.phase === 'done' || view.phase === 'failed' ? 'Cerrar' : 'Volver'}
        </Button>
      </>
    );

  const status =
    view.phase === 'sending' ? (
      <Alert tone="info" live={false}>
        <p>{progressText(view.progress)}</p>
      </Alert>
    ) : view.phase === 'done' ? (
      <Alert tone="success" live={false}>
        <p>
          {bookedText(point.name, view.appointment.startsAt)}{' '}
          {/* The code is part of the announced sentence, spelled; the eye finds it in the box below (see AppointmentCode). */}
          <span className="visually-hidden">
            {codeName(appointmentReference(view.appointment.id))}.
          </span>
        </p>
      </Alert>
    ) : null;

  return (
    <Modal
      open
      onClose={finish}
      title={view.phase === 'done' ? 'Tu cita está reservada' : 'Confirma tu reserva'}
      description={view.phase === 'done' ? undefined : 'Revisa los datos. La cita se reserva cuando pulsas «Confirmar reserva».'}
      closeLabel="Cerrar diálogo"
      closeDisabled={requestOut}
      footer={
        <>
          {secondary}
          {action}
        </>
      }
    >
      <dl className="booking-summary">
        <div>
          <dt>Punto</dt>
          <dd>{point.name}</dd>
        </div>
        <div>
          <dt>Dirección</dt>
          <dd>{point.address}</dd>
        </div>
        <div>
          <dt>Día</dt>
          <dd>{capitalizeFirst(formatEcuadorDay(slot.startsAt))}</dd>
        </div>
        <div>
          <dt>Hora</dt>
          <dd>{formatEcuadorHour(slot.startsAt)} (hora de Ecuador)</dd>
        </div>
      </dl>
      {/* Once booked: the code to show on arrival, the same one reception sees on its list. */}
      {view.phase === 'done' && <AppointmentCode appointmentId={view.appointment.id} />}
      {/* Mounted with the dialog, empty, and filled as the flow moves: what it says is announced politely. */}
      <div role="status" className="booking-live">
        {status}
      </div>
      {failure && (
        <Alert tone="danger">
          <p>{failure.text}</p>
        </Alert>
      )}
    </Modal>
  );
}
