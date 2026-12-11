import { effectiveRoles, ROLES, type Role } from '@yawar/shared';
import { useId, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../auth/context';
import { Card, EmptyState, Icon } from '../../ui';
import { DASHBOARD_CARDS, DASHBOARD_TITLES, type DashboardCard } from './dashboardConfig';
import './dashboard.css';

/**
 * Page frame of every dashboard: the h1 and a greeting with the name from the session. The name is only shown, never
 * logged or stored.
 */
export function DashboardPage({ title, children }: { title: string; children?: ReactNode }) {
  const { state } = useAuth();
  const name = state.status === 'authenticated' ? state.session.name : '';

  return (
    <div className="dash">
      <h1>{title}</h1>
      {name && <p className="dash__greeting">Hola, {name}.</p>}
      {children}
    </div>
  );
}

/**
 * One task. With `to` the title is the link and a stretched `::after` makes the whole card the target, so the link keeps
 * the plain name of the task. Without `to` it is plain text and a "Próximamente" badge: not a link, not a button.
 * Cards are not list items on purpose: the pages keep a single list, the one of the donor's consents.
 */
function TaskCard({ card, headingLevel }: { card: DashboardCard; headingLevel: 2 | 3 }) {
  const descriptionId = useId();
  const badgeId = useId();
  const headingId = useId();
  const { title, description, icon, to } = card;

  if (!to) {
    // Card does not let the caller describe its heading, so the markup of a pending card is written here with the same
    // classes. With aria-describedby, heading navigation announces the title, the description and "Próximamente".
    // TODO: replace by <Card> once it accepts a `headingDescribedBy` (restyle branch).
    const Heading = `h${headingLevel}` as const;

    return (
      <article className="ui-card dash-card dash-card--soon" aria-labelledby={headingId}>
        <Heading
          className="ui-card__heading"
          id={headingId}
          aria-describedby={`${descriptionId} ${badgeId}`}
        >
          <span className="dash-card__head">
            <span className="dash-card__icon" aria-hidden="true">
              <Icon icon={icon} size={24} />
            </span>
            <span>{title}</span>
          </span>
        </Heading>
        <div className="ui-card__body">
          <p id={descriptionId} className="dash-card__text">
            {description}
          </p>
        </div>
        <div className="ui-card__footer">
          <span id={badgeId} className="dash-card__badge">
            Próximamente
          </span>
        </div>
      </article>
    );
  }

  return (
    <Card
      as="article"
      className="dash-card dash-card--link"
      headingLevel={headingLevel}
      heading={
        <span className="dash-card__head">
          <span className="dash-card__icon" aria-hidden="true">
            <Icon icon={icon} size={24} />
          </span>
          <Link className="dash-card__link" to={to} aria-describedby={descriptionId}>
            {title}
          </Link>
        </span>
      }
    >
      <p id={descriptionId} className="dash-card__text">
        {description}
      </p>
    </Card>
  );
}

/** A responsive grid of task cards; `headingLevel` is the level of the card titles in the page outline. */
export function CardGrid({ cards, headingLevel = 2 }: { cards: readonly DashboardCard[]; headingLevel?: 2 | 3 }) {
  return (
    <div className="dash-grid">
      {cards.map((card) => (
        <TaskCard key={card.id} card={card} headingLevel={headingLevel} />
      ))}
    </div>
  );
}

/** The dashboard of one role: its h1 and its cards. */
export function RoleDashboard({ role }: { role: Role }) {
  return (
    <DashboardPage title={DASHBOARD_TITLES[role]}>
      <CardGrid cards={DASHBOARD_CARDS[role]} />
    </DashboardPage>
  );
}

/** One role's block inside the dashboard of a user with several staff roles. */
function RoleGroup({ role }: { role: Role }) {
  const headingId = useId();

  return (
    <section className="dash-group" aria-labelledby={headingId}>
      <h2 id={headingId} className="dash-group__title">
        {DASHBOARD_TITLES[role]}
      </h2>
      <CardGrid cards={DASHBOARD_CARDS[role]} headingLevel={3} />
    </section>
  );
}

/**
 * The staff entry (`/staff`). One staff role shows that role's panel; several roles show the cards of all of them,
 * grouped by role under "Portal del personal". Keycloak also grants `donor` to staff accounts: effectiveRoles drops it.
 */
export function StaffDashboard() {
  const { state } = useAuth();
  const held = state.status === 'authenticated' ? effectiveRoles(state.session.roles) : [];
  const roles = ROLES.filter((role) => role !== 'donor' && held.includes(role));

  if (roles.length === 0) {
    return (
      <DashboardPage title="Portal del personal">
        <EmptyState title="No hay paneles para tu cuenta" description="Tu cuenta no tiene un rol del personal asignado." />
      </DashboardPage>
    );
  }
  if (roles.length === 1) return <RoleDashboard role={roles[0]} />;

  return (
    <DashboardPage title="Portal del personal">
      {roles.map((role) => (
        <RoleGroup key={role} role={role} />
      ))}
    </DashboardPage>
  );
}
