import { referencesOf } from '@yawar/shared/appointmentReference';
import { APPOINTMENT_BOOKED } from '@yawar/shared/testing/booking';
import { INTAKE_BOOKED } from '@yawar/shared/testing/intake';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AppointmentCode, CodeValue, SHOW_CODE_TEXT } from './AppointmentCode';
import { codeName, donorPart, groupCode, isExtended, spellCode } from './codeDisplay';

afterEach(cleanup);

describe('codeDisplay', () => {
  it('groups by three from the end, so the six characters of a donor are the last two groups', () => {
    expect(groupCode('0a1b2c')).toBe('0a1 b2c');
    expect(groupCode('aa123456')).toBe('aa 123 456');
    expect(groupCode('ff0a1b2c')).toBe('ff 0a1 b2c');
    expect(groupCode('')).toBe('');
  });

  it('spells the code one character at a time, with no ellipsis, as its accessible name', () => {
    expect(spellCode('0a1b2c')).toBe('0 a 1 b 2 c');
    expect(codeName('0a1b2c')).toBe('Código de cita: 0 a 1 b 2 c');
    expect(codeName('0a1b2c')).not.toContain('…');
  });

  it('knows a code was extended and which part the donor reads out', () => {
    expect(isExtended('0a1b2c')).toBe(false);
    expect(isExtended('ff0a1b2c')).toBe(true);
    expect(donorPart('ff0a1b2c')).toBe('0a1b2c');
  });
});

describe('AppointmentCode', () => {
  it('shows the last 6 characters of the id grouped «0a1 b2c», with the line that says what to do with it', () => {
    render(<AppointmentCode appointmentId="b1000000-0000-4000-8000-0000000A1B2C" />);

    expect(screen.getByText('0a1 b2c')).toBeDefined();
    expect(SHOW_CODE_TEXT).toBe('Muestra este código al llegar al punto.');
    expect(screen.getByText('Muestra este código al llegar al punto.')).toBeDefined();
  });

  it('is named without the ellipsis and spelled character by character for a screen reader, which skips the grouped text', () => {
    const { container } = render(<AppointmentCode appointmentId="b1000000-0000-4000-8000-0000000A1B2C" />);

    expect(screen.getByText('Código de cita: 0 a 1 b 2 c')).toBeDefined();
    expect(screen.getByText('0a1 b2c').getAttribute('aria-hidden')).toBe('true');
    expect(container.textContent).not.toContain('…');
  });

  it('writes the code in lower case, the same case as on the reception list', () => {
    render(<AppointmentCode appointmentId="b1000000-0000-4000-8000-0000000A1B2C" />);

    expect(screen.getByText('0a1 b2c')).toBeDefined();
    expect(screen.queryByText('0A1 B2C')).toBeNull();
  });

  it('is the code reception derives from the same appointment: the donor\'s code is the end of the one on the list', () => {
    const id = INTAKE_BOOKED.appointmentId;
    render(<AppointmentCode appointmentId={id} />);

    const donorCode = (screen.getByText(/^Código de cita: /).textContent ?? '').replace('Código de cita: ', '').replaceAll(' ', '');
    const staffCode = referencesOf([id]).get(id);

    expect(donorCode).toBe(staffCode);
  });

  it('stays the end of the longer code reception shows when two lines of its list end the same way', () => {
    const other = 'b2000000-0000-4000-8000-0000ff000001';
    const staff = referencesOf([APPOINTMENT_BOOKED.id, other]);
    render(<AppointmentCode appointmentId={APPOINTMENT_BOOKED.id} />);

    const donorCode = (screen.getByText(/^Código de cita: /).textContent ?? '').replace('Código de cita: ', '').replaceAll(' ', '');

    expect(staff.get(APPOINTMENT_BOOKED.id)?.endsWith(donorCode)).toBe(true);
    expect(staff.get(APPOINTMENT_BOOKED.id)).not.toBe(staff.get(other));
  });

  it('shows no name and no other id, only the code', () => {
    const { container } = render(<AppointmentCode appointmentId={APPOINTMENT_BOOKED.id} />);

    expect(container.textContent).not.toContain(APPOINTMENT_BOOKED.id);
    expect(container.textContent).toBe(`Código de cita000 001Código de cita: 0 0 0 0 0 1${SHOW_CODE_TEXT}`);
  });
});

describe('CodeValue', () => {
  it('gives the eye the grouped code and a screen reader the spelled one', () => {
    const { container } = render(<CodeValue code="ff0a1b2c" />);

    expect(container.querySelector('[aria-hidden="true"]')?.textContent).toBe('ff 0a1 b2c');
    expect(container.querySelector('.visually-hidden')?.textContent).toBe('Código de cita: f f 0 a 1 b 2 c');
  });
});
