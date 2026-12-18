import { useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { formatEcuadorDay, formatEcuadorHour, type ApiResponse } from '@yawar/shared';
import type { DonationResponse, IntakeAppointmentResponse, IntakePageResponse } from '@yawar/shared/intake';
import { isIntakeRetryable, type IntakeFailure } from '@yawar/shared/intakeFailure';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useApi } from '../../api/context';
import { useAuth } from '../../auth/context';
import { Alert, Button, Modal } from '../../ui';
import { CodeValue } from '../appointments/AppointmentCode';
import { COLLISION_NOTE, donorPart, isExtended, spellCode } from '../appointments/codeDisplay';
import { INTAKE_QUERY_KEY, lineIsToday, markRecorded, STAFF_INTAKE_PATH } from '../intakeView';
import { capitalizeFirst } from '../pointsView';
import { recordWithRetries, type RecordIntents, type RecordProgress } from './recordFlow';
import { BUSY_WAIT_TEXT, failureView, PREPARING_TEXT, recordedText, refreshNotice, SENDING_TEXT } from './recordFailures';
import '../booking/booking.css';

/** How the dialog ended, for the screen behind it. */
export type RecordOutcome =
  | { kind: 'dismissed' }
  | { kind: 'recorded'; donation: DonationResponse; notice: string }
  /** The answer says the list on screen is out of date: the screen reads it again and says `notice`. */
  | { kind: 'refresh'; failure: IntakeFailure; notice: string; tone: 'info' | 'warning' };

export interface RecordDonationDialogProps {
  line: IntakeAppointmentResponse;
  /** The code of the appointment as the list shows it, «a1b2c3» (longer when another line ends the same way). */
  code: string;
  pointName: string;
  intents: RecordIntents;
  onClose: (outcome: RecordOutcome) => void;
}

type View =
  | { phase: 'confirm' }
  | { phase: 'sending'; progress: RecordProgress }
  /** `deviceSaysToday`: when it failed, the clock of the device still said the appointment is today (see recordFailures). */
  | { phase: 'failed'; failure: IntakeFailure; deviceSaysToday: boolean }
  | { phase: 'done'; donation: DonationResponse };

function progressText(progress: RecordProgress): string {
  if (progress.kind === 'sending') return SENDING_TEXT;
  return progress.reason === 'donor-not-ready' ? PREPARING_TEXT : BUSY_WAIT_TEXT;
}

/**
 * The confirmation of the donation of one appointment of today. It says what will happen and that it cannot be undone from here;
 * the answer is the same dialog, with the result or with what went wrong and the way on. The request carries the Idempotency-Key
 * of this intent (see RecordIntents), so every retry of the confirmation is safe, also after a lost answer. A second press while
 * the request is out is ignored, and the dialog cannot be closed while it is. The server stays the authority: every refusal is
 * explained, nothing is decided here.
 */
export function RecordDonationDialog({ line, code, pointName, intents, onClose }: RecordDonationDialogProps) {
  const api = useApi();
  const { login } = useAuth();
  const queryClient = useQueryClient();
  const [view, setView] = useState<View>({ phase: 'confirm' });
  // True from the first press until the flow ends: a second press, or a click on a retry, does not start another one.
  const running = useRef(false);
  const waits = useRef<AbortController | null>(null);
  const primary = useRef<HTMLElement | null>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const message = useRef<HTMLDivElement>(null);

  const requestOut = view.phase === 'sending' && view.progress.kind === 'sending';
  const failure = view.phase === 'failed' ? failureView(view.failure, view.deviceSaysToday) : null;
  // The result is unknown (no answer, a busy service): the donation may exist, and the list on screen may be out of date.
  const unsettled = view.phase === 'failed' && isIntakeRetryable(view.failure);
  // In a sentence the code is spelled character by character, so a screen reader does not read «0a1b2c» as a word.
  const reference = spellCode(code);
  const extended = isExtended(code);
  const hour = formatEcuadorHour(line.startsAt);

  // The focus starts on «Cancelar», the safe choice, because the action cannot be undone from here; once the dialog changes what
  // it offers, it moves to the main action before the browser paints. The first time it has to wait for the effect of Modal, which
  // opens the dialog: a button of a dialog that is not open yet cannot take the focus. After a failure the person has to read what
  // happened first, so the focus goes to the message, not to «Reintentar» (one key press away from sending again).
  const shown = useRef(false);
  const readFirst = failure?.action === 'retry';
  useLayoutEffect(() => {
    if (!shown.current) return;
    (readFirst ? message.current : primary.current)?.focus();
  }, [view.phase, readFirst]);
  useEffect(() => {
    shown.current = true;
    cancel.current?.focus();
  }, []);

  // Closing the dialog stops the waits between attempts; a request that is out is never cancelled.
  useEffect(() => () => waits.current?.abort(), []);

  /** Reads the list again: what is on screen may no longer be what the service holds. */
  function reconcile() {
    void queryClient.invalidateQueries({ queryKey: INTAKE_QUERY_KEY });
  }

  async function confirm() {
    if (running.current) return;
    running.current = true;
    const controller = new AbortController();
    waits.current = controller;
    // The key is made here, on the first confirmation of this appointment, and kept by every retry of it.
    const key = intents.keyFor(line.appointmentId);
    setView({ phase: 'sending', progress: { kind: 'sending' } });

    const result = await recordWithRetries(api, line.appointmentId, key, {
      signal: controller.signal,
      onProgress: (progress) => {
        if (!controller.signal.aborted) setView({ phase: 'sending', progress });
      },
    });
    running.current = false;

    // A 201 is never dropped, also when the dialog was unmounted while the request was out (the staff member left the page): the
    // donation exists, so the key is spent, the row is completed and the list is read again. Only the screen of the dialog is
    // skipped, because it is gone.
    if (result.kind === 'recorded') {
      intents.discard(line.appointmentId);
      queryClient.setQueriesData<InfiniteData<ApiResponse<IntakePageResponse>>>({ queryKey: INTAKE_QUERY_KEY }, (data) =>
        data ? markRecorded(data, line.appointmentId, result.donation.donationId) : data,
      );
      reconcile();
      if (!controller.signal.aborted) setView({ phase: 'done', donation: result.donation });
      return;
    }
    if (result.kind === 'aborted' || controller.signal.aborted) return;

    // A final answer ends the intent: the next confirmation is another one. A failure whose result is unknown keeps the key.
    if (!isIntakeRetryable(result.failure)) intents.discard(line.appointmentId);
    // The clock is read now, when the answer arrives: the one that matters if the server says the day is wrong.
    setView({ phase: 'failed', failure: result.failure, deviceSaysToday: lineIsToday(line, new Date()) });
  }

  function finish() {
    if (requestOut) return;
    waits.current?.abort();
    // The staff member leaves without knowing whether the donation exists (a lost answer, a busy service) or with a list the
    // answer showed to be out of date: it is read again, so a donation that did go through shows up.
    if (unsettled || failure?.action === 'refresh') reconcile();
    if (view.phase === 'done') {
      onClose({ kind: 'recorded', donation: view.donation, notice: recordedText(reference, hour) });
    } else if (failure?.action === 'refresh' && view.phase === 'failed') {
      onClose({
        kind: 'refresh',
        failure: view.failure,
        notice: refreshNotice(view.failure, view.deviceSaysToday),
        tone: failure.tone === 'info' ? 'info' : 'warning',
      });
    } else onClose({ kind: 'dismissed' });
  }

  const setPrimary = (element: HTMLElement | null) => {
    primary.current = element;
  };

  let action: ReactNode;
  if (view.phase === 'done') {
    action = (
      <Button ref={setPrimary} onClick={finish}>
        Cerrar
      </Button>
    );
  } else if (failure?.action === 'refresh') {
    action = (
      <Button ref={setPrimary} onClick={finish}>
        Actualizar la lista
      </Button>
    );
  } else if (failure?.action === 'sign-in') {
    action = (
      <Button ref={setPrimary} onClick={() => void login(STAFF_INTAKE_PATH)}>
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
        {view.phase === 'failed' ? 'Reintentar' : 'Registrar donación'}
      </Button>
    );
  }
  // "Cerrar" and "Actualizar la lista" are the main action of a failure that has nothing else to offer: no second button.
  const showSecondary = view.phase !== 'done' && failure?.action !== 'close' && failure?.action !== 'refresh';
  const secondary = showSecondary ? (
    <Button ref={cancel} variant="secondary" disabled={requestOut} onClick={finish}>
      {view.phase === 'failed' ? 'Cerrar' : 'Cancelar'}
    </Button>
  ) : null;

  // The one live region of the dialog, mounted with it, empty, and filled as the flow moves; what it says is announced politely.
  const status =
    view.phase === 'sending' ? (
      <Alert tone="info" live={false}>
        <p>{progressText(view.progress)}</p>
      </Alert>
    ) : view.phase === 'done' ? (
      <Alert tone="success" live={false}>
        <p>{recordedText(reference, hour)}</p>
      </Alert>
    ) : failure ? (
      <Alert tone={failure.tone} live={false}>
        <p>{failure.text}</p>
      </Alert>
    ) : null;

  return (
    <Modal
      open
      onClose={finish}
      title={view.phase === 'done' ? 'Donación registrada' : 'Registrar donación'}
      description={
        view.phase === 'done'
          ? undefined
          : 'Al confirmar, la cita se marca como completada y se registra la donación. Desde aquí no se puede deshacer.'
      }
      // The dialog has buttons that close it («Cancelar», «Cerrar»): the X is named apart.
      closeLabel="Cerrar diálogo"
      closeDisabled={requestOut}
      footer={
        <>
          {secondary}
          {action}
        </>
      }
    >
      {/* The two facts that tie this dialog to the person at the door, large: the code they read out and the hour. */}
      <p className="intake-confirm__id">
        <span className="intake-confirm__code">
          <CodeValue code={code} />
        </span>
        <span className="intake-confirm__hour">
          {hour} <span className="intake-confirm__zone">(hora de Ecuador)</span>
        </span>
      </p>
      {view.phase !== 'done' && extended && <p className="intake-confirm__note">{COLLISION_NOTE}</p>}
      {view.phase !== 'done' && (
        <p className="intake-confirm__check">
          {extended ? (
            <>
              Confirma que el donante te dijo el final del código, <CodeValue code={donorPart(code)} />, y que verificaste su documento.
            </>
          ) : (
            'Confirma que el donante te dijo este código y que verificaste su documento.'
          )}
        </p>
      )}
      <dl className="booking-summary">
        <div>
          <dt>Punto</dt>
          <dd>{pointName}</dd>
        </div>
        <div>
          <dt>Día</dt>
          <dd>{capitalizeFirst(formatEcuadorDay(line.startsAt))}</dd>
        </div>
      </dl>
      {/* The only live region of the dialog: progress, result and failures, all in it. After a failure that can be retried it takes
          the focus, so the message is read before «Reintentar» is within reach. */}
      <div role="status" className="booking-live" ref={message} tabIndex={-1}>
        {status}
      </div>
    </Modal>
  );
}
