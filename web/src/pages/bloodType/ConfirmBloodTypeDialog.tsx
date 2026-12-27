import { useQueryClient } from '@tanstack/react-query';
import { bloodTypeFailure, confirmDonorBloodType, CONFIRMABLE_BLOOD_TYPES } from '@yawar/shared/bloodTypeStaff';
import type { BloodType } from '@yawar/shared';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useApi } from '../../api/context';
import { Alert, Button, Modal } from '../../ui';
import { INTAKE_QUERY_KEY } from '../intakeView';
import { CONFIRMED_TEXT, CONFLICT_TEXT, CORRECTIONS_QUERY_KEY, NOT_FOUND_TEXT, questionText, SENDING_TEXT, signText, spokenType } from './bloodTypeText';
import '../donor.css';
import './bloodType.css';

export interface ConfirmBloodTypeDialogProps {
  /** Kept in memory only: it goes to the path of the API call and nowhere else (never the URL of the page). */
  donorId: string;
  /** What ties the dialog to the person: the line of the intake or the request. */
  subject: ReactNode;
  /** `confirmed`: the type was saved. */
  onClose: (confirmed: boolean) => void;
}

/**
 * The confirmation of the blood type of one donor (YAW-431, role recruitment), in two steps: choose one of the 8 types, then
 * read it back large and confirm, because the donor cannot change it afterwards. The type is health data: it lives in the state
 * of this component only and goes away with it. The request is sent with the API client and not as a TanStack mutation, whose
 * cache would keep the value after it settles.
 */
export function ConfirmBloodTypeDialog({ donorId, subject, onClose }: ConfirmBloodTypeDialogProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [chosen, setChosen] = useState<BloodType | null>(null);
  const [step, setStep] = useState<'choose' | 'review' | 'sending' | 'failed' | 'done' | 'gone'>('choose');
  // True while a request is out: a second press does not send another one.
  const running = useRef(false);
  const message = useRef<HTMLDivElement>(null);
  const sending = step === 'sending';
  const choices = useRef<HTMLFieldSetElement>(null);
  const question = useRef<HTMLDivElement>(null);

  // The focus goes to the choice (the chosen type when coming back) or to the question to read before confirming. The first
  // time it waits for the effect of Modal, which opens the dialog.
  const shown = useRef(false);
  const focusStep = () => {
    if (step === 'done' || step === 'gone' || step === 'failed') message.current?.focus();
    else if (step === 'review') question.current?.focus();
    else if (step === 'choose') (choices.current?.querySelector<HTMLInputElement>('input:checked') ?? choices.current?.querySelector('input'))?.focus();
  };
  useLayoutEffect(() => {
    if (shown.current) focusStep();
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    shown.current = true;
    focusStep();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function confirm() {
    if (running.current || chosen === null) return;
    running.current = true;
    setStep('sending');
    try {
      await confirmDonorBloodType(api, donorId, chosen);
    } catch (error) {
      const kind = bloodTypeFailure(error);
      if (kind === 'donor-not-found') {
        setChosen(null);
        setStep('gone');
      } else setStep(kind === 'changed-meanwhile' ? 'failed' : 'review');
      return;
    } finally {
      running.current = false;
    }
    setChosen(null);
    setStep('done');
    void queryClient.invalidateQueries({ queryKey: CORRECTIONS_QUERY_KEY });
    void queryClient.invalidateQueries({ queryKey: INTAKE_QUERY_KEY });
  }

  function close() {
    if (!running.current) onClose(step === 'done');
  }

  // The question and the choice stay on screen while it is being sent and after a failure that can be repeated.
  const reviewing = (step === 'review' || step === 'sending' || step === 'failed') && chosen !== null;

  return (
    <Modal
      open
      onClose={close}
      title="Confirmar tipo de sangre"
      closeLabel="Cerrar diálogo"
      closeDisabled={sending}
      footer={
        step === 'done' || step === 'gone' ? (
          <Button onClick={close}>Cerrar</Button>
        ) : (
          <>
            <Button variant="secondary" disabled={sending} onClick={close}>
              Cancelar
            </Button>
            {reviewing && (
              <Button variant="secondary" disabled={sending} onClick={() => setStep('choose')}>
                Volver
              </Button>
            )}
            {reviewing ? (
              <Button loading={sending} onClick={() => void confirm()}>
                {step === 'failed' ? 'Reintentar' : `Sí, confirmar ${chosen}`}
              </Button>
            ) : (
              <Button disabled={chosen === null} onClick={() => setStep('review')}>
                Continuar
              </Button>
            )}
          </>
        )
      }
    >
      <p className="blood-type__subject">{subject}</p>
      {step === 'choose' && (
        // No <form>: a native submission could put the choice in the URL.
        <fieldset className="blood-type__choices" ref={choices}>
          <legend>Tipo de sangre</legend>
          <div className="blood-type__options">
            {CONFIRMABLE_BLOOD_TYPES.map((type) => (
              <div className="choice" key={type}>
                <input
                  className="choice__input"
                  type="radio"
                  name="blood-type"
                  id={`blood-type-${type}`}
                  autoComplete="off"
                  checked={chosen === type}
                  onChange={() => setChosen(type)}
                />
                <label className="choice__label" htmlFor={`blood-type-${type}`}>
                  <strong>{type}</strong> {signText(type)}
                </label>
              </div>
            ))}
          </div>
        </fieldset>
      )}
      {reviewing && (
        <div className="blood-type__review" ref={question} tabIndex={-1}>
          <p>{questionText(chosen)}</p>
          <p className="blood-type__chosen">{chosen}</p>
          <p className="blood-type__spoken">{spokenType(chosen)}</p>
        </div>
      )}
      {/* The one live region of the dialog, mounted with it: progress and result. */}
      <div role="status" className="blood-type__status" ref={message} tabIndex={-1}>
        {sending && (
          <Alert tone="info" live={false}>
            <p>{SENDING_TEXT}</p>
          </Alert>
        )}
        {step === 'failed' && (
          <Alert tone="warning" live={false}>
            <p>{CONFLICT_TEXT}</p>
          </Alert>
        )}
        {step === 'gone' && (
          <Alert tone="warning" live={false}>
            <p>{NOT_FOUND_TEXT}</p>
          </Alert>
        )}
        {step === 'done' && (
          <Alert tone="success" live={false}>
            <p>{CONFIRMED_TEXT}</p>
          </Alert>
        )}
      </div>
    </Modal>
  );
}
