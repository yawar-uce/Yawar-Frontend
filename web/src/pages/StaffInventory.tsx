import type { CriticalStock } from '@yawar/shared/inventory';
import { bankText, bloodTypeText, unitComponentText } from '@yawar/shared/inventoryView';
import { useState } from 'react';
import { ButtonLink, Table, type TableColumn } from '../ui';
import { InventoryFrame, ReadError } from './inventory/InventoryFrame';
import { INVENTORY_PATH, NO_CRITICAL, NOTE_TIME, THRESHOLDS_PATH, TITLE_SUMMARY, unitsLink } from './inventory/inventoryText';
import { BankSelect, CriticalMark } from './inventory/UnitBits';
import { useBankNames, useInventoryCache, useReadFailure, useStockSummary } from './inventory/useInventory';

/**
 * «Resumen de inventario» (GET /stock/summary) for logistics, administration and audit: the available stock by blood type, the
 * units in quarantine, the ones that expire soon and the stocks below their minimum. Every number is the server's.
 */
export function StaffInventory() {
  const [bankId, setBankId] = useState('');
  const banks = useBankNames();
  const { refresh } = useInventoryCache();
  const query = useStockSummary(bankId || undefined);
  const failure = useReadFailure(query.data ? null : query.error);
  const summary = query.data?.data;
  const loading = query.isPending;
  const scope = bankId ? { bankId } : {};

  const criticalColumns: ReadonlyArray<TableColumn<CriticalStock>> = [
    { key: 'bloodType', header: 'Tipo de sangre', render: (line) => bloodTypeText(line.bloodType) },
    { key: 'component', header: 'Componente', render: (line) => unitComponentText(line.component) },
    { key: 'bankId', header: 'Banco', render: (line) => bankText(line.bankId, banks.names) },
    // Every row is a stock the server reports below its minimum: the same mark the availability screen uses.
    { key: 'state', header: 'Estado', render: () => <CriticalMark /> },
  ];

  return (
    <InventoryFrame
      title={TITLE_SUMMARY}
      note={NOTE_TIME}
      status={loading ? 'Cargando el resumen…' : summary ? `${summary.available} disponibles, ${summary.quarantined} en cuarentena, ${summary.expiringSoon} por vencer.` : ''}
      loading={loading}
      updatedAt={query.data ? query.dataUpdatedAt : 0}
      dataAgeSeconds={query.data?.dataAgeSeconds}
      refreshing={query.isFetching}
      refreshFailed={Boolean(query.data && query.error)}
      onRefresh={() => void refresh()}
    >
      <form className="inv-filters" aria-label="Filtros" onSubmit={(event) => event.preventDefault()}>
        <BankSelect value={bankId} options={banks.options} onChange={setBankId} />
      </form>

      <div className="donor-actions">
        <ButtonLink to={unitsLink(scope)}>Ver unidades</ButtonLink>
        <ButtonLink variant="secondary" to={THRESHOLDS_PATH}>
          Umbrales de existencias
        </ButtonLink>
      </div>

      {failure && <ReadError failure={failure} title="No pudimos cargar el resumen" path={INVENTORY_PATH} onRetry={() => void query.refetch()} />}

      {summary && (
        <>
          <section className="inv-section" aria-labelledby="inv-totals">
            <h2 id="inv-totals">Unidades</h2>
            <dl className="inv-tiles">
              <div className="inv-tile">
                <dt>Disponibles</dt>
                <dd>{summary.available}</dd>
              </div>
              <div className="inv-tile inv-tile--warning">
                <dt>En cuarentena</dt>
                <dd>{summary.quarantined}</dd>
              </div>
              <div className="inv-tile inv-tile--warning">
                <dt>Por vencer en {summary.expiringWithinDays} días</dt>
                <dd>{summary.expiringSoon}</dd>
              </div>
              <div className="inv-tile">
                <dt>Reservadas</dt>
                <dd>{summary.reserved}</dd>
              </div>
              <div className="inv-tile">
                <dt>En tránsito</dt>
                <dd>{summary.inTransit}</dd>
              </div>
            </dl>
            <div className="donor-actions">
              <ButtonLink variant="ghost" to={unitsLink({ ...scope, status: 'QUARANTINE' })}>
                Ver unidades en cuarentena
              </ButtonLink>
              <ButtonLink variant="ghost" to={unitsLink({ ...scope, expiringWithinDays: summary.expiringWithinDays })}>
                Ver unidades por vencer
              </ButtonLink>
            </div>
          </section>

          <section className="inv-section" aria-labelledby="inv-by-type">
            <h2 id="inv-by-type">Disponibles por tipo de sangre</h2>
            <dl className="inv-tiles inv-tiles--types">
              {summary.byBloodType.map((line) => (
                <div key={line.bloodType} className="inv-tile">
                  <dt>{bloodTypeText(line.bloodType)}</dt>
                  <dd>{line.available}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="inv-section" aria-labelledby="inv-critical">
            <h2 id="inv-critical">Existencias bajo el mínimo</h2>
            {summary.critical.length === 0 ? (
              <p>{NO_CRITICAL}</p>
            ) : (
              <Table
                caption="Existencias por debajo de su mínimo"
                captionHidden
                columns={criticalColumns}
                rows={summary.critical}
                getRowKey={(line) => `${line.bankId}|${line.bloodType}|${line.component}`}
                rowHeaderKey="bloodType"
              />
            )}
          </section>
        </>
      )}
    </InventoryFrame>
  );
}
