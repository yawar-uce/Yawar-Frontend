import { describe, expect, it } from 'vitest';
import { COLD_CHAIN_PATH } from '../coldChain/coldChainText';
import { coldChainUnitPath, daysOf, filtersOf, paramsOf, rangeText, unitPath, unitsLink } from './inventoryText';

const BANK = '3f1b6a52-8c1e-4d6f-9a57-0b6f6c1d2e01';

describe('the filters in the address', () => {
  it('reads every filter and counts the pages from 1, as people do', () => {
    const filters = filtersOf(new URLSearchParams(`tipo=O_NEG&componente=RBC&estado=QUARANTINE&banco=${BANK}&dias=7&pagina=3`));

    expect(filters).toEqual({ bloodType: 'O_NEG', component: 'RBC', status: 'QUARANTINE', bankId: BANK, expiringWithinDays: 7, page: 2 });
  });

  it('ignores what is not a value of the contract instead of sending it', () => {
    const filters = filtersOf(new URLSearchParams('tipo=O-&componente=SANGRE&estado=EXPIRED&banco=quito&dias=400&pagina=0'));

    expect(filters).toEqual({ bloodType: undefined, component: undefined, status: undefined, bankId: undefined, expiringWithinDays: undefined, page: 0 });
  });

  it('writes only what is set, and never the first page', () => {
    expect(paramsOf({ page: 0 }).toString()).toBe('');
    expect(paramsOf({ status: 'AVAILABLE', expiringWithinDays: 0, page: 1 }).toString()).toBe('estado=AVAILABLE&dias=0&pagina=2');
    expect(filtersOf(paramsOf({ bloodType: 'AB_POS', bankId: BANK, page: 4 }))).toMatchObject({ bloodType: 'AB_POS', bankId: BANK, page: 4 });
  });

  it('links to the units with some filters, and to one unit', () => {
    expect(unitsLink()).toBe('/staff/inventory/units');
    expect(unitsLink({ status: 'QUARANTINE' })).toBe('/staff/inventory/units?estado=QUARANTINE');
    expect(unitPath('c1000000-0000-4000-8000-000000000001')).toBe('/staff/inventory/units/c1000000-0000-4000-8000-000000000001');
  });
});

describe('«por vencer en N días»', () => {
  it('accepts an integer from 0 to 365 typed with digits', () => {
    expect(daysOf('0')).toBe(0);
    expect(daysOf(' 7 ')).toBe(7);
    expect(daysOf('365')).toBe(365);
    for (const bad of [null, '', '366', '-1', '1.5', 'siete', '1000']) expect(daysOf(bad), String(bad)).toBeUndefined();
  });
});

describe('rangeText', () => {
  it('says which units of the total the page shows', () => {
    expect(rangeText(0, 20, 7, 7)).toBe('Mostrando 1–7 de 7 unidades');
    expect(rangeText(1, 20, 20, 57)).toBe('Mostrando 21–40 de 57 unidades');
    expect(rangeText(0, 20, 1, 1)).toBe('Mostrando 1–1 de 1 unidad');
    expect(rangeText(0, 20, 0, 0)).toBe('0 unidades');
  });
});

describe('the link to the cold chain', () => {
  it('opens the detail of a refrigerator in the cold-chain screen, by the parameter that screen reads', () => {
    expect(coldChainUnitPath('f1000000-0000-4000-8000-0000003f9a1c')).toBe(`${COLD_CHAIN_PATH}?unidad=f1000000-0000-4000-8000-0000003f9a1c`);
  });
});
