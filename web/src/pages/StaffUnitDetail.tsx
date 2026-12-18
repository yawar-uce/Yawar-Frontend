import { canWriteUnits } from '@yawar/shared/inventoryAccess';
import { bankText, bloodTypeText, discardReasonText, expiryLevel, formatUnitDateTime, shortId, unitActionsOf, unitComponentText } from '@yawar/shared/inventoryView';
import { useParams } from 'react-router';
import { Alert, Button } from '../ui';
import { InventoryFrame, ReadError } from './inventory/InventoryFrame';
import { ACTION_LABEL, EXPIRED_NOT_RELEASABLE, NO_ACTIONS, NOTE_READ_ONLY, NOTE_TIME, TITLE_UNIT, UNIT_ACTIONS, unitPath, UNITS_PATH } from './inventory/inventoryText';
import { Expiry, StatusBadge } from './inventory/UnitBits';
import { asOfOf, useBankNames, useInventoryCache, useReadFailure, useRoles, useUnit } from './inventory/useInventory';

/**
 * «Detalle de unidad» (GET /units/{id}) for logistics, administration and audit: the data of one unit, its status and its
 * expiry, highlighted when it is close. The donor never appears: the donation id is the traceability link.
 */
export function StaffUnitDetail() {
  const { id = '' } = useParams();
  const banks = useBankNames();
  const { refresh } = useInventoryCache();
  const query = useUnit(id);
  const failure = useReadFailure(query.data ? null : query.error);
  const unit = query.data?.data;
  const now = asOfOf(query.data, query.dataUpdatedAt);
  const loading = query.isPending;
  const level = unit ? expiryLevel(unit, now) : 'ok';
  const canWrite = canWriteUnits(useRoles());
  const allowed = unit ? unitActionsOf(unit) : undefined;
  const offered = allowed ? UNIT_ACTIONS.filter((action) => allowed[action]) : [];

  return (
    <InventoryFrame
      title={TITLE_UNIT}
      back={{ to: UNITS_PATH, label: 'Volver a las unidades' }}
      note={NOTE_TIME}
      status={loading ? 'Cargando la unidad…' : ''}
      loading={loading}
      updatedAt={query.data ? query.dataUpdatedAt : 0}
      dataAgeSeconds={query.data?.dataAgeSeconds}
      refreshing={query.isFetching}
      refreshFailed={Boolean(query.data && query.error)}
      onRefresh={() => void refresh()}
    >
      {failure && <ReadError failure={failure} title="No pudimos cargar la unidad" subject="unit" path={unitPath(id)} onRetry={() => void query.refetch()} />}

      {unit && (
        <>
          <div className="inv-unit-head">
            <h2>Unidad {shortId(unit.id)}</h2>
            <StatusBadge status={unit.status} />
          </div>

          {level === 'expired' && (
            <Alert tone="danger" live={false} title="Esta unidad está caducada.">
              <p>No se puede liberar ni despachar.</p>
            </Alert>
          )}
          {level === 'soon' && (
            <Alert tone="warning" live={false} title="Esta unidad está por caducar.">
              <p>Revisa su fecha de caducidad antes de usarla.</p>
            </Alert>
          )}

          <dl className="donor-dl">
            <div>
              <dt>Identificador</dt>
              <dd>{unit.id}</dd>
            </div>
            <div>
              <dt>Tipo de sangre</dt>
              <dd>{bloodTypeText(unit.bloodType)}</dd>
            </div>
            <div>
              <dt>Componente</dt>
              <dd>{unitComponentText(unit.component)}</dd>
            </div>
            <div>
              <dt>Estado</dt>
              <dd>
                <StatusBadge status={unit.status} />
              </dd>
            </div>
            <div>
              <dt>Banco</dt>
              <dd>
                <span>{bankText(unit.bankId, banks.names)}</span>
              </dd>
            </div>
            <div>
              <dt>Extracción</dt>
              <dd>{formatUnitDateTime(unit.collectedAt)}</dd>
            </div>
            <div>
              <dt>Caducidad</dt>
              <dd>
                <Expiry unit={unit} now={now} />
              </dd>
            </div>
            <div>
              <dt>Refrigerador</dt>
              <dd>{unit.fridgeId ? shortId(unit.fridgeId) : 'Sin asignar'}</dd>
            </div>
            <div>
              <dt>Donación</dt>
              <dd>{unit.donationId}</dd>
            </div>
            {unit.reservationId && (
              <div>
                <dt>Reserva</dt>
                <dd>{unit.reservationId}</dd>
              </div>
            )}
            {unit.discardReason && (
              <div>
                <dt>Motivo del descarte</dt>
                <dd>{discardReasonText(unit.discardReason)}</dd>
              </div>
            )}
            {unit.discardNote && (
              <div>
                <dt>Nota del descarte</dt>
                <dd>{unit.discardNote}</dd>
              </div>
            )}
          </dl>

          {canWrite ? (
            <section className="inv-section" aria-labelledby="inv-actions">
              <h2 id="inv-actions">Acciones</h2>
              {offered.length === 0 && <p>{NO_ACTIONS}</p>}
              {unit.status === 'QUARANTINE' && unit.expired && <p>{EXPIRED_NOT_RELEASABLE}</p>}
              <div className="donor-actions">
                {offered.map((action) => (
                  <Button key={action} variant={action === 'release' ? 'primary' : action === 'discard' ? 'danger' : 'secondary'}>
                    {ACTION_LABEL[action]}
                  </Button>
                ))}
              </div>
            </section>
          ) : (
            <p className="donor-note">{NOTE_READ_ONLY}</p>
          )}
        </>
      )}
    </InventoryFrame>
  );
}
