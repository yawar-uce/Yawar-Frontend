import { CONFIRMABLE_BLOOD_TYPES } from '@yawar/shared/bloodTypeStaff';
import type { BloodType } from '@yawar/shared';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Modal } from '../../ui';
import { questionText, signText, spokenType } from './bloodTypeText';
import '../donor.css';
import './bloodType.css';

export interface ConfirmBloodTypeDialogProps {
  /** Kept in memory only: it goes to the path of the API call and nowhere else (never the URL of the page). */
  donorId: string;
  /** What ties the dialog to the person: the line of the intake or the request. */
  subject: ReactNode;
  onClose: () => void;
}

/**
 * The confirmation of the blood type of one donor (YAW-431, role recruitment), in two steps: choose one of the 8 types, then
 * read it back large and confirm, because the donor cannot change it afterwards. The type is health data: it lives in the state
 * of this component only and goes away with it.
 */
export function ConfirmBloodTypeDialog({ subject, onClose }: ConfirmBloodTypeDialogProps) {
  const [chosen, setChosen] = useState<BloodType | null>(null);
  const [step, setStep] = useState<'choose' | 'review'>('choose');
  const choices = useRef<HTMLFieldSetElement>(null);
  const question = useRef<HTMLDivElement>(null);

  // The focus goes to the choice (the chosen type when coming back) or to the question to read before confirming. The first
  // time it waits for the effect of Modal, which opens the dialog.
  const shown = useRef(false);
  const focusStep = () => {
    if (step === 'review') question.current?.focus();
    else (choices.current?.querySelector<HTMLInputElement>('input:checked') ?? choices.current?.querySelector('input'))?.focus();
  };
  useLayoutEffect(() => {
    if (shown.current) focusStep();
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    shown.current = true;
    focusStep();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Modal
      open
      onClose={onClose}
      title="Confirmar tipo de sangre"
      closeLabel="Cerrar diálogo"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          {step === 'review' && (
            <Button variant="secondary" onClick={() => setStep('choose')}>
              Volver
            </Button>
          )}
          {step === 'choose' || chosen === null ? (
            <Button disabled={chosen === null} onClick={() => setStep('review')}>
              Continuar
            </Button>
          ) : (
            <Button>Sí, confirmar {chosen}</Button>
          )}
        </>
      }
    >
      <p className="blood-type__subject">{subject}</p>
      {step === 'choose' || chosen === null ? (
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
      ) : (
        <div className="blood-type__review" ref={question} tabIndex={-1}>
          <p>{questionText(chosen)}</p>
          <p className="blood-type__chosen">{chosen}</p>
          <p className="blood-type__spoken">{spokenType(chosen)}</p>
        </div>
      )}
    </Modal>
  );
}
