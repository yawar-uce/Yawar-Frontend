import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { chunkFileName, STAFF_CORE_ANCHOR } from './staffCore';

const ROOT = join(import.meta.dirname, '../../..');

describe('the name of the staff-core chunk', () => {
  it('names the chunk that holds the frame of the staff screens, whatever else it holds', () => {
    expect(chunkFileName({ moduleIds: ['/repo/shared/src/inventoryView.ts', '/repo/web/src/pages/inventory/InventoryFrame.tsx'] })).toBe('assets/staff-core-[hash].js');
    expect(chunkFileName({ moduleIds: ['C:\\repo\\web\\src\\pages\\inventory\\InventoryFrame.tsx'] })).toBe('assets/staff-core-[hash].js');
  });

  it('leaves every other chunk with the name Vite gives it', () => {
    for (const moduleIds of [[], ['/repo/web/src/pages/inventory/UnitBits.tsx'], ['/repo/web/src/pages/StaffUnits.tsx'], ['/repo/other/InventoryFrame.tsx']]) {
      expect(chunkFileName({ moduleIds })).toBe('assets/[name]-[hash].js');
    }
  });

  it('is anchored to a module that exists: a renamed file would leave the chunk without its name', () => {
    expect(existsSync(join(ROOT, STAFF_CORE_ANCHOR))).toBe(true);
  });
});
