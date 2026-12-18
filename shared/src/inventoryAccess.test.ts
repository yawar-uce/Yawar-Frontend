import { describe, expect, it } from 'vitest';
import {
  canEditThresholds,
  canReadInventory,
  canReadStock,
  canWriteUnits,
  INVENTORY_READ_ROLES,
  STOCK_ROLES,
  THRESHOLD_WRITE_ROLES,
  UNIT_WRITE_ROLES,
} from './inventoryAccess';
import { ROLES, type Role } from './roles';

// The role table of contracts/ms-inventory.openapi.yaml, one row per role.
const TABLE: Readonly<Record<Role, { stock: boolean; read: boolean; writeUnits: boolean; editThresholds: boolean }>> = {
  donor: { stock: false, read: false, writeUnits: false, editThresholds: false },
  recruitment: { stock: false, read: false, writeUnits: false, editThresholds: false },
  logistics: { stock: true, read: true, writeUnits: true, editThresholds: false },
  hospital: { stock: true, read: false, writeUnits: false, editThresholds: false },
  administrator: { stock: true, read: true, writeUnits: false, editThresholds: true },
  auditor: { stock: true, read: true, writeUnits: false, editThresholds: false },
};

describe('inventory permissions', () => {
  it.each(ROLES)('gives %s exactly what the contract gives it', (role) => {
    expect({
      stock: canReadStock([role]),
      read: canReadInventory([role]),
      writeUnits: canWriteUnits([role]),
      editThresholds: canEditThresholds([role]),
    }).toEqual(TABLE[role]);
  });

  it('lists the roles of each operation as the contract does', () => {
    expect([...STOCK_ROLES].sort()).toEqual(['administrator', 'auditor', 'hospital', 'logistics']);
    expect([...INVENTORY_READ_ROLES].sort()).toEqual(['administrator', 'auditor', 'logistics']);
    expect(UNIT_WRITE_ROLES).toEqual(['logistics']);
    expect(THRESHOLD_WRITE_ROLES).toEqual(['administrator']);
  });

  it('a hospital sees the aggregated stock and nothing else', () => {
    expect(canReadStock(['hospital'])).toBe(true);
    expect(canReadInventory(['hospital'])).toBe(false);
  });

  it('an auditor reads everything and writes nothing', () => {
    expect(canReadInventory(['auditor'])).toBe(true);
    expect(canWriteUnits(['auditor'])).toBe(false);
    expect(canEditThresholds(['auditor'])).toBe(false);
  });

  it('adds up the roles of an account, and ignores roles it does not know and an empty list', () => {
    expect(canWriteUnits(['auditor', 'logistics'])).toBe(true);
    expect(canEditThresholds(['logistics', 'administrator'])).toBe(true);
    expect(canReadStock(['offline_access', 'agent'])).toBe(false);
    expect(canReadStock([])).toBe(false);
  });
});
