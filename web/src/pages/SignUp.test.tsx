import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../auth/context';
import { SignUp } from './SignUp';

function renderSignUp(google?: boolean) {
  const auth: AuthContextValue = {
    state: { status: 'anonymous' },
    login: vi.fn(),
    register: vi.fn(),
    loginWithGoogle: vi.fn(),
    logout: vi.fn(),
    getToken: vi.fn(),
  };
  render(
    <AuthContext.Provider value={auth}>
      <SignUp google={google} />
    </AuthContext.Provider>,
  );
  return auth;
}

const typeEmail = (value: string) =>
  fireEvent.change(screen.getByLabelText('Correo electrónico'), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const acceptConsent = () => fireEvent.click(screen.getByRole('checkbox'));

afterEach(cleanup);

describe('SignUp', () => {
  it('shows no Google button where Google is off, and the email form is the only way', () => {
    renderSignUp(false);

    expect(screen.queryByRole('button', { name: 'Continuar con Google' })).toBeNull();
    expect(screen.queryByText(/Al volver de Google/)).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: 'Regístrate con tu correo' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Continuar con correo' })).toBeDefined();
  });

  it('hu01_sc1 continues to Keycloak with the email once consent is accepted', () => {
    const auth = renderSignUp();
    typeEmail('  ana@example.test ');
    acceptConsent();

    press('Continuar con correo');

    expect(auth.register).toHaveBeenCalledWith('/donor', 'ana@example.test');
  });

  it('hu01_sc3 does not continue without consent and explains why', () => {
    const auth = renderSignUp();
    typeEmail('ana@example.test');

    press('Continuar con correo');

    expect(screen.getByRole('alert').textContent).toContain('Necesitamos tu consentimiento');
    expect(auth.register).not.toHaveBeenCalled();
  });

  it.each(['ana', 'ana@example', 'ana@example..test', 'ana@.example.test', `${'a'.repeat(250)}@example.test`])('rejects the invalid email %s', (invalid) => {
    const auth = renderSignUp();
    typeEmail(invalid);
    acceptConsent();

    press('Continuar con correo');

    expect(screen.getByRole('alert').textContent).toBe('Escribe un correo electrónico válido.');
    expect(auth.register).not.toHaveBeenCalled();
  });

  it('links each error to its control and announces both when the form is empty', () => {
    renderSignUp();

    press('Continuar con correo');

    const alerts = screen.getAllByRole('alert').map((alert) => alert.textContent);
    expect(alerts).toEqual([
      'Escribe un correo electrónico válido.',
      'Necesitamos tu consentimiento para tratar tus datos (LOPDP) y crear tu cuenta.',
    ]);
    const email = screen.getByLabelText('Correo electrónico');
    expect(email.getAttribute('aria-invalid')).toBe('true');
    expect(email.getAttribute('aria-describedby')).toBe('email-error');
    const consent = screen.getByRole('checkbox');
    expect(consent.getAttribute('aria-invalid')).toBe('true');
    expect(consent.getAttribute('aria-describedby')).toBe('consent-error');
  });

  it('shows no error before the first attempt', () => {
    renderSignUp();

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByLabelText('Correo electrónico').hasAttribute('aria-invalid')).toBe(false);
  });

  it('hu02_sc1 goes to Google without any mandatory form', () => {
    const auth = renderSignUp();

    press('Continuar con Google');

    expect(auth.loginWithGoogle).toHaveBeenCalledWith('/donor');
  });

  it('lets an existing donor sign in', () => {
    const auth = renderSignUp();

    press('Ingresar');

    expect(auth.login).toHaveBeenCalledWith('/donor');
  });
});
