import { useQueryClient } from '@tanstack/react-query';
import { deleteMyAccount } from '@yawar/shared';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useApi } from '../api/context';
import { useAuth } from '../auth/context';
import { Alert, Button, Card, TextInput } from '../ui';
import { emailMatches } from './deleteConfirm';
import { deleteErrorMessage, type DonorFailure, donorFailureOf, needsNewSignIn } from './donorMessages';
import './donor.css';

export function DonorDeleteAccount() {
  const api = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { state, login, logout } = useAuth();
  const heading = useRef<HTMLHeadingElement>(null);
  const alert = useRef<HTMLDivElement>(null);
  // Blocks a second DELETE between the click and the re-render that disables the button.
  const inFlight = useRef(false);
  const [typed, setTyped] = useState('');
  const [understood, setUnderstood] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState<DonorFailure>();

  useEffect(() => {
    heading.current?.focus();
  }, []);

  useEffect(() => {
    if (failure !== undefined) alert.current?.focus();
  }, [failure]);

  // The address to compare with comes from the session and stays in memory; it is never printed.
  const expected = state.status === 'authenticated' ? state.session.email : undefined;
  const matches = emailMatches(typed, expected);
  const ready = matches && understood && !submitting;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || inFlight.current) return;
    inFlight.current = true;
    setSubmitting(true);
    setFailure(undefined);

    try {
      await deleteMyAccount(api, typed.trim());
    } catch (error) {
      // Nothing was deleted (or repeating the request is safe): let the donor try again.
      inFlight.current = false;
      setSubmitting(false);
      setFailure(donorFailureOf(error));
      return;
    }

    // The account is gone: drop what the app holds, end the session and go back to the start.
    queryClient.clear();
    try {
      await logout();
    } catch {
      // The identity account no longer exists, so a failed sign-out changes nothing here.
    }
    void navigate('/', { replace: true });
  }

  return (
    <div className="donor-page">
      <h1 ref={heading} tabIndex={-1}>
        Eliminar mi cuenta
      </h1>
      <p>
        <Link to="/donor/profile">Volver a mi perfil</Link>
      </p>

      <section aria-labelledby="delete-warning">
        {/* Already on the page when it loads, so it is static: read in order, not announced as a live region. */}
        <Alert tone="danger" live={false} className="donor-warning">
          <h2 id="delete-warning">Esta acción es inmediata e irreversible</h2>
          <p>
            Cuando confirmes, tu cuenta se elimina al instante. No podremos recuperarla ni deshacerlo,
            y tendrás que crear una cuenta nueva si quieres volver a donar con Yawar.
          </p>
          <h3>Qué se elimina</h3>
          <ul>
            <li>tus datos personales y de salud, incluido el tipo de sangre;</li>
            <li>tu cuenta de acceso a Yawar;</li>
            <li>tus consentimientos, que se retiran.</li>
          </ul>
          <h3>Qué se conserva</h3>
          <ul>
            <li>
              el historial de donaciones, sin ningún dato que te identifique, para mantener la
              trazabilidad de las unidades de sangre.
            </li>
          </ul>
          <p>
            Antes de continuar, quizá quieras{' '}
            <Link to="/donor/export">descargar una copia de tus datos</Link>. Después de eliminar la
            cuenta ya no podrás hacerlo.
          </p>
        </Alert>
      </section>

      <Card>
        <form onSubmit={(event) => void submit(event)} aria-describedby="delete-warning" noValidate>
          {expected === undefined && (
            <Alert tone="danger" className="donor-gap">
              <p>
                No pudimos leer el correo de tu sesión. Cierra sesión, vuelve a ingresar e inténtalo
                de nuevo.
              </p>
            </Alert>
          )}
          {failure !== undefined && (
            <Alert tone="danger" live={false} ref={alert} tabIndex={-1} className="donor-gap">
              <p>{deleteErrorMessage(failure)}</p>
              {needsNewSignIn(failure.status) && (
                <Button variant="secondary" onClick={() => void login('/donor')}>
                  Ingresar de nuevo
                </Button>
              )}
            </Alert>
          )}

          <TextInput
            id="delete-email"
            label="Para confirmar, escribe el correo de tu cuenta"
            type="email"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="Escribe tu correo"
            value={typed}
            disabled={submitting}
            aria-describedby="delete-match"
            onChange={(event) => setTyped(event.target.value)}
          />
          <p id="delete-match" aria-live="polite" className="donor-match">
            {typed.trim() === ''
              ? ''
              : matches
                ? 'El correo coincide.'
                : 'El correo todavía no coincide con el de tu cuenta.'}
          </p>

          <div className="choice choice--check">
            <input
              className="choice__input"
              id="delete-understood"
              type="checkbox"
              checked={understood}
              disabled={submitting}
              onChange={(event) => setUnderstood(event.target.checked)}
            />
            <label className="choice__label" htmlFor="delete-understood">
              Entiendo que es irreversible
            </label>
          </div>

          <div className="donor-actions donor-actions--after">
            <Button type="submit" variant="danger" disabled={!ready} loading={submitting}>
              {submitting ? 'Eliminando…' : 'Eliminar mi cuenta definitivamente'}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
