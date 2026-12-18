import { useQueryClient } from '@tanstack/react-query';
import { appointmentFailure, cancelAppointment, formatEcuadorDay, formatEcuadorHour, type AppointmentResponse } from '@yawar/shared';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useApi } from '../../api/context';
import { useAuth } from '../../auth/context';
import { Alert, Button, Modal } from '../../ui';
import { APPOINTMENTS_QUERY_KEY } from '../appointmentsView';
import { DONATION_POINTS_QUERY_KEY } from '../booking/bookingFlow';
import { capitalizeFirst } from '../pointsView';
import { cancelFailureView, cancelledText } from './changeFailures';
import '../booking/booking.css';

/** How the cancel dialog ended, for the page behind it. */
export type CancelOutcome =
  | { kind: 'dismissed' }
  | { kind: 'cancelled'; text: string }
  /** The list on screen was out of date: the page reads it again and says why. */
  | { kind: 'refresh'; text: string };

export interface CancelDialogProps {
  appointment: AppointmentResponse;
  onClose: (outcome: CancelOutcome) => void;
}

/**
 * Cancelling asks first, and says what the API guarantees: the place goes back to the point. DELETE is idempotent, so a
 * retry after a lost answer is safe and the dialog says so. The dialog cannot be closed while the request is out.
 */
export function CancelDialog({ appointment, onClose }: CancelDialogProps) {
  const api = useApi();
  const { login } = useAuth();
  const queryClient = useQueryClient();
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<ReturnType<typeof cancelFailureView> | null>(null);
  const running = useRef(false);
  const primary = useRef<HTMLButtonElement>(null);
  const keep = useRef<HTMLButtonElement>(null);

  // A destructive action never starts with the focus: it is on «No, mantener cita», so a press of Enter by mistake keeps the
  // appointment. The first time it has to wait for the effect of Modal, which opens the dialog (a button of a dialog that is
  // not open yet cannot take the focus). Once something failed it moves to the button that answers the failure, before the
  // browser paints.
  const shown = useRef(false);
  useEffect(() => {
    shown.current = true;
    keep.current?.focus();
  }, []);
  useLayoutEffect(() => {
    if (shown.current) primary.current?.focus();
  }, [failure]);

  async function cancel() {
    if (running.current) return;
    running.current = true;
    setSending(true);
    try {
      await cancelAppointment(api, appointment.id);
    } catch (error) {
      running.current = false;
      setSending(false);
      setFailure(cancelFailureView(appointmentFailure(error)));
      return;
    }
    running.current = false;
    void queryClient.invalidateQueries({ queryKey: APPOINTMENTS_QUERY_KEY });
    void queryClient.invalidateQueries({ queryKey: DONATION_POINTS_QUERY_KEY });
    onClose({ kind: 'cancelled', text: cancelledText(appointment) });
  }

  function finish() {
    if (sending) return;
    if (failure?.action === 'refresh') onClose({ kind: 'refresh', text: failure.text });
    else onClose({ kind: 'dismissed' });
  }

  const label = failure?.action === 'retry' ? 'Reintentar' : 'Sí, cancelar cita';
  let action;
  if (failure?.action === 'sign-in') {
    action = (
      <Button ref={primary} onClick={() => void login('/donor/appointments')}>
        Ingresar de nuevo
      </Button>
    );
  } else if (failure !== null && failure.action !== 'retry') {
    action = (
      <Button ref={primary} onClick={finish}>
        Cerrar
      </Button>
    );
  } else {
    action = (
      <Button ref={primary} variant={failure === null ? 'danger' : 'primary'} loading={sending} onClick={() => void cancel()}>
        {label}
      </Button>
    );
  }
  const showKeep = failure === null || failure.action === 'retry';

  return (
    <Modal
      open
      onClose={finish}
      title="¿Cancelar tu cita?"
      description="Al cancelar, el cupo vuelve a quedar libre para otras personas. Después podrás reservar otra cita."
      closeLabel="Cerrar diálogo"
      closeDisabled={sending}
      footer={
        <>
          {showKeep && (
            <Button ref={keep} variant="secondary" disabled={sending} onClick={finish}>
              No, mantener cita
            </Button>
          )}
          {action}
        </>
      }
    >
      <dl className="booking-summary">
        <div>
          <dt>Punto</dt>
          <dd>{appointment.pointName}</dd>
        </div>
        <div>
          <dt>Dirección</dt>
          <dd>{appointment.pointAddress}</dd>
        </div>
        <div>
          <dt>Día</dt>
          <dd>{capitalizeFirst(formatEcuadorDay(appointment.startsAt))}</dd>
        </div>
        <div>
          <dt>Hora</dt>
          <dd>{formatEcuadorHour(appointment.startsAt)} (hora de Ecuador)</dd>
        </div>
      </dl>
      <div role="status" className="booking-live">
        {sending && (
          <Alert tone="info" live={false}>
            <p>Cancelando tu cita…</p>
          </Alert>
        )}
      </div>
      {failure && (
        <Alert tone="danger">
          <p>{failure.text}</p>
        </Alert>
      )}
    </Modal>
  );
}
