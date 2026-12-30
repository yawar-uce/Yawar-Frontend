import { listBloodTypeCorrections, type PendingCorrection } from '@yawar/shared/bloodTypeStaff';
import { inventoryFailure } from '@yawar/shared/inventoryFailure';
import { formatUnitDateTime } from '@yawar/shared/inventoryView';
import { lazy, Suspense, useState } from 'react';
import { Alert, Button, EmptyState } from '../ui';
import { CONFIRMED_TEXT, CORRECTIONS_PATH, CORRECTIONS_QUERY_KEY, TITLE_CORRECTIONS } from './bloodType/bloodTypeText';
import { InventoryFrame, ReadError } from './inventory/InventoryFrame';
import { useRead } from './useRead';

const ConfirmBloodTypeDialog = lazy(() => import('./bloodType/ConfirmBloodTypeDialog').then((module) => ({ default: module.ConfirmBloodTypeDialog })));

const countText = (count: number) => (count === 1 ? '1 solicitud pendiente' : `${count} solicitudes pendientes`);

/**
 * «Correcciones de tipo de sangre» (YAW-431, GET /donors/blood-type-corrections, role recruitment): the donors who asked to
 * review a blood type that is already confirmed, which they cannot change themselves. The service gives an id and a date and
 * nothing else, and so does this list: no name and no blood type. Confirming the type of a donor closes the request.
 */
export function StaffBloodTypeCorrections() {
  const { data, failure, retry, frame } = useRead(CORRECTIONS_QUERY_KEY, ['list'], listBloodTypeCorrections, inventoryFailure);
  // In memory only: the donor of the request goes to the path of the API call and never to the address of the page.
  const [reviewing, setReviewing] = useState<PendingCorrection | null>(null);
  const [confirmed, setConfirmed] = useState(false);

  return (
    <InventoryFrame
      title={TITLE_CORRECTIONS}
      note="Donantes que pidieron revisar su tipo de sangre ya confirmado, de la solicitud más antigua a la más reciente. Confirmar el tipo cierra la solicitud. Las fechas son hora de Ecuador."
      status={frame.loading ? 'Cargando las solicitudes…' : data ? countText(data.length) : ''}
      {...frame}
    >
      {confirmed && (
        <Alert tone="success" live={false}>
          <p>{CONFIRMED_TEXT}</p>
        </Alert>
      )}
      {failure && <ReadError failure={failure} title="No pudimos cargar las solicitudes" path={CORRECTIONS_PATH} onRetry={retry} />}
      {data?.length === 0 && <EmptyState title="No hay solicitudes pendientes" description="Ningún donante pidió revisar su tipo de sangre." />}
      {data && data.length > 0 && (
        <ul className="inv-history" aria-label="Solicitudes de corrección">
          {data.map((correction) => {
            const asked = formatUnitDateTime(correction.requestedAt);
            return (
              <li key={correction.donorId} className="inv-history__item">
                <p>Pedida el {asked}</p>
                <p className="inv-history__meta">Donante {correction.donorId}</p>
                <Button
                  variant="secondary"
                  aria-label={`Revisar el tipo de sangre de la solicitud del ${asked}`}
                  onClick={() => {
                    setConfirmed(false);
                    setReviewing(correction);
                  }}
                >
                  Revisar el tipo de sangre
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      {reviewing !== null && (
        <Suspense fallback={null}>
          <ConfirmBloodTypeDialog
            donorId={reviewing.donorId}
            returnTo={CORRECTIONS_PATH}
            subject={<>Solicitud del {formatUnitDateTime(reviewing.requestedAt)}</>}
            onClose={(saved) => {
              setReviewing(null);
              setConfirmed(saved);
            }}
          />
        </Suspense>
      )}
    </InventoryFrame>
  );
}
