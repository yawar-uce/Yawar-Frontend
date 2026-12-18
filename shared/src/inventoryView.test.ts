import { describe, expect, it } from 'vitest';
import { BLOOD_TYPES, DISCARD_REASONS, STAFF_DISCARD_REASONS, STATUS_CHANGE_REASONS, UNIT_COMPONENTS, UNIT_STATUSES } from './inventory';
import {
  bankText,
  bloodTypeText,
  changeActorText,
  daysUntilExpiry,
  DISCARD_REASON_TEXT,
  discardReasonText,
  expiryLevel,
  expiryText,
  formatUnitDate,
  formatUnitDateTime,
  inventoryUpdatedText,
  pageText,
  shortId,
  staffDiscardReasonOptions,
  statusChangeReasonText,
  UNIT_STATUS_TEXT,
  unitActionsOf,
  unitComponentText,
  unitStatusText,
  unitStatusTone,
  unitsText,
  UNTYPED_TEXT,
} from './inventoryView';
import {
  BANK_QUITO,
  INVENTORY_NOW,
  STAFF_ACTOR,
  UNIT_AVAILABLE,
  UNIT_DELIVERED,
  UNIT_DISCARDED,
  UNIT_EXPIRED,
  UNIT_QUARANTINE_TYPED,
  UNIT_RESERVED,
  UNIT_UNTYPED,
} from './testing/inventoryFixtures';

describe('the history of a unit', () => {
  it('names the reason of a change: the six of a discard, «Excursión de cadena de frío» and «Manual»', () => {
    expect(STATUS_CHANGE_REASONS.map(statusChangeReasonText)).toEqual([
      'Caducada',
      'Ruptura de la cadena de frío',
      'Bolsa dañada',
      'Contaminada',
      'No superó el tamizaje',
      'Otro motivo',
      'Excursión de cadena de frío',
      'Manual',
    ]);
  });

  it('shows a reason it does not know as it came, also one named like a member of Object', () => {
    expect(statusChangeReasonText('RECALLED')).toBe('RECALLED');
    expect(statusChangeReasonText('constructor')).toBe('constructor');
  });

  it('names who made a change: «Sistema», «Migración» or «Personal» with the first eight characters of the id', () => {
    expect(changeActorText('system')).toBe('Sistema');
    expect(changeActorText('migration')).toBe('Migración');
    expect(changeActorText(STAFF_ACTOR)).toBe('Personal · 0b7f6a3e');
    // A staff member is never named: the id is all the service gives.
    expect(changeActorText('System')).toBe('Personal · System');
  });
});

describe('the labels of the enums', () => {
  it('writes the eight blood types as people say them', () => {
    expect(BLOOD_TYPES.map(bloodTypeText)).toEqual(['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+']);
  });

  it('shows a unit without a blood type as «Sin tipificar»', () => {
    expect(UNTYPED_TEXT).toBe('Sin tipificar');
    expect(bloodTypeText(null)).toBe('Sin tipificar');
    expect(bloodTypeText(undefined)).toBe('Sin tipificar');
    expect(bloodTypeText('')).toBe('Sin tipificar');
  });

  it('names every component, status and discard reason of the contract in Spanish', () => {
    expect(UNIT_COMPONENTS.map(unitComponentText)).toEqual(['Sangre total', 'Glóbulos rojos', 'Plasma', 'Plaquetas']);
    expect(UNIT_STATUSES.map(unitStatusText)).toEqual(['En cuarentena', 'Disponible', 'Reservada', 'En tránsito', 'Entregada', 'Descartada']);
    expect(DISCARD_REASONS.map(discardReasonText)).toEqual([
      'Caducada',
      'Ruptura de la cadena de frío',
      'Bolsa dañada',
      'Contaminada',
      'No superó el tamizaje',
      'Otro motivo',
    ]);
    expect(Object.keys(UNIT_STATUS_TEXT).sort()).toEqual([...UNIT_STATUSES].sort());
    expect(Object.keys(DISCARD_REASON_TEXT).sort()).toEqual([...DISCARD_REASONS].sort());
  });

  it('shows a code it does not know as it came, also one named like a member of Object', () => {
    expect(bloodTypeText('BOMBAY')).toBe('BOMBAY');
    expect(unitComponentText('CRYO')).toBe('CRYO');
    expect(unitStatusText('LOST')).toBe('LOST');
    expect(discardReasonText('RECALLED')).toBe('RECALLED');
    expect(unitStatusText('toString')).toBe('toString');
  });

  it('offers staff the five reasons of a discard, never «Caducada»', () => {
    const options = staffDiscardReasonOptions(STAFF_DISCARD_REASONS);

    expect(options.map((option) => option.value)).toEqual(['COLD_CHAIN_BREACH', 'DAMAGED', 'CONTAMINATED', 'FAILED_SCREENING', 'OTHER']);
    expect(options.map((option) => option.label)).not.toContain('Caducada');
    expect(options[4]).toEqual({ value: 'OTHER', label: 'Otro motivo' });
  });

  it('gives each status the tone of its badge, and an unknown one the neutral tone', () => {
    expect(UNIT_STATUSES.map(unitStatusTone)).toEqual(['warning', 'success', 'info', 'info', 'neutral', 'danger']);
    expect(unitStatusTone('LOST')).toBe('neutral');
  });
});

describe('banks and ids', () => {
  it('names a bank from the catalogue, or by the start of its id when the catalogue has no name', () => {
    const names = new Map([[BANK_QUITO, 'Cruz Roja Quito']]);

    expect(bankText(BANK_QUITO, names)).toBe('Cruz Roja Quito');
    expect(bankText('9a000000-0000-4000-8000-000000000009', names)).toBe('Banco 9a000000');
    expect(bankText(BANK_QUITO, undefined)).toBe('Banco 3f1b6a52');
    expect(shortId(UNIT_AVAILABLE.id)).toBe('c1000002');
  });
});

describe('dates in Ecuador time', () => {
  it('writes the day and the hour of Ecuador, whatever the zone of the device', () => {
    // 03:30Z on the 18th is still the 17th, 22:30, in Ecuador (UTC-5).
    expect(formatUnitDate('2026-12-18T03:30:00Z')).toBe('17 de diciembre de 2026');
    expect(formatUnitDateTime('2026-12-18T03:30:00Z')).toBe('17 de diciembre de 2026, 22:30');
    expect(formatUnitDate('not a date')).toBe('not a date');
  });

  it('counts whole Ecuador days to the expiry', () => {
    expect(daysUntilExpiry('2026-12-18T15:00:00Z', INVENTORY_NOW)).toBe(4);
    expect(daysUntilExpiry('2026-12-14T23:00:00Z', INVENTORY_NOW)).toBe(0);
    expect(daysUntilExpiry('2026-12-12T15:00:00Z', INVENTORY_NOW)).toBe(-2);
    // 02:00Z on the 15th is the evening of the 14th in Ecuador: still today.
    expect(daysUntilExpiry('2026-12-15T02:00:00Z', INVENTORY_NOW)).toBe(0);
  });
});

describe('the expiry of a unit', () => {
  it('is «expired» only when the SERVER says so', () => {
    expect(expiryLevel(UNIT_EXPIRED, INVENTORY_NOW)).toBe('expired');
    expect(expiryText(UNIT_EXPIRED, INVENTORY_NOW)).toBe('Caducada');
    // A past date the server has not flagged yet is «soon», never «expired»: the client does not decide it.
    expect(expiryLevel({ ...UNIT_EXPIRED, expired: false }, INVENTORY_NOW)).toBe('soon');
  });

  it('highlights a unit with fewer than 7 days left, and not one with more', () => {
    expect(expiryLevel(UNIT_AVAILABLE, INVENTORY_NOW)).toBe('soon');
    expect(expiryLevel(UNIT_QUARANTINE_TYPED, INVENTORY_NOW)).toBe('soon');
    expect(expiryLevel(UNIT_UNTYPED, INVENTORY_NOW)).toBe('ok');
    expect(expiryLevel(UNIT_RESERVED, INVENTORY_NOW)).toBe('ok');
    expect(expiryLevel({ ...UNIT_AVAILABLE, expiresAt: '2026-12-21T15:00:00Z' }, INVENTORY_NOW)).toBe('ok');
    expect(expiryLevel({ ...UNIT_AVAILABLE, expiresAt: '2026-12-20T15:00:00Z' }, INVENTORY_NOW)).toBe('soon');
    expect(expiryLevel(UNIT_UNTYPED, INVENTORY_NOW, 60)).toBe('soon');
  });

  it('does not highlight a unit that left the stock', () => {
    expect(expiryLevel(UNIT_DISCARDED, INVENTORY_NOW)).toBe('closed');
    expect(expiryLevel(UNIT_DELIVERED, INVENTORY_NOW)).toBe('closed');
    expect(expiryLevel({ ...UNIT_DELIVERED, expired: true }, INVENTORY_NOW)).toBe('closed');
  });

  it('says how long is left in words', () => {
    expect(expiryText(UNIT_AVAILABLE, INVENTORY_NOW)).toBe('Caduca en 4 días');
    expect(expiryText({ expired: false, expiresAt: '2026-12-15T15:00:00Z' }, INVENTORY_NOW)).toBe('Caduca mañana');
    expect(expiryText({ expired: false, expiresAt: '2026-12-14T23:00:00Z' }, INVENTORY_NOW)).toBe('Caduca hoy');
  });
});

describe('small texts', () => {
  it('counts units, pages and the age of the data', () => {
    expect(unitsText(1)).toBe('1 unidad');
    expect(unitsText(0)).toBe('0 unidades');
    expect(unitsText(12)).toBe('12 unidades');
    expect(pageText(0, 5)).toBe('Página 1 de 5');
    expect(pageText(4, 5)).toBe('Página 5 de 5');
    expect(pageText(0, 0)).toBe('Página 1 de 1');
    expect(inventoryUpdatedText(12)).toBe('Actualizado hace 12 s');
    expect(inventoryUpdatedText(185)).toBe('Actualizado hace 3 min');
    expect(inventoryUpdatedText(3700)).toBe('Actualizado hace 1 h');
    expect(inventoryUpdatedText(-3)).toBe('Actualizado hace 0 s');
  });
});

describe('what staff may do with a unit', () => {
  it('follows the lifecycle of the contract', () => {
    expect(unitActionsOf(UNIT_UNTYPED)).toEqual({ release: true, quarantine: false, discard: true });
    expect(unitActionsOf(UNIT_AVAILABLE)).toEqual({ release: false, quarantine: true, discard: true });
    expect(unitActionsOf(UNIT_RESERVED)).toEqual({ release: false, quarantine: true, discard: true });
    expect(unitActionsOf({ status: 'IN_TRANSIT', expired: false })).toEqual({ release: false, quarantine: false, discard: true });
    expect(unitActionsOf(UNIT_DELIVERED)).toEqual({ release: false, quarantine: false, discard: false });
    expect(unitActionsOf(UNIT_DISCARDED)).toEqual({ release: false, quarantine: false, discard: false });
  });

  it('does not offer to release a unit in quarantine that is past its expiry (the API answers 422 unit-expired)', () => {
    expect(unitActionsOf({ status: 'QUARANTINE', expired: true })).toEqual({ release: false, quarantine: false, discard: true });
  });
});
