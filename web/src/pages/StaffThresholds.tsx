import type { ThresholdRule } from '@yawar/shared/inventory';
import { canEditThresholds } from '@yawar/shared/inventoryAccess';
import { bankText, bloodTypeText } from '@yawar/shared/inventoryView';
import { lazy, Suspense, useState } from 'react';
import { Button, Table, type TableColumn } from '../ui';
import { InventoryFrame, ReadError } from './inventory/InventoryFrame';
import { ALL_BANKS, INVENTORY_PATH, NO_RULES, NOTE_THRESHOLDS, NOTE_THRESHOLDS_READ_ONLY, THRESHOLDS_PATH, TITLE_THRESHOLDS } from './inventory/inventoryText';
import { useBankNames, useInventoryCache, useReadFailure, useRoles, useThresholds } from './inventory/useInventory';

// The form is a chunk of its own: only an administrator who presses «Editar umbrales» downloads it.
const ThresholdsEditor = lazy(() => import('./inventory/ThresholdsEditor').then((module) => ({ default: module.ThresholdsEditor })));

const rulesText = (count: number) => (count === 1 ? '1 regla' : `${count} reglas`);

/**
 * «Umbrales de existencias» (GET /thresholds) for logistics, administration and audit: the general minimum and the rules by
 * bank and blood type, in the order of the service. Only an administrator may replace them.
 */
export function StaffThresholds() {
  const banks = useBankNames();
  const { refresh, storeThresholds } = useInventoryCache();
  const canEdit = canEditThresholds(useRoles());
  const [editing, setEditing] = useState(false);
  // What the last save did, for the live region.
  const [done, setDone] = useState('');
  const query = useThresholds();
  const failure = useReadFailure(query.data ? null : query.error);
  const thresholds = query.data?.data;
  const loading = query.isPending;

  const columns: ReadonlyArray<TableColumn<ThresholdRule>> = [
    { key: 'bankId', header: 'Banco', render: (rule) => (rule.bankId ? bankText(rule.bankId, banks.names) : ALL_BANKS) },
    { key: 'bloodType', header: 'Tipo de sangre', render: (rule) => bloodTypeText(rule.bloodType) },
    { key: 'minimum', header: 'Mínimo', render: (rule) => rule.minimum },
  ];

  return (
    <InventoryFrame
      title={TITLE_THRESHOLDS}
      back={{ to: INVENTORY_PATH, label: 'Volver al resumen de inventario' }}
      note={NOTE_THRESHOLDS}
      status={loading ? 'Cargando los umbrales…' : done ? done : thresholds ? `Mínimo general ${thresholds.defaultMinimum}, ${rulesText(thresholds.rules.length)}.` : ''}
      loading={loading}
      updatedAt={query.data ? query.dataUpdatedAt : 0}
      dataAgeSeconds={query.data?.dataAgeSeconds}
      refreshing={query.isFetching}
      refreshFailed={Boolean(query.data && query.error)}
      onRefresh={() => void refresh()}
    >
      {failure && <ReadError failure={failure} title="No pudimos cargar los umbrales" subject="thresholds" path={THRESHOLDS_PATH} onRetry={() => void query.refetch()} />}

      {query.data && canEdit && editing && (
        <Suspense fallback={null}>
          <ThresholdsEditor
            response={query.data}
            banks={banks}
            onCancel={() => setEditing(false)}
            onReload={async () => (await query.refetch()).data?.data}
            onSaved={(response) => {
              storeThresholds(response);
              setEditing(false);
              setDone('Umbrales guardados.');
            }}
          />
        </Suspense>
      )}

      {thresholds && !editing && (
        <>
          {canEdit ? (
            <div className="donor-actions">
              <Button
                onClick={() => {
                  setDone('');
                  setEditing(true);
                }}
              >
                Editar umbrales
              </Button>
            </div>
          ) : (
            <p className="donor-note">{NOTE_THRESHOLDS_READ_ONLY}</p>
          )}

          <dl className="donor-dl">
            <div>
              <dt>Mínimo general</dt>
              <dd>{thresholds.defaultMinimum}</dd>
            </div>
          </dl>

          <section className="inv-section" aria-labelledby="inv-rules">
            <h2 id="inv-rules">Reglas por banco y tipo de sangre</h2>
            {thresholds.rules.length === 0 ? (
              <p>{NO_RULES}</p>
            ) : (
              <Table
                caption="Reglas de mínimo por banco y tipo de sangre"
                captionHidden
                columns={columns}
                rows={thresholds.rules}
                getRowKey={(rule) => `${rule.bankId ?? ''}|${rule.bloodType}`}
                rowHeaderKey="bankId"
              />
            )}
          </section>
        </>
      )}
    </InventoryFrame>
  );
}
