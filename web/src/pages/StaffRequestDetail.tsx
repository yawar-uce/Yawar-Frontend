import { canCancelRequests, canCreateRequests, canDispatchRequests } from '@yawar/shared/distributionAccess';
import { distributionFailureText, type DistributionFailure } from '@yawar/shared/distributionFailure';
import { pendingText, requestActionsOf, requestReasonText, requestStatusText, type RequestAction } from '@yawar/shared/distributionView';
import { hospitalText } from '@yawar/shared/hospitals';
import { bankText, bloodTypeText, formatUnitDate, formatUnitDateTime, shortId, unitComponentText, unitsText } from '@yawar/shared/inventoryView';
import { lazy, Suspense, useState } from 'react';
import { useLocation, useParams } from 'react-router';
import { Alert, Button } from '../ui';
import { InventoryFrame, ReadError } from './inventory/InventoryFrame';
import { useBankNames, useRoles } from './inventory/useInventory';
import { EXPIRING_SOON, PriorityBadge, RequestBadge } from './requests/RequestBits';
import { ACTION_LABEL, DONE_TEXT, requestName, requestPath, REQUESTS_PATH, type SettleState } from './requests/requestsText';
import { useRequest, useRequestCache, useRequestFailure, useSettle } from './requests/useRequests';

// The dialog of the writes is a chunk of its own: only who presses an action downloads it.
const RequestActionDialog = lazy(() => import('./requests/RequestActions').then((module) => ({ default: module.RequestActionDialog })));
// The history is a chunk and a read of its own: it loads once the request is on screen.
const RequestHistory = lazy(() => import('./requests/RequestHistory').then((module) => ({ default: module.RequestHistory })));

/**
 * The detail of a request (GET /requests/{id}): its data, why it ended, what it waits for and the writes its status and the role
 * admit. After a 202 it is read again for about ten seconds at most (useSettle); then «En proceso» and «Actualizar».
 */
export function StaffRequestDetail() {
  const { id = '' } = useParams();
  const location = useLocation();
  const created = Boolean((location.state as SettleState | null)?.settle);
  const roles = useRoles();
  const banks = useBankNames();
  const { refresh, store } = useRequestCache();
  const query = useRequest(id);
  const failure = useRequestFailure(query.data ? null : query.error);
  const { settling, settle } = useSettle(id, created);
  const [action, setAction] = useState<RequestAction>();
  // What the last write did, for the live region.
  const [done, setDone] = useState(created ? 'Solicitud registrada.' : '');
  // A rejected write after which the request no longer admits the action: said on the page, the dialog being closed.
  const [gone, setGone] = useState<DistributionFailure>();
  const goneText = gone && distributionFailureText(gone);

  const request = query.data?.data;
  const waiting = request && !settling ? pendingText(request) : undefined;
  const admitted = request && requestActionsOf(request);
  const dispatches = canDispatchRequests(roles);
  const may: Readonly<Record<RequestAction, boolean>> = { dispatch: dispatches, deliver: dispatches, cancel: canCancelRequests(roles) };
  const offered = (['dispatch', 'deliver', 'cancel'] as const).filter((each) => admitted?.[each] && may[each]);
  const status = settling ? `${done} Esperando la respuesta del inventario…` : done;

  return (
    <InventoryFrame
      title="Detalle de la solicitud"
      back={{ to: REQUESTS_PATH, label: 'Volver a las solicitudes' }}
      status={query.isPending ? 'Cargando la solicitud…' : status}
      loading={query.isPending || settling}
      updatedAt={request ? query.dataUpdatedAt : 0}
      dataAgeSeconds={query.data?.dataAgeSeconds}
      refreshing={query.isFetching}
      refreshFailed={Boolean(request && query.error)}
      onRefresh={() => void refresh()}
    >
      {failure && <ReadError failure={failure} title="No pudimos cargar la solicitud" path={requestPath(id)} onRetry={() => void query.refetch()} />}

      {request && (
        <>
          <div className="inv-unit-head">
            <h2>{requestName(request)}</h2>
            <RequestBadge status={request.status} />
          </div>

          {goneText && (
            <Alert tone="danger" title={goneText.title} onDismiss={() => setGone(undefined)}>
              {goneText.detail && <p>{goneText.detail}</p>}
            </Alert>
          )}
          {request.statusReason && (
            <Alert tone={request.status === 'CANCELLED' ? 'info' : 'danger'} live={false} title={requestStatusText(request.status)}>
              <p>{requestReasonText(request.statusReason)}</p>
            </Alert>
          )}
          {request.reservationExpiringSoon && (
            <Alert tone="warning" live={false} title={EXPIRING_SOON}>
              <p>Si no se despacha a tiempo, las unidades vuelven al inventario.</p>
            </Alert>
          )}
          {waiting &&
            (request.pendingStep ? (
              <Alert title="En proceso">
                <p>{waiting} Pulsa Actualizar para ver el resultado.</p>
              </Alert>
            ) : (
              <Alert live={false}>
                <p>{waiting}</p>
              </Alert>
            ))}

          <dl className="donor-dl">
            <div>
              <dt>Hospital</dt>
              <dd>{hospitalText(request.hospitalCode)}</dd>
            </div>
            <div>
              <dt>Tipo de sangre</dt>
              <dd>{bloodTypeText(request.bloodType)}</dd>
            </div>
            <div>
              <dt>Componente</dt>
              <dd>{unitComponentText(request.component)}</dd>
            </div>
            <div>
              <dt>Cantidad</dt>
              <dd>{unitsText(request.quantity)}</dd>
            </div>
            <div>
              <dt>Prioridad</dt>
              <dd>
                <PriorityBadge priority={request.priority} />
              </dd>
            </div>
            <div>
              <dt>Registrada</dt>
              <dd>{formatUnitDateTime(request.createdAt)}</dd>
            </div>
            {request.reservedUntil && (
              <div>
                <dt>Reservada hasta</dt>
                <dd>{formatUnitDateTime(request.reservedUntil)}</dd>
              </div>
            )}
            {request.units.length > 0 && (
              <div>
                <dt>Unidades asignadas</dt>
                {request.units.map((unit) => (
                  <dd key={unit.unitId}>
                    Unidad {shortId(unit.unitId)} · {bankText(unit.bankId, banks.names)} · caduca el {formatUnitDate(unit.expiresAt)}
                  </dd>
                ))}
              </div>
            )}
          </dl>

          {!canCreateRequests(roles) && <p className="donor-note">Tu rol solo permite consultar las solicitudes.</p>}
          {offered.length > 0 && (
            <div className="donor-actions">
              {offered.map((offer) => (
                <Button
                  key={offer}
                  variant={offer === 'cancel' ? 'danger' : 'primary'}
                  onClick={() => {
                    setGone(undefined);
                    setDone('');
                    setAction(offer);
                  }}
                >
                  {ACTION_LABEL[offer]}
                </Button>
              ))}
            </div>
          )}

          <Suspense fallback={null}>
            <RequestHistory requestId={request.id} />
          </Suspense>

          {action && query.data && (
            <Suspense fallback={null}>
              <RequestActionDialog
                key={action}
                action={action}
                response={query.data}
                onClose={() => setAction(undefined)}
                onReload={async () => (await query.refetch()).data?.data}
                onGone={(failed) => {
                  setAction(undefined);
                  setGone(failed);
                }}
                onDone={(finished, response) => {
                  store(response);
                  setAction(undefined);
                  setDone(DONE_TEXT[finished]);
                  if (finished !== 'cancel') settle();
                }}
              />
            </Suspense>
          )}
        </>
      )}
    </InventoryFrame>
  );
}
