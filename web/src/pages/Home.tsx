import { Link } from 'react-router';
import { useAuth } from '../auth/context';

export function Home() {
  const { state } = useAuth();

  return (
    <section className="hero">
      <h1>Yawar</h1>
      <p className="gloss">Yawar significa sangre en kichwa.</p>
      <p className="lede">Red de gestión de donación de sangre del Ecuador.</p>
      {state.status === 'anonymous' && (
        <p className="actions">
          <Link className="button" to="/signup">
            Quiero ser donante: crear mi cuenta
          </Link>
        </p>
      )}
      {state.status === 'authenticated' && (
        <p className="actions">
          {state.session.roles.includes('donor') ? (
            <Link className="button" to="/donor">
              Ir a mi portal de donante
            </Link>
          ) : (
            <Link className="button" to="/staff">
              Ir al portal del personal
            </Link>
          )}
        </p>
      )}
    </section>
  );
}
