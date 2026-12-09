import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../auth/context';
import { DonorDeleteAccount } from './DonorDeleteAccount';

const EMAIL = 'ana.torres@example.test';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(cleanup);

function renderPage(
  onConfirm?: (email: string) => Promise<void>,
  email: string | null = EMAIL,
) {
  const auth: AuthContextValue = {
    state: { status: 'authenticated', session: { name: 'Ana Torres', email: email ?? undefined, roles: ['donor'] } },
    login: vi.fn(),
    register: vi.fn(),
    loginWithGoogle: vi.fn(),
    logout: vi.fn(),
    getToken: vi.fn(),
  };
  render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={['/donor/delete-account']}>
        <DonorDeleteAccount onConfirm={onConfirm} />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

const button = () => screen.getByRole('button', { name: 'Eliminar mi cuenta definitivamente' });
const emailInput = () => screen.getByLabelText(/escribe el correo de tu cuenta/i) as HTMLInputElement;
const checkbox = () => screen.getByLabelText('Entiendo que es irreversible') as HTMLInputElement;

describe('DonorDeleteAccount', () => {
  it('warns that it is immediate and irreversible and says what goes and what stays', () => {
    renderPage(vi.fn());

    expect(screen.getByRole('heading', { level: 1, name: 'Eliminar mi cuenta' })).toBeDefined();
    expect(screen.getByText('Esta acción es inmediata e irreversible')).toBeDefined();
    expect(screen.getByText(/no podremos recuperarla/i)).toBeDefined();
    expect(screen.getByText('Qué se elimina')).toBeDefined();
    expect(screen.getByText('Qué se conserva')).toBeDefined();
    const download = screen.getByRole('link', { name: /descargar una copia de tus datos/i });
    expect(download.getAttribute('href')).toBe('/donor/export');
  });

  it('moves the focus to the heading', () => {
    renderPage(vi.fn());

    expect(document.activeElement).toBe(
      screen.getByRole('heading', { level: 1, name: 'Eliminar mi cuenta' }),
    );
  });

  it('keeps the button disabled until the email matches and the box is ticked', () => {
    renderPage(vi.fn());
    expect(button().hasAttribute('disabled')).toBe(true);

    fireEvent.change(emailInput(), { target: { value: 'otra@example.test' } });
    fireEvent.click(checkbox());
    expect(button().hasAttribute('disabled')).toBe(true);
    expect(screen.getByText(/todavía no coincide/i)).toBeDefined();

    fireEvent.change(emailInput(), { target: { value: EMAIL } });
    expect(screen.getByText('El correo coincide.')).toBeDefined();
    expect(button().hasAttribute('disabled')).toBe(false);

    fireEvent.click(checkbox());
    expect(button().hasAttribute('disabled')).toBe(true);
  });

  it('ignores case and surrounding spaces in the typed email', () => {
    renderPage(vi.fn());

    fireEvent.change(emailInput(), { target: { value: `  ${EMAIL.toUpperCase()} ` } });
    fireEvent.click(checkbox());

    expect(button().hasAttribute('disabled')).toBe(false);
  });

  it('does not print or prefill the email of the account', () => {
    renderPage(vi.fn());

    expect(emailInput().value).toBe('');
    expect(emailInput().placeholder).toBe('Escribe tu correo');
    expect(document.body.textContent).not.toContain(EMAIL);
  });

  it('sends the typed email, trimmed, to onConfirm once confirmed', async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    renderPage(onConfirm);

    fireEvent.change(emailInput(), { target: { value: ` ${EMAIL} ` } });
    fireEvent.click(checkbox());
    fireEvent.click(button());

    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
    expect(onConfirm).toHaveBeenCalledWith(EMAIL);
  });

  it('is disabled with a note while the deletion is not wired in', () => {
    renderPage(undefined);

    expect(screen.getByText('La eliminación se activará en la próxima versión.')).toBeDefined();
    expect(emailInput().disabled).toBe(true);
    expect(checkbox().disabled).toBe(true);
    expect(button().hasAttribute('disabled')).toBe(true);
  });

  it('never enables the button when the session has no email', () => {
    renderPage(vi.fn(), null);

    expect(screen.getByRole('alert').textContent).toContain('No pudimos leer el correo');
    fireEvent.change(emailInput(), { target: { value: EMAIL } });
    fireEvent.click(checkbox());
    expect(button().hasAttribute('disabled')).toBe(true);
  });

  it('writes nothing to the browser storage', () => {
    renderPage(vi.fn());

    fireEvent.change(emailInput(), { target: { value: EMAIL } });
    fireEvent.click(checkbox());

    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('never mentions the Keycloak delete_account action', () => {
    renderPage(vi.fn());

    expect(document.body.innerHTML).not.toContain('kc_action');
    expect(document.body.innerHTML).not.toContain('delete_account');
  });
});
