import { BLOOD_TYPES, type BloodType, type StockItem, type UnitComponent } from '@yawar/shared/inventory';
import { bankText, bloodTypeText, formatUnitDate, unitComponentText, unitsText } from '@yawar/shared/inventoryView';
import { useState } from 'react';
import { Card, EmptyState } from '../ui';
import { InventoryFrame, ReadError } from './inventory/InventoryFrame';
import { BLOOD_TYPE_OPTIONS, COMPONENT_OPTIONS, NO_STOCK, NO_STOCK_DETAIL, NOTE_STOCK, SOLD_OUT, STOCK_PATH, TITLE_STOCK } from './inventory/inventoryText';
import { BankSelect, CriticalMark, OptionSelect } from './inventory/UnitBits';
import { useBankNames, useInventoryCache, useReadFailure, useStock } from './inventory/useInventory';

/** The lines of one blood type, in the order of the server, with their total. */
function groupsOf(items: readonly StockItem[]): Array<{ bloodType: BloodType; total: number; lines: StockItem[] }> {
  return BLOOD_TYPES.map((bloodType) => {
    const lines = items.filter((item) => item.bloodType === bloodType);
    return { bloodType, lines, total: lines.reduce((sum, line) => sum + line.available, 0) };
  }).filter((group) => group.lines.length > 0);
}

/**
 * «Disponibilidad de sangre» (GET /stock): how many units are available by blood type, component and bank. Counts only: a
 * hospital never sees a unit, and this screen has no link to one. The server filters, counts and says which lines are critical
 * or ran out; nothing is derived here.
 */
export function HospitalStock() {
  const [bankId, setBankId] = useState('');
  const [bloodType, setBloodType] = useState<BloodType | ''>('');
  const [component, setComponent] = useState<UnitComponent | ''>('');
  const banks = useBankNames();
  const { refresh } = useInventoryCache();
  const stock = useStock({ bankId: bankId || undefined, bloodType: bloodType || undefined, component: component || undefined });
  const failure = useReadFailure(stock.data ? null : stock.error);
  const items = stock.data?.data.items ?? [];
  const groups = groupsOf(items);
  const total = items.reduce((sum, item) => sum + item.available, 0);
  const loading = stock.isPending;

  return (
    <InventoryFrame
      title={TITLE_STOCK}
      note={NOTE_STOCK}
      status={loading ? 'Cargando las existencias…' : stock.data ? `${total === 1 ? '1 unidad disponible' : `${total} unidades disponibles`} con estos filtros.` : ''}
      loading={loading}
      updatedAt={stock.data ? stock.dataUpdatedAt : 0}
      dataAgeSeconds={stock.data?.dataAgeSeconds}
      refreshing={stock.isFetching}
      refreshFailed={Boolean(stock.data && stock.error)}
      onRefresh={() => void refresh()}
    >
      <form className="inv-filters" aria-label="Filtros" onSubmit={(event) => event.preventDefault()}>
        <OptionSelect label="Tipo de sangre" all="Todos" value={bloodType} options={BLOOD_TYPE_OPTIONS} onChange={setBloodType} />
        <OptionSelect label="Componente" all="Todos" value={component} options={COMPONENT_OPTIONS} onChange={setComponent} />
        <BankSelect value={bankId} options={banks.options} onChange={setBankId} />
      </form>

      {failure && <ReadError failure={failure} title="No pudimos cargar las existencias" path={STOCK_PATH} onRetry={() => void stock.refetch()} />}

      {stock.data && groups.length === 0 && <EmptyState title={NO_STOCK} description={NO_STOCK_DETAIL} />}

      {groups.length > 0 && (
        <ul className="inv-cards" aria-label="Existencias por tipo de sangre">
          {groups.map((group) => (
            <li key={group.bloodType}>
              <Card as="section" heading={`Tipo ${bloodTypeText(group.bloodType)}`} headingLevel={2} className="inv-stock-card">
                <p className="inv-stock-card__total">{unitsText(group.total)}</p>
                <ul className="inv-lines">
                  {group.lines.map((line) => (
                    <li key={`${line.bankId}|${line.component}`}>
                      <span className="inv-lines__name">
                        {unitComponentText(line.component)} · {bankText(line.bankId, banks.names)}
                      </span>
                      <span className="inv-lines__count">{line.available === 0 ? SOLD_OUT : unitsText(line.available)}</span>
                      {line.critical && <CriticalMark />}
                      {/* A line that ran out has no unit left, so no expiry (the service sends null). */}
                      {line.earliestExpiry && <span className="inv-lines__detail">La primera caduca el {formatUnitDate(line.earliestExpiry)}</span>}
                    </li>
                  ))}
                </ul>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </InventoryFrame>
  );
}
