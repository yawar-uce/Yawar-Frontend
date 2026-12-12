import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Field, Select, TextInput } from './Field';

afterEach(cleanup);

describe('TextInput', () => {
  it('associates the label with the control', () => {
    render(<TextInput label="Nombre" />);

    expect(screen.getByLabelText('Nombre').tagName).toBe('INPUT');
  });

  it('marks a required field with a visible "(obligatorio)" and the required attribute', () => {
    render(<TextInput label="Nombre" required />);

    expect(screen.getByText('(obligatorio)')).toBeDefined();
    expect((screen.getByLabelText(/Nombre/) as HTMLInputElement).required).toBe(true);
  });

  it('is optional by default: no marker, no required attribute', () => {
    render(<TextInput label="Nombre" />);

    expect(screen.queryByText('(obligatorio)')).toBeNull();
    expect((screen.getByLabelText('Nombre') as HTMLInputElement).required).toBe(false);
  });

  it('wires the hint through aria-describedby', () => {
    render(<TextInput label="Teléfono" hint="Con código de país" />);

    const input = screen.getByLabelText('Teléfono');
    const hint = screen.getByText('Con código de país');
    expect(input.getAttribute('aria-describedby')).toBe(hint.id);
  });

  it('wires hint and error through aria-describedby, marks invalid and announces the error', () => {
    render(<TextInput label="Teléfono" hint="Con código de país" error="Número no válido" />);

    const input = screen.getByLabelText('Teléfono');
    const hint = screen.getByText('Con código de país');
    const error = screen.getByRole('alert');
    expect(error.textContent).toBe('Número no válido');
    expect(input.getAttribute('aria-describedby')).toBe(`${hint.id} ${error.id}`);
    expect(input.getAttribute('aria-invalid')).toBe('true');
  });

  it('keeps the error linked and aria-invalid but without role="alert" when announceError is false', () => {
    render(<TextInput label="Teléfono" error="Número no válido" announceError={false} />);

    const input = screen.getByLabelText('Teléfono');
    const error = screen.getByText('Número no válido');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(error.hasAttribute('role')).toBe(false);
    expect(input.getAttribute('aria-describedby')).toBe(error.id);
    expect(input.getAttribute('aria-invalid')).toBe('true');
  });

  it('has no aria-invalid, no aria-describedby and no alert without error or hint', () => {
    render(<TextInput label="Nombre" />);

    const input = screen.getByLabelText('Nombre');
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    expect(input.hasAttribute('aria-describedby')).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('forwards the ref and native props', () => {
    const ref = createRef<HTMLInputElement>();
    const onChange = vi.fn();
    render(
      <TextInput
        label="Correo"
        ref={ref}
        type="email"
        name="email"
        placeholder="a@b.c"
        maxLength={40}
        className="wide"
        onChange={onChange}
      />,
    );

    const input = screen.getByLabelText('Correo') as HTMLInputElement;
    expect(ref.current).toBe(input);
    expect(input.type).toBe('email');
    expect(input.name).toBe('email');
    expect(input.placeholder).toBe('a@b.c');
    expect(input.maxLength).toBe(40);
    expect(input.classList.contains('ui-input')).toBe(true);
    expect(input.classList.contains('wide')).toBe(true);
    fireEvent.change(input, { target: { value: 'x@y.z' } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(input.value).toBe('x@y.z');
  });

  it('uses a given id', () => {
    render(<TextInput label="Nombre" id="mi-nombre" />);

    expect(screen.getByLabelText('Nombre').id).toBe('mi-nombre');
  });

  it('keeps two fields independent', () => {
    render(
      <>
        <TextInput label="Uno" error="Falla uno" />
        <TextInput label="Dos" />
      </>,
    );

    expect(screen.getByLabelText('Uno').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByLabelText('Dos').hasAttribute('aria-invalid')).toBe(false);
    expect(screen.getByLabelText('Uno').id).not.toBe(screen.getByLabelText('Dos').id);
  });
});

describe('aria-describedby merging', () => {
  it('TextInput keeps a consumer aria-describedby together with the hint and error ids', () => {
    render(
      <>
        <p id="extra">Ayuda externa</p>
        <TextInput label="Teléfono" hint="Con código de país" error="No válido" aria-describedby="extra" />
      </>,
    );

    const input = screen.getByLabelText('Teléfono');
    const hint = screen.getByText('Con código de país');
    const error = screen.getByRole('alert');
    expect(input.getAttribute('aria-describedby')).toBe(`${hint.id} ${error.id} extra`);
  });

  it('TextInput uses only the consumer aria-describedby when there is no hint or error', () => {
    render(<TextInput label="Nombre" aria-describedby="extra" />);

    expect(screen.getByLabelText('Nombre').getAttribute('aria-describedby')).toBe('extra');
  });

  it('Select keeps a consumer aria-describedby together with the hint id', () => {
    render(
      <Select label="Canal" hint="Cómo te avisamos" aria-describedby="extra">
        <option value="a">A</option>
      </Select>,
    );

    const hint = screen.getByText('Cómo te avisamos');
    expect(screen.getByLabelText('Canal').getAttribute('aria-describedby')).toBe(`${hint.id} extra`);
  });

  it('Select uses only the consumer aria-describedby when there is no hint or error', () => {
    render(
      <Select label="Canal" aria-describedby="extra">
        <option value="a">A</option>
      </Select>,
    );

    expect(screen.getByLabelText('Canal').getAttribute('aria-describedby')).toBe('extra');
  });
});

describe('Select', () => {
  it('associates the label and lets the user pick an option', () => {
    const onChange = vi.fn();
    render(
      <Select label="Sexo" onChange={onChange} defaultValue="">
        <option value="">Elige</option>
        <option value="FEMALE">Femenino</option>
        <option value="MALE">Masculino</option>
      </Select>,
    );

    const select = screen.getByLabelText('Sexo') as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 'FEMALE' } });

    expect(select.tagName).toBe('SELECT');
    expect(select.value).toBe('FEMALE');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect((screen.getByRole('option', { name: 'Masculino' }) as HTMLOptionElement).selected).toBe(false);
    expect((screen.getByRole('option', { name: 'Femenino' }) as HTMLOptionElement).selected).toBe(true);
  });

  it('forwards the ref and native props and wires error, required and hint', () => {
    const ref = createRef<HTMLSelectElement>();
    render(
      <Select label="Canal" ref={ref} name="channel" required hint="Cómo te avisamos" error="Elige un canal">
        <option value="a">A</option>
      </Select>,
    );

    const select = screen.getByLabelText(/Canal/) as HTMLSelectElement;
    expect(ref.current).toBe(select);
    expect(select.name).toBe('channel');
    expect(select.required).toBe(true);
    expect(screen.getByText('(obligatorio)')).toBeDefined();
    expect(select.getAttribute('aria-invalid')).toBe('true');
    expect(select.getAttribute('aria-describedby')).toBe(
      `${screen.getByText('Cómo te avisamos').id} ${screen.getByRole('alert').id}`,
    );
  });
});

describe('Field', () => {
  it('passes the wiring to a custom control', () => {
    render(
      <Field label="Notas" error="Demasiado largo" required>
        {(control) => <textarea {...control} />}
      </Field>,
    );

    const area = screen.getByLabelText(/Notas/);
    expect(area.tagName).toBe('TEXTAREA');
    expect(area.getAttribute('aria-invalid')).toBe('true');
    expect(area.getAttribute('aria-describedby')).toBe(screen.getByRole('alert').id);
  });
});
