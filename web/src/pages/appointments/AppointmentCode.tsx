import { appointmentReference } from '@yawar/shared/appointmentReference';
import { codeName, groupCode } from './codeDisplay';
import './appointmentCode.css';

/** What the donor is told to do with the code. */
export const SHOW_CODE_TEXT = 'Muestra este código al llegar al punto.';

/**
 * A code as it is seen and as it is heard: grouped for the eye («0a1 b2c»), spelled for a screen reader («Código de cita: 0 a 1 b 2
 * c»). The visual text is hidden from assistive technology and the spelled one is hidden from the eye, so each audience gets one.
 */
export function CodeValue({ code }: { code: string }) {
  return (
    <>
      <span aria-hidden="true">{groupCode(code)}</span>
      <span className="visually-hidden">{codeName(code)}</span>
    </>
  );
}

/**
 * The code of one of the donor's own appointments. Reception staff sees no names, so it finds the donor by this code: both
 * screens derive it from the id of the appointment with the same helper (@yawar/shared/appointmentReference). When two
 * appointments of a staff list end the same way the staff screen shows more characters; the donor's six are still the end of
 * them. It is part of the id, not personal data, and it is shown only to the donor it belongs to.
 */
export function AppointmentCode({ appointmentId }: { appointmentId: string }) {
  return (
    <p className="appointment-code">
      <span className="appointment-code__label" aria-hidden="true">
        Código de cita
      </span>
      <strong className="appointment-code__value">
        <CodeValue code={appointmentReference(appointmentId)} />
      </strong>
      <span className="appointment-code__hint">{SHOW_CODE_TEXT}</span>
    </p>
  );
}
