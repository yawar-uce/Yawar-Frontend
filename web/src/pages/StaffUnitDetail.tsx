import { canReadInventory, canWriteUnits } from '@yawar/shared/inventoryAccess';
import { inventoryFailureText, type InventoryFailure } from '@yawar/shared/inventoryFailure';
import { bankText, bloodTypeText, discardReasonText, expiryLevel, formatUnitDateTime, shortId, unitActionsOf, unitComponentText } from '@yawar/shared/inventoryView';
import { lazy, Suspense, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Alert, Button } from '../ui';
import { InventoryFrame, ReadError } from './inventory/InventoryFrame';
import { ACTION_GONE, ACTION_LABEL, coldChainUnitPath, DONE_TEXT, EXPIRED_NOT_RELEASABLE, NO_ACTIONS, NOTE_READ_ONLY, NOTE_TIME, TITLE_UNIT, UNIT_ACTIONS, unitPath, UNITS_PATH, type UnitAction } from './inventory/inventoryText';
import { Expiry, StatusBadge } from './inventory/UnitBits';
import { tracePath } from './traceability/traceabilityText';
import { asOfOf, useBankNames, useInventoryCache, useReadFailure, useRoles, useUnit } from './inventory/useInventory';

// The dialogs of the writes are a chunk of their own: only logistics staff who press an action download them.
const UnitActionDialog = lazy(() => import('./inventory/UnitActions').then((module) => ({ default: module.UnitActionDialog })));
// The history is a chunk of its own too, and a read of its own: it loads once the unit is on screen.
const UnitHistory = lazy(() => import('./inventory/UnitHistory').then((module) => ({ default: module.UnitHistory })));

/**
 * «Detalle de unidad» (GET /units/{id}) for logistics, administration and audit: the data of one unit, its status and its
 * expiry, highlighted when it is close, and its history (GET /units/{id}/history). The donor never appears: the donation id is
 * the traceability link.
 */
export function StaffUnitDetail() {
  const { id = '' } = useParams();
  const banks = useBankNames();
  const { refresh, storeUnit } = useInventoryCache();
  const [action, setAction] = useState<UnitAction | null>(null);
  // What the last write did, for the live region.
  const [done, setDone] = useState('');
  // A rejected write after which the unit no longer admits the action: said on the page, the dialog being closed.
  const [gone, setGone] = useState<InventoryFailure>();
  const goneText = gone ? inventoryFailureText(gone, 'unit') : undefined;
  const query = useUnit(id);
  const failure = useReadFailure(query.data ? null : query.error);
  const unit = query.data?.data;
  const now = asOfOf(query.data, query.dataUpdatedAt);
  const loading = query.isPending;
  const level = unit ? expiryLevel(unit, now) : 'ok';
  const roles = useRoles();
  const canWrite = canWriteUnits(roles);
  // The cold-chain screen is for logistics staff only (App.tsx): only they get the link from an excursion of the history.
  const coldChainTo = unit?.fridgeId && roles.includes('logistics') ? coldChainUnitPath(unit.fridgeId) : undefined;
  const allowed = unit ? unitActionsOf(unit) : undefined;
  const offered = allowed ? UNIT_ACTIONS.filter((action) => allowed[action]) : [];

  return (
    <InventoryFrame
      title={TITLE_UNIT}
      back={{ to: UNITS_PATH, label: 'Volver a las unidades' }}
      note={NOTE_TIME}
      status={loading ? 'Cargando la unidad…' : done}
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

          {goneText && (
            <Alert tone="danger" title={goneText.title} onDismiss={() => setGone(undefined)}>
              <p>
                {goneText.detail} {ACTION_GONE}
              </p>
            </Alert>
          )}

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

          <p>
            <Link to={tracePath(unit.id)}>Ver la trazabilidad de la unidad</Link>
          </p>

          {canWrite ? (
            <section className="inv-section" aria-labelledby="inv-actions">
              <h2 id="inv-actions">Acciones</h2>
              {offered.length === 0 && <p>{NO_ACTIONS}</p>}
              {unit.status === 'QUARANTINE' && unit.expired && <p>{EXPIRED_NOT_RELEASABLE}</p>}
              <div className="donor-actions">
                {offered.map((offer) => (
                  <Button
                    key={offer}
                    onClick={() => {
                      setGone(undefined);
                      setDone('');
                      setAction(offer);
                    }} variant={offer === 'release' ? 'primary' : offer === 'discard' ? 'danger' : 'secondary'}>
                    {ACTION_LABEL[offer]}
                  </Button>
                ))}
              </div>
            </section>
          ) : (
            <p className="donor-note">{NOTE_READ_ONLY}</p>
          )}

          {canReadInventory(roles) && (
            <Suspense fallback={null}>
              <UnitHistory unitId={unit.id} coldChainTo={coldChainTo} />
            </Suspense>
          )}

          {canWrite && action && query.data && (
            <Suspense fallback={null}>
              <UnitActionDialog
                key={action}
                action={action}
                response={query.data}
                onClose={() => setAction(null)}
                onReload={async () => (await query.refetch()).data?.data}
                onGone={(failed) => {
                  setAction(null);
                  setGone(failed);
                }}
                onDone={(finished, response) => {
                  storeUnit(response);
                  setAction(null);
                  setDone(DONE_TEXT[finished]);
                }}
              />
            </Suspense>
          )}
        </>
      )}
    </InventoryFrame>
  );
}
