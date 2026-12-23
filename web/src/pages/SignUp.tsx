import { useState, type FormEvent } from 'react';
import { useAuth } from '../auth/context';
import { googleSignIn } from '../config';
import { Button, Card, Field } from '../ui';
import './donor.css';

/** The longest address a mailbox can have (RFC 5321): longer input is rejected before the pattern runs. */
const MAX_EMAIL_LENGTH = 254;
const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
const isEmail = (value: string) => value.length <= MAX_EMAIL_LENGTH && EMAIL.test(value);
const AFTER_SIGN_UP = '/donor';

/**
 * Entry point of both sign-up paths. The account, the password and the legally recorded consent
 * belong to Keycloak; this screen never handles a password. `google` is off where the realm has no Google identity
 * provider: the button would only lead to the plain Keycloak form.
 */
export function SignUp({ google = googleSignIn }: { google?: boolean }) {
  const { register, login, loginWithGoogle } = useAuth();
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const emailError = submitted && !isEmail(email.trim());
  const consentError = submitted && !consent;

  function submit(event: FormEvent) {
    event.preventDefault();
    setSubmitted(true);
    if (isEmail(email.trim()) && consent) void register(AFTER_SIGN_UP, email.trim());
  }

  return (
    <div className="donor-page">
      <h1>Crea tu cuenta de donante</h1>

      <Card>
        {google && (
          <>
            <Button variant="secondary" className="donor-block" onClick={() => void loginWithGoogle(AFTER_SIGN_UP)}>
              Continuar con Google
            </Button>
            <p className="donor-note">
              Al volver de Google te pediremos tu consentimiento. No hay otros datos obligatorios.
            </p>
          </>
        )}

        <h2 className="donor-or">{google ? 'O regístrate con tu correo' : 'Regístrate con tu correo'}</h2>
        <form noValidate onSubmit={submit}>
          <Field
            id="email"
            label="Correo electrónico"
            error={emailError ? 'Escribe un correo electrónico válido.' : undefined}
          >
            {(control) => (
              <input
                {...control}
                className="ui-input"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            )}
          </Field>

          <div className="ui-field">
            <div className="choice choice--check">
              <input
                className="choice__input"
                id="consent"
                type="checkbox"
                required
                checked={consent}
                onChange={(event) => setConsent(event.target.checked)}
                aria-invalid={consentError ? true : undefined}
                aria-describedby={consentError ? 'consent-error' : undefined}
              />
              <label className="choice__label" htmlFor="consent">
                Acepto el tratamiento de mis datos personales por Yawar según la LOPDP
              </label>
            </div>
            {consentError && (
              <p id="consent-error" className="ui-field__error" role="alert">
                Necesitamos tu consentimiento para tratar tus datos (LOPDP) y crear tu cuenta.
              </p>
            )}
          </div>

          <p className="donor-note">
            En los siguientes pasos confirmarás el consentimiento, verificarás tu correo y crearás
            tu contraseña.
          </p>
          <Button type="submit" className="donor-block">
            Continuar con correo
          </Button>
        </form>
      </Card>

      <p className="donor-signin">
        ¿Ya tienes cuenta?{' '}
        <Button variant="ghost" onClick={() => void login(AFTER_SIGN_UP)}>
          Ingresar
        </Button>
      </p>
    </div>
  );
}
