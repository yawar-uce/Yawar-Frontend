import { useAuth } from '../auth/context';
import { Button, ButtonLink } from '../ui';
import { Logo } from './Logo';

/**
 * Site footer, the page's `contentinfo` landmark: a sibling of `<main>` on every route. Visitors also get the two ways in
 * (sign up, sign in); their names differ from the header's "Crear cuenta" and "Iniciar sesión" on purpose, so every
 * control keeps a unique accessible name.
 */
export function SiteFooter() {
  const { state, login } = useAuth();

  return (
    <footer className="site-footer">
      <div className="site-footer__inner">
        <div className="site-footer__brand">
          <Logo size="md" />
          <p>Red de gestión de donación de sangre del Ecuador.</p>
        </div>
        {state.status === 'anonymous' && (
          <nav aria-label="Pie de página" className="site-footer__links">
            <ButtonLink to="/signup" variant="ghost">
              Registrarme como donante
            </ButtonLink>
            <Button variant="ghost" onClick={() => void login('/')}>
              Ya tengo cuenta
            </Button>
          </nav>
        )}
        <p className="site-footer__privacy">
          Te pedimos tu consentimiento para tratar tus datos personales, como prevé la Ley Orgánica de Protección de
          Datos Personales (LOPDP). Puedes revisarlo en tu cuenta; retirarlo implica eliminar tu cuenta, y puedes
          descargar tus datos cuando quieras.
        </p>
      </div>
    </footer>
  );
}
