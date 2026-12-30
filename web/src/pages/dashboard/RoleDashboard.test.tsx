import type { Role } from '@yawar/shared';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../../auth/context';
import { DASHBOARD_CARDS, DASHBOARD_TITLES } from './dashboardConfig';
import { CardGrid, RoleDashboard, StaffDashboard } from './RoleDashboard';

function renderWith(ui: ReactNode, roles: Role[] | null) {
  const auth: AuthContextValue = {
    state: roles
      ? { status: 'authenticated', session: { name: 'Ana Torres', roles } }
      : { status: 'anonymous' },
    login: vi.fn(),
    register: vi.fn(),
    loginWithGoogle: vi.fn(),
    logout: vi.fn(),
    getToken: vi.fn(),
  };
  render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter>{ui}</MemoryRouter>
    </AuthContext.Provider>,
  );
}

afterEach(cleanup);

describe('CardGrid', () => {
  // "Mi perfil" has a route; "Registrar unidades" (a staff task) is still pending.
  const pending = DASHBOARD_CARDS.logistics.find((card) => card.id === 'record-units')!;
  const cards = [DASHBOARD_CARDS.donor[0], pending];

  it('makes the title of a card with a route the link, and keeps the description as its description', () => {
    renderWith(<CardGrid cards={cards} />, ['donor']);

    const link = screen.getByRole('link', { name: 'Mi perfil' });

    expect(link.getAttribute('href')).toBe('/donor/profile');
    expect(link.closest('h2')).not.toBeNull();
    expect(link.getAttribute('aria-describedby')).toBeTruthy();
    expect(screen.getByText(DASHBOARD_CARDS.donor[0].description).id).toBe(link.getAttribute('aria-describedby'));
  });

  it('shows a card without a route as plain text with a "Próximamente" badge', () => {
    renderWith(<CardGrid cards={cards} />, ['donor']);

    const card = screen.getByRole('article', { name: 'Registrar unidades' });

    expect(within(card).getByText('Próximamente')).toBeDefined();
    expect(within(card).queryByRole('link')).toBeNull();
    expect(within(card).queryByRole('button')).toBeNull();
    expect(card.querySelector('a, button, [tabindex]')).toBeNull();
  });

  it('describes the heading of a pending card with its text and badge, so heading navigation announces the state', () => {
    renderWith(<CardGrid cards={cards} />, ['donor']);

    const heading = screen.getByRole('heading', { level: 2, name: 'Registrar unidades' });
    const ids = (heading.getAttribute('aria-describedby') ?? '').split(' ');

    expect(ids).toHaveLength(2);
    expect(ids.map((id) => document.getElementById(id)?.textContent)).toEqual([
      pending.description,
      'Próximamente',
    ]);
  });

  it('uses the heading level it is given', () => {
    renderWith(<CardGrid cards={cards} headingLevel={3} />, ['donor']);

    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(2);
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
  });

  it('does not use a list, so a page keeps a single list of its own', () => {
    renderWith(<CardGrid cards={cards} />, ['donor']);

    expect(screen.queryByRole('list')).toBeNull();
  });
});

describe('RoleDashboard', () => {
  it.each(['recruitment', 'logistics', 'hospital', 'administrator', 'auditor'] as const)(
    'shows the h1, the greeting and the cards of %s',
    (role) => {
      renderWith(<RoleDashboard role={role} />, [role]);

      expect(screen.getByRole('heading', { level: 1, name: DASHBOARD_TITLES[role] })).toBeDefined();
      expect(screen.getByText('Hola, Ana Torres.')).toBeDefined();
      for (const { title } of DASHBOARD_CARDS[role]) {
        expect(screen.getByRole('heading', { level: 2, name: title })).toBeDefined();
      }
    },
  );

  it('does not invent data: only titles, descriptions and badges', () => {
    renderWith(<RoleDashboard role="logistics" />, ['logistics']);

    // The cold chain (YAW-249), the inventory, the requests (YAW-299) and the traceability (YAW-385) and the indicators (YAW-425) have their screens: five links; the rest are still "Próximamente".
    expect(screen.getAllByText('Próximamente')).toHaveLength(DASHBOARD_CARDS.logistics.length - 5);
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/staff/cold-chain', '/staff/inventory', '/staff/traceability', '/staff/requests', '/staff/analytics']);
    expect(screen.queryByText(/\d/)).toBeNull();
  });

  it('leaves out the greeting when the session has no name', () => {
    renderWith(<RoleDashboard role="hospital" />, null);

    expect(screen.queryByText(/Hola,/)).toBeNull();
  });
});

describe('StaffDashboard', () => {
  it('shows the panel of the only staff role, ignoring the donor role Keycloak adds', () => {
    renderWith(<StaffDashboard />, ['donor', 'logistics']);

    expect(screen.getByRole('heading', { level: 1, name: 'Panel de logística' })).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Portal del donante' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Mi perfil' })).toBeNull();
  });

  it('groups the cards of several roles by role, in a fixed order', () => {
    renderWith(<StaffDashboard />, ['auditor', 'recruitment', 'donor']);

    expect(screen.getByRole('heading', { level: 1, name: 'Portal del personal' })).toBeDefined();
    const groups = screen.getAllByRole('region');
    expect(groups.map((group) => within(group).getByRole('heading', { level: 2 }).textContent)).toEqual([
      'Panel de reclutamiento',
      'Panel de auditoría',
    ]);
    expect(within(groups[0]).getAllByRole('heading', { level: 3 })).toHaveLength(DASHBOARD_CARDS.recruitment.length);
    expect(within(groups[1]).getAllByRole('heading', { level: 3 })).toHaveLength(DASHBOARD_CARDS.auditor.length);
  });

  it('says so when the account has no staff role', () => {
    renderWith(<StaffDashboard />, ['donor']);

    expect(screen.getByText('No hay paneles para tu cuenta')).toBeDefined();
  });
});
