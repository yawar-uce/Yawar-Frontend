import type { FridgeDashboardItem } from '@yawar/shared/coldChain';
import { componentName, formatDuration, formatSince, formatTemperature, rangeText, silenceNote } from '@yawar/shared/coldChainView';
import type { ReactNode } from 'react';
import { Card, EmptyState, Icon } from '../../ui';
import { NO_OPEN_EXCURSIONS, NO_OPEN_EXCURSIONS_DETAIL, STATUS_ICON, STATUS_LABEL } from './coldChainText';

interface Props {
  /** The fridges whose server item carries an open excursion. */
  fridges: readonly FridgeDashboardItem[];
  /** How many fridges the server reports in excursion. */
  total: number;
  /** False when the bounded reading did not reach them all: the list says it is incomplete. */
  complete: boolean;
  /** The server's now: «desde hoy 09:02» is relative to it. */
  now: string | Date;
  /** What goes in the footer of each card (the detail button, in the screen that has one). */
  action?: (fridge: FridgeDashboardItem) => ReactNode;
}

/**
 * The open excursions, first on the screen. Every figure is the server's: when it began (Ecuador time), how long it has
 * lasted when the answer was built, whether it exceeded the allowed time (units quarantined), the last reading and the range.
 * A silent sensor adds its own line; the excursion is still «En excursión».
 */
export function OpenExcursions({ fridges, total, complete, now, action }: Props) {
  return (
    <section aria-labelledby="cold-open-title" className="cold-section">
      <h2 id="cold-open-title">Excursiones abiertas</h2>
      {fridges.length === 0 ? (
        <EmptyState title={NO_OPEN_EXCURSIONS} description={NO_OPEN_EXCURSIONS_DETAIL} />
      ) : (
        <ul className="cold-open">
          {fridges.map((fridge) => {
            const excursion = fridge.openExcursion!;
            const note = silenceNote(fridge, now);
            return (
              <li key={fridge.id}>
                <Card as="article" className="cold-open__card" headingLevel={3} heading={fridge.label} footer={action?.(fridge)}>
                  <p className="cold-open__since">
                    <Icon icon={STATUS_ICON.EXCURSION} size={20} />
                    <strong>{STATUS_LABEL.EXCURSION}</strong> desde {formatSince(excursion.startedAt, now)}
                  </p>
                  {note && <p className="cold-silence">{note}</p>}
                  <dl className="cold-facts">
                    <div>
                      <dt>Guarda</dt>
                      <dd>{componentName(fridge.component)}</dd>
                    </div>
                    <div>
                      <dt>Duración</dt>
                      <dd>{formatDuration(excursion.durationSeconds)}</dd>
                    </div>
                    <div>
                      <dt>Temperatura actual</dt>
                      <dd>{fridge.lastReading ? formatTemperature(fridge.lastReading.temperature) : 'Sin lectura'}</dd>
                    </div>
                    <div>
                      <dt>Rango permitido</dt>
                      <dd>{rangeText(fridge)}</dd>
                    </div>
                    {excursion.exceededAllowedTime && (
                      <div>
                        <dt>Tiempo permitido</dt>
                        <dd>Superado: las unidades quedaron en cuarentena</dd>
                      </div>
                    )}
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
