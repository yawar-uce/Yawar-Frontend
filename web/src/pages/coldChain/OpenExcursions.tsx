import type { FridgeDashboardItem } from '@yawar/shared/coldChain';
import { componentName, formatDuration, formatSince, formatTemperature, rangeText, silenceNote } from '@yawar/shared/coldChainView';
import type { ReactNode } from 'react';
import { Alert, Card, EmptyState, Icon } from '../../ui';
import { EXCURSION_NOT_REGISTERED, NO_OPEN_EXCURSIONS, NO_OPEN_EXCURSIONS_DETAIL, openMismatchText, STATUS_ICON, STATUS_LABEL } from './coldChainText';
import { DemoChip, ExceededChip } from './UnitsList';

interface Props {
  /** Every fridge the server returns in excursion; one without `openExcursion` has not got its excursion registered yet. */
  fridges: readonly FridgeDashboardItem[];
  /** How many fridges the server reports in excursion. */
  total: number;
  /** False when the bounded reading did not reach them all: the list says it is incomplete. */
  complete: boolean;
  /** Units in excursion according to the summary of the fleet: the empty state is never shown while it is above 0. */
  summaryCount: number;
  /** The server's now: «desde hoy 09:02» is relative to it. */
  now: string | Date;
  /** What goes in the footer of each card (the detail button, in the screen that has one). */
  action?: (fridge: FridgeDashboardItem) => ReactNode;
}

/**
 * The open excursions, first on the screen. Every figure is the server's: when it began (Ecuador time), how long it has
 * lasted when the answer was built, whether it exceeded the allowed time (units quarantined), the last reading and the range.
 * A silent sensor adds its own line; the excursion is still «En excursión». A unit the server returns in excursion WITHOUT an
 * open excursion (its last fresh reading is out of range and nothing is registered yet) gets a card too, with its last reading:
 * it is never left out, and «No hay excursiones abiertas» is only said when the server and the summary both have none.
 */
export function OpenExcursions({ fridges, total, complete, summaryCount, now, action }: Props) {
  const mismatch = fridges.length === 0 && (total > 0 || summaryCount > 0);
  return (
    <section aria-labelledby="cold-open-title" className="cold-section">
      <h2 id="cold-open-title">Excursiones abiertas</h2>
      {fridges.length === 0 ? (
        mismatch ? (
          <Alert tone="warning" live={false} title="Hay unidades en excursión">
            <p>{openMismatchText(Math.max(summaryCount, total))}</p>
          </Alert>
        ) : (
          <EmptyState title={NO_OPEN_EXCURSIONS} description={NO_OPEN_EXCURSIONS_DETAIL} />
        )
      ) : (
        <ul className="cold-open">
          {fridges.map((fridge) => {
            const excursion = fridge.openExcursion;
            const note = silenceNote(fridge, now);
            return (
              <li key={fridge.id}>
                <Card as="article" className="cold-open__card" headingLevel={3} heading={fridge.label} footer={action?.(fridge)}>
                  {fridge.demo && (
                    <p className="cold-open__demo">
                      <DemoChip />
                    </p>
                  )}
                  <p className="cold-open__since">
                    <Icon icon={STATUS_ICON.EXCURSION} size={20} />
                    {excursion ? (
                      <>
                        <strong>{STATUS_LABEL.EXCURSION}</strong> desde {formatSince(excursion.startedAt, now)}
                      </>
                    ) : (
                      <strong>{EXCURSION_NOT_REGISTERED}</strong>
                    )}
                  </p>
                  {excursion?.exceededAllowedTime && (
                    <p className="cold-open__exceeded">
                      <ExceededChip />
                    </p>
                  )}
                  {note && <p className="cold-silence">{note}</p>}
                  <dl className="cold-facts">
                    <div>
                      <dt>Guarda</dt>
                      <dd>{componentName(fridge.component)}</dd>
                    </div>
                    {excursion && (
                      <div>
                        <dt>Duración</dt>
                        <dd>{formatDuration(excursion.durationSeconds)}</dd>
                      </div>
                    )}
                    <div>
                      <dt>Temperatura actual</dt>
                      <dd>{fridge.lastReading ? formatTemperature(fridge.lastReading.temperature) : 'Sin lectura'}</dd>
                    </div>
                    <div>
                      <dt>Rango permitido</dt>
                      <dd>{rangeText(fridge)}</dd>
                    </div>
                  </dl>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      {!complete && (
        <p className="donor-note">Lista incompleta: se leyeron solo {fridges.length} de {total} unidades en excursión. Filtra la lista de unidades por «En excursión» para ver las demás.</p>
      )}
    </section>
  );
}
