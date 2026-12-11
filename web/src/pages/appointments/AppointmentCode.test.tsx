import { referencesOf } from '@yawar/shared/appointmentReference';
import { APPOINTMENT_BOOKED } from '@yawar/shared/testing/booking';
import { INTAKE_BOOKED } from '@yawar/shared/testing/intake';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AppointmentCode, SHOW_CODE_TEXT } from './AppointmentCode';

afterEach(cleanup);

describe('AppointmentCode', () => {
  it('shows «Cita …» and the last 6 characters of the id, with the line that says what to do with it', () => {
    render(<AppointmentCode appointmentId="b1000000-0000-4000-8000-0000000A1B2C" />);

    expect(screen.getByText('Cita …0a1b2c')).toBeDefined();
    expect(SHOW_CODE_TEXT).toBe('Muestra este código al llegar al punto.');
    expect(screen.getByText('Muestra este código al llegar al punto.')).toBeDefined();
  });

  it('is the code reception derives from the same appointment: the donor\'s code is the end of the one on the list', () => {
    const id = INTAKE_BOOKED.appointmentId;
    render(<AppointmentCode appointmentId={id} />);

    const donorCode = screen.getByText(/^Cita …/).textContent?.replace('Cita …', '');
    const staffCode = referencesOf([id]).get(id);

    expect(donorCode).toBe(staffCode);
  });

  it('stays the end of the longer code reception shows when two lines of its list end the same way', () => {
    const other = 'b2000000-0000-4000-8000-0000ff000001';
    const staff = referencesOf([APPOINTMENT_BOOKED.id, other]);
    render(<AppointmentCode appointmentId={APPOINTMENT_BOOKED.id} />);

    const donorCode = screen.getByText(/^Cita …/).textContent?.replace('Cita …', '') ?? '';

    expect(staff.get(APPOINTMENT_BOOKED.id)?.endsWith(donorCode)).toBe(true);
    expect(staff.get(APPOINTMENT_BOOKED.id)).not.toBe(staff.get(other));
  });

  it('shows no name and no other id, only the code', () => {
    const { container } = render(<AppointmentCode appointmentId={APPOINTMENT_BOOKED.id} />);

    expect(container.textContent).not.toContain(APPOINTMENT_BOOKED.id);
    expect(container.textContent).toBe(`Cita …000001${SHOW_CODE_TEXT}`);
  });
});
