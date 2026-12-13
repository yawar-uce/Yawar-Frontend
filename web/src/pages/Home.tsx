import { CalendarCheck, MapPin, Network, Snowflake, Tent, UserPlus, type LucideIcon } from 'lucide-react';
import { useAuth } from '../auth/context';
import { HeroArt } from '../brand/HeroArt';
import { Button, ButtonLink, Card, Icon } from '../ui';
import './home.css';

interface ValuePoint {
  icon: LucideIcon;
  title: string;
  text: string;
}

const VALUE_POINTS: ReadonlyArray<ValuePoint> = [
  {
    icon: Network,
    title: 'Una red de donación',
    text: 'Donantes, hospitales y bancos de sangre de Ecuador coordinados en una misma red.',
  },
  {
    icon: CalendarCheck,
    title: 'Citas con horario',
    text: 'Reservas un horario con cupo libre en el punto que elijas.',
  },
  {
    icon: Snowflake,
    title: 'Trazabilidad y cadena de frío',
    text: 'Seguimiento de cada donación y control de la cadena de frío, del punto de donación al hospital.',
  },
];

const STEPS: ReadonlyArray<{ title: string; text: string }> = [
  {
    title: 'Crea tu cuenta',
    text: 'Con tu correo o con Google. Puedes completar tu perfil después; lo necesitarás completo el día que dones.',
  },
  {
    title: 'Elige punto y horario',
    text: 'Ves los puntos de donación con sus cupos libres y reservas tu cita.',
  },
  {
    title: 'Dona',
    text: 'Acude a tu cita. El personal del punto confirma si puedes donar.',
  },
];

/**
 * The start page. One hero for everybody (same eyebrow, same h1, same lede, same boxes), then the sections for visitors.
 * What depends on the session is only the block of calls to action and the password hint under it:
 *  - while the session is checked the page is already the visitor's, and the block of calls to action is a hidden box of
 *    the same size (the buttons only redirect, but a signed-in user must not see them and then lose them);
 *  - a visitor gets the sign-up and sign-in buttons, a signed-in user the button to their portal.
 * So when the answer arrives nothing in the hero moves, and a signed-in user never sees the landing swapped for another
 * page (CLS). The sections below the hero are not rendered for a signed-in user; they are below the first screen.
 *
 * Visitors never trigger an API call here: the list of donation points does not exist yet (YAW-238), so the page only
 * says what is coming. The calls to action are worded differently from the header's "Crear cuenta" and "Iniciar sesión" on
 * purpose: each control of the page keeps a unique accessible name.
 */
export function Home() {
  const { state, login } = useAuth();
  const signedIn = state.status === 'authenticated';

  return (
    <div className="home">
      <section className="home-hero" aria-labelledby="home-title">
        <div className="home-hero__copy">
          <p className="home-eyebrow">Yawar significa sangre en kichwa</p>
          <h1 id="home-title">
            Dona <span className="home-hero__accent">sangre</span> en Ecuador. Reserva tu cita en pocos pasos.
          </h1>
          <p className="home-hero__lede">
            Yawar conecta a donantes, hospitales y bancos de sangre en una sola red, para que cada donación llegue a
            quien la necesita.
          </p>
          {/* One box for every state, so it is the same element before and after the answer. */}
          <div className="home-actions" aria-hidden={state.status === 'loading' ? true : undefined}>
            {state.status === 'loading' && (
              // Two boxes like the two buttons of a visitor.
              <>
                <span className="home-actions__ghost" />
                <span className="home-actions__ghost" />
              </>
            )}
            {state.status === 'anonymous' && (
              <>
                <ButtonLink to="/signup" size="lg" icon={<Icon icon={UserPlus} />}>
                  Crear mi cuenta de donante
                </ButtonLink>
                <Button variant="secondary" size="lg" onClick={() => void login('/')}>
                  Ya tengo cuenta: entrar
                </Button>
              </>
            )}
            {state.status === 'authenticated' && (
              <>
                {state.session.roles.includes('donor') ? (
                  <ButtonLink to="/donor" size="lg">
                    Ir a mi portal de donante
                  </ButtonLink>
                ) : (
                  <ButtonLink to="/staff" size="lg">
                    Ir al portal del personal
                  </ButtonLink>
                )}
                <span className="home-actions__ghost" aria-hidden="true" />
              </>
            )}
          </div>
          {!signedIn && (
            <p className="home-hero__hint" id="password-recovery">
              ¿Olvidaste tu contraseña? En la página de inicio de sesión elige «¿Olvidaste tu contraseña?» y te
              enviaremos un enlace por correo. El enlace sirve una sola vez y vence en 30 minutos. Si te registraste con
              Google, entra con «Continuar con Google».
            </p>
          )}
        </div>
        <HeroArt className="home-hero__art" />
      </section>

      {!signedIn && <VisitorSections />}
    </div>
  );
}

function VisitorSections() {
  const { login } = useAuth();

  return (
    <>
      <section className="home-section" aria-labelledby="home-what">
        <h2 id="home-what" className="home-section__title">
          Qué es Yawar
        </h2>
        <ul className="home-values" role="list">
          {VALUE_POINTS.map(({ icon, title, text }) => (
            <li key={title}>
              <Card
                as="article"
                heading={
                  <>
                    <span className="home-value__icon" aria-hidden="true">
                      <Icon icon={icon} size={24} />
                    </span>
                    {title}
                  </>
                }
                headingLevel={3}
                className="home-value"
              >
                <p>{text}</p>
              </Card>
            </li>
          ))}
        </ul>
      </section>

      <section className="home-section" aria-labelledby="home-how">
        <h2 id="home-how" className="home-section__title">
          Cómo donar
        </h2>
        <ol className="home-steps" role="list">
          {STEPS.map(({ title, text }, index) => (
            <li key={title} className="home-step">
              <span className="home-step__number" aria-hidden="true">
                {index + 1}
              </span>
              <h3>{title}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="home-section home-points" aria-labelledby="home-points">
        <h2 id="home-points" className="home-section__title">
          Puntos de donación
        </h2>
        <p className="home-points__intro">
          Cada punto muestra su horario y los cupos libres de cada día, para que elijas lo que mejor te quede.
        </p>
        <div className="home-points__kinds">
          <div className="home-kind">
            <Icon icon={MapPin} size={24} />
            <h3>Puntos fijos</h3>
            <p>Lugares de donación con un horario regular, donde puedes reservar tu cita.</p>
          </div>
          <div className="home-kind">
            <Icon icon={Tent} size={24} />
            <h3>Puntos temporales</h3>
            <p>Jornadas y campañas en un lugar y en fechas concretas.</p>
          </div>
        </div>
        <p className="home-points__note">
          Pronto podrás ver aquí la lista de puntos con sus horarios y cupos libres.
        </p>
        <div className="home-actions">
          <ButtonLink to="/signup">Quiero donar: crear mi cuenta</ButtonLink>
          <Button variant="secondary" onClick={() => void login('/')}>
            Entrar a mi cuenta
          </Button>
        </div>
      </section>
    </>
  );
}
