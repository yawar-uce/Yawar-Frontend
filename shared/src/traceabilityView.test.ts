import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import { inventoryFailureText } from './inventoryFailure';
import { MISSING_LINKS, RESERVATION_STATUSES, type MissingLink } from './traceability';
import { traceabilityFailure } from './traceabilityFailure';
import { EVENT_TYPES, eventTypeText, exportRangeError, missingLinkText, reservationStatusText, timelineOf } from './traceabilityView';
import { CHAIN_DELIVERED, CHAIN_INCOMPLETE, TRACEABILITY_PROBLEMS } from './testing/traceabilityFixtures';

/** The timeline as one line an entry: a missing link between brackets. */
const lines = (types: string[], missingLinks: MissingLink[]) =>
  timelineOf({ missingLinks, timeline: types.map((eventType, index) => ({ position: index + 1, eventId: `e${index}`, eventType, producer: 'ms-inventory', occurredAt: '2026-12-10T14:10:00Z' })) }).map(
    ({ kind, title }) => (kind === 'missing' ? `[${title}]` : title),
  );

describe('timelineOf', () => {
  it('writes every event of a complete chain in the order of the service', () => {
    const entries = timelineOf(CHAIN_DELIVERED);

    expect(entries.map(({ title }) => title)).toEqual([
      'Donación registrada',
      'Unidad ingresada al inventario',
      'Unidad liberada y disponible',
      'Unidad reservada para una solicitud',
      'Reserva liberada',
      'Unidad reservada para una solicitud',
      'Unidad despachada',
      'Unidad entregada al hospital',
    ]);
    expect(entries[0]).toEqual({ key: CHAIN_DELIVERED.timeline[0].eventId, kind: 'event', title: 'Donación registrada', at: '2026-12-10T14:10:00Z', producer: 'ms-appointments' });
    expect(new Set(entries.map(({ key }) => key)).size).toBe(entries.length);
  });

  it('puts what is missing of an incomplete chain where it belongs, without an instant', () => {
    expect(timelineOf(CHAIN_INCOMPLETE)).toEqual([
      { key: 'DONATION', kind: 'missing', title: 'Falta el registro de la donación' },
      { key: 'REGISTRATION', kind: 'missing', title: 'Falta el ingreso de la unidad al inventario' },
      expect.objectContaining({ kind: 'event', title: 'Unidad liberada y disponible' }),
    ]);
  });

  it('puts the entry in the stock after the donation', () => {
    expect(lines(['appointments.donation.recorded', 'inventory.unit.available'], ['REGISTRATION'])).toEqual([
      'Donación registrada',
      '[Falta el ingreso de la unidad al inventario]',
      'Unidad liberada y disponible',
    ]);
  });

  it('puts the reservation and its request before the dispatch, the dispatch before the delivery', () => {
    expect(lines(['inventory.unit.registered', 'inventory.units.delivered'], ['RESERVATION', 'REQUEST', 'DISPATCH'])).toEqual([
      'Unidad ingresada al inventario',
      '[Falta el momento de la reserva]',
      '[Falta la solicitud del hospital]',
      '[Falta el despacho]',
      'Unidad entregada al hospital',
    ]);
  });

  it('puts the excursion before the block it caused', () => {
    expect(lines(['inventory.unit.available', 'inventory.unit.blocked'], ['EXCURSION'])).toEqual([
      'Unidad liberada y disponible',
      '[Falta la excursión de temperatura]',
      'Unidad puesta en cuarentena',
    ]);
  });

  it('puts a link at the end when nothing that follows it is known, and copes with no event at all', () => {
    expect(lines(['inventory.unit.available'], ['DISPATCH'])).toEqual(['Unidad liberada y disponible', '[Falta el despacho]']);
    expect(lines([], ['DONATION'])).toEqual(['[Falta el registro de la donación]']);
  });
});

describe('words', () => {
  it('shows a type of event this client does not know as it came', () => {
    expect(eventTypeText('inventory.unit.irradiated')).toBe('inventory.unit.irradiated');
    expect(eventTypeText('toString')).toBe('toString');
  });

  it('has different words for every event the services publish today', () => {
    const domains = new Set(EVENT_TYPES.map((type) => type.split('.')[0]));
    expect([...domains].sort()).toEqual(['appointments', 'coldchain', 'distribution', 'donors', 'inventory', 'notifications']);
    const words = EVENT_TYPES.map(eventTypeText);
    expect(new Set(words).size).toBe(words.length);
    for (const text of words) expect(text).toMatch(/^[A-ZÁÉÍÓÚ][a-záéíóúñ ]+$/);
    expect(eventTypeText('donors.consent.revoked')).toBe('Consentimiento retirado');
  });

  it('has words for every link and every status of a reservation, and shows an unknown one as it came', () => {
    for (const link of MISSING_LINKS) expect(missingLinkText(link)).toMatch(/^Falta /);
    expect(missingLinkText('PACKAGING' as MissingLink)).toBe('Falta un dato (PACKAGING)');
    expect(RESERVATION_STATUSES.map(reservationStatusText)).toEqual(['Reservada', 'Despachada', 'Entregada', 'Liberada', 'Sin datos']);
    expect(reservationStatusText('LOST')).toBe('LOST');
  });
});

describe('exportRangeError', () => {
  it('accepts from one day to 31, both included', () => {
    expect(exportRangeError('2026-12-14', '2026-12-14')).toBeUndefined();
    expect(exportRangeError('2026-12-01', '2026-12-31')).toBeUndefined();
  });

  it('says what is wrong with the dates', () => {
    expect(exportRangeError('', '2026-12-14')).toBe('Elige las dos fechas para exportar.');
    expect(exportRangeError('2026-12-14', '')).toBe('Elige las dos fechas para exportar.');
    expect(exportRangeError('2026-12-14', '2026-12-13')).toBe('La fecha final no puede ser anterior a la inicial.');
    expect(exportRangeError('2026-12-01', '2027-01-01')).toBe('El rango no puede superar 31 días.');
  });
});

describe('traceabilityFailure', () => {
  it('reads a refused search by donor as a rule with its own text, not as an account without permission', () => {
    const failure = traceabilityFailure(new ApiError(403, TRACEABILITY_PROBLEMS.donorFilter));

    expect(failure.kind).toBe('rejected');
    expect(inventoryFailureText(failure)).toEqual({ title: 'Búsqueda no permitida', detail: 'Solo auditoría y administración pueden buscar por donante.' });
  });

  it.each([
    [new ApiError(0), 'unreachable'],
    [new ApiError(401), 'session-expired'],
    [new ApiError(403), 'forbidden'],
    [new ApiError(404, TRACEABILITY_PROBLEMS.unitNotFound), 'not-found'],
    [new ApiError(400, TRACEABILITY_PROBLEMS.rangeTooLong), 'invalid-request'],
    [new ApiError(429, undefined, 7), 'rate-limited'],
    [new ApiError(503), 'unavailable'],
  ])('reads %s as the inventory does: %s', (error, kind) => {
    expect(traceabilityFailure(error).kind).toBe(kind);
  });

  it('shows the detail of the service for an invalid range', () => {
    expect(inventoryFailureText(traceabilityFailure(new ApiError(400, TRACEABILITY_PROBLEMS.rangeTooLong))).detail).toBe('El rango de fechas no puede superar 31 días.');
  });
});
