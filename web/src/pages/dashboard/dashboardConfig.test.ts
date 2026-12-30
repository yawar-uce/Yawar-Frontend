import { ROLES, STAFF_ROLES } from '@yawar/shared';
import { describe, expect, it } from 'vitest';
import { DASHBOARD_CARDS, DASHBOARD_TITLES } from './dashboardConfig';

describe('dashboard config', () => {
  it.each(ROLES)('has a title and at least one card for %s', (role) => {
    expect(DASHBOARD_TITLES[role].length).toBeGreaterThan(0);
    expect(DASHBOARD_CARDS[role].length).toBeGreaterThan(0);
  });

  it('titles the dashboards as the product names them', () => {
    expect(DASHBOARD_TITLES).toEqual({
      donor: 'Portal del donante',
      recruitment: 'Panel de reclutamiento',
      logistics: 'Panel de logística',
      hospital: 'Panel del hospital',
      administrator: 'Panel de administración',
      auditor: 'Panel de auditoría',
    });
  });

  it.each(ROLES)('gives the cards of %s unique ids and complete Spanish text', (role) => {
    const cards = DASHBOARD_CARDS[role];

    expect(new Set(cards.map((card) => card.id)).size).toBe(cards.length);
    for (const card of cards) {
      expect(card.title.trim()).not.toBe('');
      expect(card.description.trim()).toMatch(/\.$/);
      expect(card.icon).toBeTruthy();
    }
  });

  it('links only to absolute app routes, and staff never to the donor screens they cannot open', () => {
    for (const role of ROLES) {
      for (const { to } of DASHBOARD_CARDS[role]) {
        if (!to) continue;
        expect(to).toMatch(/^\/[a-z-]+(\/[a-z-]+)*$/);
        if (STAFF_ROLES.includes(role)) expect(to.startsWith('/donor')).toBe(false);
        else expect(to.startsWith('/donor')).toBe(true);
      }
    }
  });

  it('keeps the existing donor screens as links, in this order', () => {
    expect(DASHBOARD_CARDS.donor.filter((card) => card.to).map((card) => card.to)).toEqual([
      '/donor/profile',
      '/donor/consents',
      '/donor/export',
      '/donor/delete-account',
      '/donor/points',
      '/donor/appointments',
    ]);
  });

  it('says on the Mis citas card what the screen lets the donor do now: see, reschedule and cancel', () => {
    expect(DASHBOARD_CARDS.donor.find((card) => card.id === 'appointments')).toMatchObject({
      title: 'Mis citas',
      description: 'Consulta, reprograma o cancela tus citas.',
      to: '/donor/appointments',
    });
  });

  it('links the points card of recruitment and administrator to the staff screen, the roles the API allows', () => {
    for (const role of ['recruitment', 'administrator'] as const) {
      expect(DASHBOARD_CARDS[role].find((card) => card.id === 'points')?.to, role).toBe('/staff/points');
    }
    expect(ROLES.filter((role) => DASHBOARD_CARDS[role].some((card) => card.to === '/staff/points'))).toEqual([
      'recruitment',
      'administrator',
    ]);
  });

  it('places each card in the role of its user story', () => {
    const titles = (role: (typeof ROLES)[number]) => DASHBOARD_CARDS[role].map((card) => card.title);

    expect(titles('recruitment')).toEqual(['Puntos de donación', 'Registrar donación', 'Correcciones de tipo de sangre', 'Campañas', 'Indicadores']);
    expect(titles('logistics')).toEqual([
      'Cadena de frío',
      'Registrar unidades',
      'Inventario',
      'Historial de una unidad',
      'Despacho de solicitudes',
      'Indicadores',
    ]);
    expect(titles('hospital')).toEqual(['Disponibilidad de sangre', 'Solicitudes de sangre']);
    expect(titles('administrator')).toEqual([
      'Cuentas del personal',
      'Bancos de sangre y sedes',
      'Umbrales de existencias',
      'Inventario',
      'Trazabilidad',
      'Registro de eventos',
      'Solicitudes de sangre',
      'Puntos de donación',
      'Envíos de mensajes',
      'Campañas',
      'Indicadores',
    ]);
    expect(titles('auditor')).toEqual(['Registro de auditoría', 'Accesos a datos personales', 'Inventario', 'Trazabilidad', 'Registro de eventos', 'Solicitudes de sangre', 'Envíos de mensajes', 'Campañas', 'Indicadores']);
  });

  it('leaves the screens that do not exist yet without a link', () => {
    const soon = ROLES.flatMap((role) => DASHBOARD_CARDS[role].filter((card) => !card.to).map((card) => `${role}/${card.id}`));

    expect(soon).toEqual(
      expect.arrayContaining(['logistics/record-units']),
    );
    expect(soon).not.toContain('recruitment/campaigns');
    expect(soon).not.toContain('recruitment/record-donation');
    expect(soon).not.toContain('logistics/cold-chain');
  });

  it('links «Cadena de frío» of logistics, and only logistics, to the cold-chain screen (HU-14)', () => {
    expect(DASHBOARD_CARDS.logistics.find((card) => card.id === 'cold-chain')).toMatchObject({
      title: 'Cadena de frío',
      to: '/staff/cold-chain',
    });
    expect(ROLES.filter((role) => DASHBOARD_CARDS[role].some((card) => card.to === '/staff/cold-chain'))).toEqual(['logistics']);
  });

  // ms-inventory: the role table of contracts/ms-inventory.openapi.yaml.
  it('links «Inventario» to the summary for logistics, administrator and auditor, never for the hospital', () => {
    const withInventory = ROLES.filter((role) => DASHBOARD_CARDS[role].some((card) => card.to === '/staff/inventory'));

    expect(withInventory).toEqual(['logistics', 'administrator', 'auditor']);
    for (const role of withInventory) expect(DASHBOARD_CARDS[role].find((card) => card.id === 'inventory')).toMatchObject({ title: 'Inventario', to: '/staff/inventory' });
  });

  // ms-analytics: the role table of contracts/ms-analytics.openapi.yaml.
  it('links the indicators for the four roles that read them, in the same words', () => {
    const cards = ROLES.flatMap((role) => DASHBOARD_CARDS[role].filter((card) => card.to === '/staff/analytics').map((card) => ({ role, ...card })));

    expect(cards.map(({ role, id, title }) => `${role}/${id}/${title}`).sort()).toEqual(['administrator/analytics/Indicadores', 'auditor/analytics/Indicadores', 'logistics/analytics/Indicadores', 'recruitment/analytics/Indicadores']);
    expect(new Set(cards.map(({ description }) => description))).toEqual(new Set(['Consulta las donaciones, la demanda, la caducidad y las alertas de un período.']));
  });

  // ms-campaigns: the role table of contracts/ms-campaigns.openapi.yaml (HU-23).
  it('links the campaigns for the three roles that read them', () => {
    const linked = ROLES.flatMap((role) => DASHBOARD_CARDS[role].filter((card) => card.to === '/staff/campaigns').map((card) => `${role}/${card.title}`));

    expect(linked.sort()).toEqual(['administrator/Campañas', 'auditor/Campañas', 'recruitment/Campañas']);
  });

  it('tells the auditor that the campaigns are only read', () => {
    const said = (role: (typeof ROLES)[number]) => DASHBOARD_CARDS[role].find((card) => card.id === 'campaigns')?.description;

    expect(said('auditor')).toBe('Consulta las campañas de donación y sus resultados.');
    expect(said('recruitment')).toBe('Crea campañas y sigue las que nacen de una escasez real o prevista.');
    expect(said('administrator')).toBe(said('recruitment'));
  });

  // ms-traceability: the role table of contracts/ms-traceability.openapi.yaml (HU-38).
  it('links the traceability of the units for the three roles that read it', () => {
    const linked = ROLES.flatMap((role) => DASHBOARD_CARDS[role].filter((card) => card.to === '/staff/traceability').map((card) => `${role}/${card.title}`));

    expect(linked).toEqual(['logistics/Historial de una unidad', 'administrator/Trazabilidad', 'auditor/Trazabilidad']);
  });

  it('links the ledger of events for administrator and auditor only', () => {
    expect(ROLES.filter((role) => DASHBOARD_CARDS[role].some((card) => card.to === '/staff/traceability/events'))).toEqual(['administrator', 'auditor']);
  });

  // ms-distribution: the role table of contracts/ms-distribution.openapi.yaml (HU-21, HU-40).
  it('links the blood requests for the four roles that read them', () => {
    const linked = ROLES.filter((role) => DASHBOARD_CARDS[role].some((card) => card.to === '/staff/requests'));

    expect(linked).toEqual(['logistics', 'hospital', 'administrator', 'auditor']);
    expect(DASHBOARD_CARDS.logistics.find((card) => card.id === 'dispatch')?.to).toBe('/staff/requests');
    expect(DASHBOARD_CARDS.hospital.find((card) => card.id === 'requests')?.to).toBe('/staff/requests');
  });

  it('links «Disponibilidad de sangre» of the hospital, and only the hospital, to the aggregated stock', () => {
    expect(DASHBOARD_CARDS.hospital.find((card) => card.id === 'stock')).toMatchObject({ title: 'Disponibilidad de sangre', to: '/staff/stock' });
    expect(ROLES.filter((role) => DASHBOARD_CARDS[role].some((card) => card.to === '/staff/stock'))).toEqual(['hospital']);
    // Nothing of the hospital leads to a unit, the summary or the thresholds.
    expect(DASHBOARD_CARDS.hospital.filter((card) => card.to?.startsWith('/staff/inventory'))).toEqual([]);
  });

  it('links «Umbrales de existencias» of the administrator, the only role that edits them (HU-22)', () => {
    expect(DASHBOARD_CARDS.administrator.find((card) => card.id === 'thresholds')).toMatchObject({ to: '/staff/inventory/thresholds' });
    expect(ROLES.filter((role) => DASHBOARD_CARDS[role].some((card) => card.to === '/staff/inventory/thresholds'))).toEqual(['administrator']);
  });

  it('links «Registrar donación» of recruitment, and only recruitment, to the reception of donors (HU-11)', () => {
    expect(DASHBOARD_CARDS.recruitment.find((card) => card.id === 'record-donation')).toMatchObject({
      title: 'Registrar donación',
      to: '/staff/intake',
    });
    // The API answers 403 to the administrator on both intake operations, so no other role gets the card.
    expect(ROLES.filter((role) => DASHBOARD_CARDS[role].some((card) => card.to === '/staff/intake'))).toEqual(['recruitment']);
  });
});
