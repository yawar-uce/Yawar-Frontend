import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../auth/context';
import { emailMatches } from './deleteConfirm';

interface Props {
  /**
   * Deletes the account. Until the deletion is wired in, the route passes nothing and the form stays
   * disabled with a note (remove NOT_AVAILABLE_NOTE when the handler arrives).
   */
  onConfirm?: (email: string) => Promise<void>;
}

const NOT_AVAILABLE_NOTE = 'La eliminación se activará en la próxima versión.';

export function DonorDeleteAccount({ onConfirm }: Props) {
  const { state } = useAuth();
  const heading = useRef<HTMLHeadingElement>(null);
  const [typed, setTyped] = useState('');
  const [understood, setUnderstood] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    heading.current?.focus();
  }, []);

  // The address to compare with comes from the session and stays in memory; it is never printed.
  const expected = state.status === 'authenticated' ? state.session.email : undefined;
  const available = onConfirm !== undefined;
  const matches = emailMatches(typed, expected);
  const ready = available && matches && understood && !submitting;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || !onConfirm) return;
    setSubmitting(true);
    try {
      await onConfirm(typed.trim());
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <h1 ref={heading} tabIndex={-1}>
        Eliminar mi cuenta
      </h1>
      <p>
        <Link to="/donor/profile">Volver a mi perfil</Link>
      </p>

      <section className="danger" aria-labelledby="delete-warning">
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
      </section>

      <form onSubmit={(event) => void submit(event)} aria-describedby="delete-warning" noValidate>
        {!available && (
          <p className="notice" role="note">
            {NOT_AVAILABLE_NOTE}
          </p>
        )}
        {available && expected === undefined && (
          <p role="alert">
            No pudimos leer el correo de tu sesión. Cierra sesión, vuelve a ingresar e inténtalo de
            nuevo.
          </p>
        )}

        <label htmlFor="delete-email">Para confirmar, escribe el correo de tu cuenta</label>
        <input
          id="delete-email"
          type="email"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="Escribe tu correo"
          value={typed}
          disabled={!available || submitting}
          aria-describedby="delete-match"
          onChange={(event) => setTyped(event.target.value)}
        />
        <p id="delete-match" aria-live="polite" className="meta">
          {typed.trim() === ''
            ? ''
            : matches
              ? 'El correo coincide.'
              : 'El correo todavía no coincide con el de tu cuenta.'}
        </p>

        <div className="check">
          <input
            id="delete-understood"
            type="checkbox"
            checked={understood}
            disabled={!available || submitting}
            onChange={(event) => setUnderstood(event.target.checked)}
          />
          <label htmlFor="delete-understood">Entiendo que es irreversible</label>
        </div>

        <p>
          <button type="submit" className="danger-button" disabled={!ready} aria-busy={submitting}>
            {submitting ? 'Eliminando…' : 'Eliminar mi cuenta definitivamente'}
          </button>
        </p>
      </form>
    </>
  );
}
