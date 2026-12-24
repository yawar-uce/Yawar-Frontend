import { formatTemperature } from '@yawar/shared/coldChainView';
import { hospitalText } from '@yawar/shared/hospitals';
import { bankText, bloodTypeText, formatUnitDateTime, shortId, statusChangeReasonText, unitComponentText } from '@yawar/shared/inventoryView';
import { getUnitChain, searchUnits, TRACE_PAGE_SIZE_MAX, type Excursion, type UnitReservation } from '@yawar/shared/traceability';
import { canAskForContact } from '@yawar/shared/notificationsAccess';
import { canSeeDonor } from '@yawar/shared/traceabilityAccess';
import { reservationStatusText, timelineOf } from '@yawar/shared/traceabilityView';
import { lazy, Suspense, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { Alert, RouteErrorBoundary } from '../ui';
import { InventoryFrame, ReadError } from './inventory/InventoryFrame';
import { unitPath } from './inventory/inventoryText';
import { useBankNames, useRoles } from './inventory/useInventory';
import { requestPath } from './requests/requestsText';
import { TraceState } from './traceability/TraceBits';
import { missingText, NO_DATA, RELEASE_REASON_TEXT, TITLE_CHAIN, TRACE_PATH, tracePath } from './traceability/traceabilityText';
import { useTraceRead } from './traceability/useTraceability';

/** Only for the administrator, who is the only one who downloads it. */
const ContactDonor = lazy(() => import('./traceability/ContactDonor'));

const when = (instant: string | null | undefined) => (instant ? formatUnitDateTime(instant) : NO_DATA);

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className="inv-section" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}

/** Label and value; a value the ledger does not have says so. */
function Facts({ rows }: { rows: ReadonlyArray<readonly [label: string, value: ReactNode]> }) {
  return (
    <dl className="donor-dl">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value || NO_DATA}</dd>
        </div>
      ))}
    </dl>
  );
}

function ExcursionEntry({ excursion }: { excursion: Excursion }) {
  const { fridgeLabel, fridgeId, startedAt, endedAt, minTemperature: min, maxTemperature: max, affectedUnit } = excursion;
  return (
    <li>
      <p className="inv-history__change">{fridgeLabel ?? (fridgeId ? `Refrigerador ${shortId(fridgeId)}` : 'Refrigerador sin datos')}</p>
      <p className="inv-history__meta">
        {when(startedAt)} · {endedAt ? `hasta ${when(endedAt)}` : 'sin fecha de fin'}
      </p>
      <p>
        {min != null && max != null && `De ${formatTemperature(min)} a ${formatTemperature(max)}. `}
        {affectedUnit ? 'Bloqueó o descartó la unidad.' : 'No afectó a la unidad.'}
      </p>
    </li>
  );
}

function ReservationEntry({ reservation }: { reservation: UnitReservation }) {
  const { requestId, hospitalCode, status, reservedAt, dispatchedAt, deliveredAt, releasedAt, releaseReason } = reservation;
  const dates = [
    ['Reservada', reservedAt],
    ['Despachada', dispatchedAt],
    ['Entregada', deliveredAt],
    ['Liberada', releasedAt],
  ] as const;
  return (
    <li>
      <p className="inv-history__change">
        <span className="inv-badge inv-badge--neutral">{reservationStatusText(status)}</span>
        <span>{hospitalCode ? hospitalText(hospitalCode) : 'Hospital sin datos'}</span>
      </p>
      <p className="inv-history__meta">
        {dates
          .filter(([, at]) => at)
          .map(([label, at]) => `${label}: ${when(at)}`)
          .join(' · ')}
      </p>
      {releaseReason && <p>{RELEASE_REASON_TEXT[releaseReason] ?? releaseReason}</p>}
      <p>{requestId ? <Link to={requestPath(requestId)}>Solicitud {shortId(requestId)}</Link> : 'Solicitud sin datos'}</p>
    </li>
  );
}

/** The other units of the same donor: only for audit and administration, and never in an address. */
function DonorUnits({ donorId, unitId }: { donorId: string; unitId: string }) {
  const { data, failure, retry } = useTraceRead(['donor-units', donorId], (api, signal) => searchUnits(api, { donorId, size: TRACE_PAGE_SIZE_MAX }, signal));
  const others = data?.items.filter((unit) => unit.unitId !== unitId);
  return (
    <Section id="trace-donor" title="Otras unidades del donante">
      {!data && !failure && <p className="donor-note">Cargando las otras unidades…</p>}
      {failure && <ReadError failure={failure} title="No pudimos cargar las otras unidades" path={tracePath(unitId)} onRetry={retry} />}
      {others?.length === 0 && <p>No hay otras unidades de este donante.</p>}
      {others && others.length > 0 && (
        <ul className="inv-history">
          {others.map((unit) => (
            <li key={unit.unitId}>
              <p className="inv-history__change">
                <Link to={tracePath(unit.unitId)}>Unidad {shortId(unit.unitId)}</Link>
                <TraceState state={unit.state} />
              </p>
            </li>
          ))}
        </ul>
      )}
      {data && data.totalItems > data.items.length && (
        <p className="donor-note">
          Se muestran las {data.items.length} unidades con eventos más recientes, de {data.totalItems}.
        </p>
      )}
    </Section>
  );
}

/**
 * «Trazabilidad de la unidad» (GET /traceability/units/{id}, HU-38) for logistics, audit and administration: the chain from the
 * donation to the hospital as a timeline, with what is missing in its place. An incomplete chain is an answer, not a failure.
 * The donor is only drawn for audit and administration, whatever the service sends.
 */
export function StaffTraceUnit() {
  const { id = '' } = useParams();
  const banks = useBankNames();
  const roles = useRoles();
  const seesDonor = canSeeDonor(roles);
  const { data: chain, failure, retry, frame } = useTraceRead(['unit', id], (api, signal) => getUnitChain(api, id, signal));
  const donorId = seesDonor ? chain?.donation?.donorId : undefined;

  return (
    <InventoryFrame
      title={TITLE_CHAIN}
      back={{ to: TRACE_PATH, label: 'Volver a la búsqueda' }}
      note="Las fechas son hora de Ecuador."
      status={frame.loading ? 'Cargando la cadena…' : ''}
      {...frame}
    >
      {failure && <ReadError failure={failure} title="No pudimos cargar la cadena" subject="unit" path={tracePath(id)} onRetry={retry} />}

      {chain && (
        <>
          <div className="inv-unit-head">
            <h2>Unidad {shortId(chain.unitId)}</h2>
          </div>

          {chain.complete ? (
            <p>La cadena está completa.</p>
          ) : (
            <Alert tone="warning" live={false} title="La cadena está incompleta">
              <p>{missingText(chain)}</p>
            </Alert>
          )}

          <Facts
            rows={[
              ['Identificador', chain.unitId],
              ['Tipo de sangre', chain.bloodType && bloodTypeText(chain.bloodType)],
              ['Componente', chain.component && unitComponentText(chain.component)],
              ['Estado', <TraceState key="state" state={chain.state} />],
              ...(chain.stateReason ? [['Motivo', statusChangeReasonText(chain.stateReason)] as const] : []),
              ['Banco', chain.bankId && bankText(chain.bankId, banks.names)],
              ['Extracción', when(chain.collectedAt)],
              ['Caducidad', when(chain.expiresAt)],
            ]}
          />
          <p>
            <Link to={unitPath(chain.unitId)}>Ver la unidad en el inventario</Link>
          </p>

          <Section id="trace-timeline" title="Línea de tiempo">
            <ol className="inv-history">
              {timelineOf(chain).map(({ key, kind, title, at }) => (
                <li key={key}>
                  <p className="inv-history__change">{kind === 'missing' ? <span className="inv-badge inv-badge--warning">{title}</span> : title}</p>
                  {at && (
                    <p className="inv-history__meta">
                      <time dateTime={at}>{formatUnitDateTime(at)}</time>
                    </p>
                  )}
                </li>
              ))}
            </ol>
          </Section>

          <Section id="trace-donation" title="Donación">
            {chain.donation ? (
              <Facts
                rows={[
                  ['Identificador', chain.donation.donationId],
                  ['Fecha', when(chain.donation.donatedAt)],
                  ['Punto de donación', chain.donation.pointId && bankText(chain.donation.pointId, banks.names)],
                  ...(donorId ? [['Donante', donorId] as const] : []),
                ]}
              />
            ) : (
              <p>No hay registro de la donación.</p>
            )}
          </Section>

          <Section id="trace-excursions" title="Excursiones de temperatura">
            {chain.excursions.length === 0 ? (
              <p>No hay excursiones registradas.</p>
            ) : (
              <ul className="inv-history">
                {chain.excursions.map((excursion) => (
                  <ExcursionEntry key={excursion.excursionId} excursion={excursion} />
                ))}
              </ul>
            )}
          </Section>

          <Section id="trace-reservations" title="Reservas y destino">
            {chain.reservations.length === 0 ? (
              <p>No hay reservas registradas.</p>
            ) : (
              <ul className="inv-history">
                {chain.reservations.map((reservation) => (
                  <ReservationEntry key={reservation.reservationId} reservation={reservation} />
                ))}
              </ul>
            )}
            {chain.destination && <p>Destino: {chain.destination.hospitalCode ? hospitalText(chain.destination.hospitalCode) : NO_DATA}</p>}
          </Section>

          {donorId && canAskForContact(roles) && (
            <RouteErrorBoundary>
              <Suspense fallback={null}>
                <ContactDonor donorId={donorId} path={tracePath(chain.unitId)} />
              </Suspense>
            </RouteErrorBoundary>
          )}

          {donorId && <DonorUnits donorId={donorId} unitId={chain.unitId} />}
        </>
      )}
    </InventoryFrame>
  );
}
