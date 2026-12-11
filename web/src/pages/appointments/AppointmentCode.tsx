import { referenceLabel } from '@yawar/shared/appointmentReference';
import './appointmentCode.css';

/** What the donor is told to do with the code. */
export const SHOW_CODE_TEXT = 'Muestra este código al llegar al punto.';

/**
 * The code of one of the donor's own appointments, «Cita …a1b2c3». Reception staff sees no names, so it finds the donor by this
 * code: both screens derive it from the id of the appointment with the same helper (@yawar/shared/appointmentReference). When
 * two appointments of a staff list end the same way the staff screen shows more characters; the donor's six are still the end of
 * them. It is part of the id, not personal data, and it is shown only to the donor it belongs to.
 */
export function AppointmentCode({ appointmentId }: { appointmentId: string }) {
  return (
    <p className="appointment-code">
      <strong className="appointment-code__value">{referenceLabel(appointmentId)}</strong>
      <span className="appointment-code__hint">{SHOW_CODE_TEXT}</span>
    </p>
  );
}
