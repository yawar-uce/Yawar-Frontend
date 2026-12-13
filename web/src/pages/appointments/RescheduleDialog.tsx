import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  appointmentFailure,
  formatEcuadorDay,
  formatEcuadorHour,
  getAppointment,
  listDonationPoints,
  rescheduleAppointment,
  type AppointmentResponse,
  type FreeSlot,
  type PointResponse,
} from '@yawar/shared';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useApi } from '../../api/context';
import { useAuth } from '../../auth/context';
import { Alert, Button, ErrorState, LoadingState, Modal } from '../../ui';
import { APPOINTMENTS_QUERY_KEY } from '../appointmentsView';
import { DONATION_POINTS_QUERY_KEY } from '../booking/bookingFlow';
import { slotWhen } from '../booking/bookingMessages';
import { SlotPicker } from '../booking/SlotPicker';
import { capitalizeFirst } from '../pointsView';
import { rescheduledText, rescheduleFailureView, type ChangeFailureView } from './changeFailures';
import '../booking/booking.css';
import '../points.css';

/** How the reschedule dialog ended, for the page behind it. */
export type RescheduleOutcome =
  | { kind: 'dismissed' }
  | { kind: 'rescheduled'; text: string }
  /** The list on screen was out of date: the page reads it again and says why. */
  | { kind: 'refresh'; text: string };

export interface RescheduleDialogProps {
  appointment: AppointmentResponse;
  onClose: (outcome: RescheduleOutcome) => void;
}

interface Chosen {
  point: PointResponse;
  slot: FreeSlot;
}

type Phase = 'pick' | 'confirm' | 'sending' | 'failed' | 'done';

/** Only the points that are not closed are listed by the API; the donor's own point comes first, then the others. */
const POINTS_KEY = [...DONATION_POINTS_QUERY_KEY, 'reschedule'] as const;

/**
 * Moving an appointment: choose another slot (the point of the appointment first, then the others), check the change and
 * confirm. The PUT carries the ETag of the appointment as If-Match. 412 reads the appointment again, shows what it holds now
 * (where it is, which slot is excluded, which point comes first) and asks again; 409 slot-full goes back to the choice with
 * the slots read again.
 */
export function RescheduleDialog({ appointment, onClose }: RescheduleDialogProps) {
  const api = useApi();
  const { login } = useAuth();
  const queryClient = useQueryClient();
  const [phase, setPhase] = useState<Phase>('pick');
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [failure, setFailure] = useState<ChangeFailureView | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [doneText, setDoneText] = useState('');
  // What the appointment is NOW: the one the list gave, until a 412 reads it again. «Ahora», the slot left out of the choice
  // and the point listed first all come from it, and so does the ETag sent in If-Match.
  const [current, setCurrent] = useState(appointment);
  const [etag, setEtag] = useState(appointment.etag ?? '');
  const running = useRef(false);
  const primary = useRef<HTMLElement | null>(null);
  const body = useRef<HTMLDivElement>(null);
  // Counts the reads of the slots that the dialog asked for itself when it went back to the choice.
  const [slotsRead, setSlotsRead] = useState(0);
  // Set when the dialog comes back to the choice from another phase: the count of reads that must be in before the focus goes
  // to the first slot (not on the first open, and not before the new slots are there).
  const refocusAfter = useRef<number | null>(null);

  const points = useQuery({
    queryKey: POINTS_KEY,
    queryFn: () => listDonationPoints(api, { page: 0, size: 50 }),
    retry: false,
  });

  const options = useMemo(() => {
    const items = points.data?.data.items ?? [];
    const withSlots = items
      .map((point) => ({ ...point, freeSlots: point.freeSlots.filter((slot) => slot.free > 0 && slot.id !== current.slotId) }))
      .filter((point) => point.freeSlots.length > 0);
    return [...withSlots.filter((point) => point.id === current.pointId), ...withSlots.filter((point) => point.id !== current.pointId)];
  }, [points.data, current.pointId, current.slotId]);

  // The focus follows the main action when the dialog changes phase, before the browser paints. It depends on the phase and on
  // nothing else: a read of the slots in the background (the points are read by other screens too) never takes the focus away
  // from where the donor is. The first phase has no main action, so nothing runs on mount (the dialog is not open yet then).
  useLayoutEffect(() => {
    if (phase !== 'pick') primary.current?.focus();
  }, [phase]);

  // Back at the choice, the focus goes to the first slot, but only once the dialog's own read of the slots is in: the slot that
  // was full is gone by then, and the focus must not be on a button that is about to disappear.
  useEffect(() => {
    if (phase === 'pick' && refocusAfter.current !== null && slotsRead >= refocusAfter.current) {
      refocusAfter.current = null;
      (body.current?.querySelector('.slot') as HTMLElement | null)?.focus();
    }
  }, [phase, slotsRead]);

  const requestOut = phase === 'sending';

  function backToPick(text: string | null) {
    setNotice(text);
    setFailure(null);
    setChosen(null);
    refocusAfter.current = slotsRead + 1;
    setPhase('pick');
    void points.refetch().then(() => setSlotsRead((count) => count + 1));
  }

  function done(next: AppointmentResponse) {
    void queryClient.invalidateQueries({ queryKey: APPOINTMENTS_QUERY_KEY });
    void queryClient.invalidateQueries({ queryKey: DONATION_POINTS_QUERY_KEY });
    setDoneText(rescheduledText(next.pointName, next.startsAt));
    setFailure(null);
    setPhase('done');
  }

  /** 412: somebody (another device) changed the appointment. Read it again; if it already is where we wanted, that is the answer. */
  async function reload(view: ChangeFailureView) {
    try {
      const fresh = await getAppointment(api, appointment.id);
      const latest = fresh.data;
      if (latest.status !== 'BOOKED') {
        setFailure({ text: 'Esta cita ya no se puede reprogramar porque ya no está reservada. Actualizamos tu lista.', action: 'refresh' });
        setPhase('failed');
      } else if (chosen !== null && latest.slotId === chosen.slot.id) {
        done(latest);
      } else {
        // What the donor sees before she confirms again is what the appointment is now, with the version to send.
        setCurrent(latest);
        setEtag(fresh.etag ?? latest.etag ?? etag);
        setNotice(view.text);
        setFailure(null);
        setPhase('confirm');
      }
    } catch (error) {
      setFailure(rescheduleFailureView(appointmentFailure(error)));
      setPhase('failed');
    }
  }

  async function confirm() {
    if (running.current || chosen === null) return;
    running.current = true;
    setNotice(null);
    setPhase('sending');
    try {
      const moved = await rescheduleAppointment(api, appointment.id, chosen.slot.id, etag);
      running.current = false;
      done(moved.data);
      return;
    } catch (error) {
      const view = rescheduleFailureView(appointmentFailure(error));
      if (view.action === 'reload') await reload(view);
      else if (view.action === 'pick') backToPick(view.text);
      else {
        setFailure(view);
        setPhase('failed');
      }
    } finally {
      running.current = false;
    }
  }

  function finish() {
    if (requestOut) return;
    if (phase === 'done') onClose({ kind: 'rescheduled', text: doneText });
    else if (phase === 'failed' && failure?.action === 'refresh') onClose({ kind: 'refresh', text: failure.text });
    else onClose({ kind: 'dismissed' });
  }

  const setPrimary = (element: HTMLElement | null) => {
    primary.current = element;
  };

  let content: ReactNode;
  let footer: ReactNode = (
    <Button variant="secondary" onClick={finish}>
      Cerrar
    </Button>
  );
  let title = 'Reprograma tu cita';
  let description: string | undefined;

  if (phase === 'pick') {
    description = 'Elige otro horario. Tu cita actual se mantiene hasta que confirmes la reprogramación.';
    content = points.isPending ? (
      <LoadingState label="Cargando horarios…" />
    ) : points.isError && !points.data ? (
      <ErrorState title="No pudimos cargar los horarios" detail="Inténtalo de nuevo en unos segundos." onRetry={() => void points.refetch()} />
    ) : options.length === 0 ? (
      <p>No hay otros horarios disponibles por ahora.</p>
    ) : (
      <div ref={body} className="reschedule-points">
        {options.map((point) => (
          <section key={point.id} aria-labelledby={`reschedule-${point.id}`} className="reschedule-point">
            <h3 id={`reschedule-${point.id}`}>
              {point.name}
              {point.id === current.pointId && <span className="reschedule-point__same"> (tu punto)</span>}
            </h3>
            <p className="reschedule-point__address">{point.address}</p>
            <SlotPicker
              point={point}
              action="Reprogramar para"
              onPick={(slot) => {
                setChosen({ point, slot });
                setNotice(null);
                setPhase('confirm');
              }}
            />
          </section>
        ))}
      </div>
    );
  } else if (chosen !== null && phase !== 'done') {
    title = 'Confirma la reprogramación';
    description = 'Revisa los datos. La cita se reprograma cuando pulsas «Confirmar reprogramación».';
    content = (
      <dl className="booking-summary">
        <div>
          <dt>Ahora</dt>
          <dd>
            {current.pointName}, {slotWhen(current.startsAt)}
          </dd>
        </div>
        <div>
          <dt>Nuevo punto</dt>
          <dd>{chosen.point.name}</dd>
        </div>
        <div>
          <dt>Dirección</dt>
          <dd>{chosen.point.address}</dd>
        </div>
        <div>
          <dt>Día</dt>
          <dd>{capitalizeFirst(formatEcuadorDay(chosen.slot.startsAt))}</dd>
        </div>
        <div>
          <dt>Hora</dt>
          <dd>{formatEcuadorHour(chosen.slot.startsAt)} (hora de Ecuador)</dd>
        </div>
      </dl>
    );
  } else if (phase === 'done') {
    title = 'Tu cita se reprogramó';
    content = null;
  }

  if (phase === 'confirm' || phase === 'sending' || (phase === 'failed' && chosen !== null)) {
    const canRetry = phase !== 'failed' || failure?.action === 'retry';
    footer = (
      <>
        {(phase === 'confirm' || failure?.action === 'retry') && (
          <Button variant="secondary" disabled={requestOut} onClick={() => backToPick(null)}>
            Elegir otro horario
          </Button>
        )}
        {canRetry ? (
          <Button ref={setPrimary} loading={phase === 'sending'} onClick={() => void confirm()}>
            {phase === 'failed' ? 'Reintentar' : 'Confirmar reprogramación'}
          </Button>
        ) : failure?.action === 'sign-in' ? (
          <Button ref={setPrimary} onClick={() => void login('/donor/appointments')}>
            Ingresar de nuevo
          </Button>
        ) : (
          <Button ref={setPrimary} onClick={finish}>
            Cerrar
          </Button>
        )}
      </>
    );
  } else if (phase === 'failed') {
    footer = (
      <Button ref={setPrimary} onClick={finish}>
        Cerrar
      </Button>
    );
  } else if (phase === 'done') {
    footer = (
      <Button ref={setPrimary} onClick={finish}>
        Cerrar
      </Button>
    );
  }

  const status =
    phase === 'sending' ? (
      <Alert tone="info" live={false}>
        <p>Reprogramando tu cita…</p>
      </Alert>
    ) : phase === 'done' ? (
      <Alert tone="success" live={false}>
        <p>{doneText}</p>
      </Alert>
    ) : notice ? (
      <Alert tone="info" live={false}>
        <p>{notice}</p>
      </Alert>
    ) : null;

  return (
    <Modal open onClose={finish} title={title} description={description} closeLabel="Cerrar diálogo" closeDisabled={requestOut} footer={footer}>
      <div role="status" className="booking-live">
        {status}
      </div>
      {content}
      {failure && (
        <Alert tone="danger">
          <p>{failure.text}</p>
        </Alert>
      )}
    </Modal>
  );
}
