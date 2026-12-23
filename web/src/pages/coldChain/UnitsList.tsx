import { formatEcuadorHour } from '@yawar/shared';
import type { FridgeDashboardItem } from '@yawar/shared/coldChain';
import { componentName, countText, formatTemperature, rangeText, silenceNote } from '@yawar/shared/coldChainView';
import { Info } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button, Card, EmptyState, ErrorState, Icon, Select, Table, type TableColumn } from '../../ui';
import { isTransient, statusOf } from '../donorMessages';
import {
  coldChainErrorMessage,
  DEMO_TEXT,
  EXCEEDED_ALLOWED_TEXT,
  EXCEEDED_ICON,
  LOAD_MORE_ERROR,
  NO_DATA_NOTE,
  NO_MATCH,
  NO_UNITS,
  NO_UNITS_DETAIL,
  STATUS_FILTERS,
  STATUS_ICON,
  STATUS_LABEL,
  type StatusFilter,
} from './coldChainText';

/**
 * The state of a unit as the SERVER gave it: its icon and its words, never colour alone, and — apart from it — the note of a
 * silent sensor. An open excursion wins over silence, so a silent unit in excursion says «En excursión» and then
 * «sin lecturas desde hoy 09:02».
 */
export function StatusChip({ fridge, now }: { fridge: FridgeDashboardItem; now: string | Date }) {
  const note = silenceNote(fridge, now);
  return (
    <span className="cold-state">
      {fridge.demo && <DemoChip />}
      <span className={`cold-chip cold-chip--${fridge.status.toLowerCase().replace('_', '-')}`}>
        <Icon icon={STATUS_ICON[fridge.status]} size={16} />
        {STATUS_LABEL[fridge.status]}
      </span>
      {fridge.openExcursion?.exceededAllowedTime && <ExceededChip />}
      {note && <span className="cold-silence">{note}</span>}
    </span>
  );
}

/** «Demostración»: the unit is fed by the simulator. Icon plus words, never colour alone. */
export function DemoChip() {
  return (
    <span className="cold-chip cold-chip--demo">
      <Icon icon={Info} size={16} />
      {DEMO_TEXT}
    </span>
  );
}

/** «Tiempo permitido superado»: the open excursion lasted the allowed time and the units were quarantined. Icon plus words, never colour alone. */
export function ExceededChip() {
  return (
    <span className="cold-chip cold-chip--exceeded">
      <Icon icon={EXCEEDED_ICON} size={16} />
      {EXCEEDED_ALLOWED_TEXT}
    </span>
  );
}

/** The last temperature with its unit and its hour (Ecuador), or the words for a unit that never reported. */
export function LastReading({ fridge }: { fridge: FridgeDashboardItem }) {
  const last = fridge.lastReading;
  if (!last) return <span>Sin lecturas</span>;
  return (
    <span className="cold-last">
      <strong>{formatTemperature(last.temperature)}</strong>{' '}
      <span className="cold-last__time">
        a las <time dateTime={last.measuredAt}>{formatEcuadorHour(last.measuredAt)}</time>
      </span>
    </span>
  );
}

/** The name of a unit is the label the people of the site gave it; what it keeps goes under it. */
export function UnitName({ fridge }: { fridge: FridgeDashboardItem }) {
  return (
    <>
      {fridge.label}
      <span className="cold-label__component">{componentName(fridge.component)}</span>
    </>
  );
}

interface Props {
  units: readonly FridgeDashboardItem[];
  /** Units that match the filter in all (the server's total), for «12 de 40» and the empty states. */
  total: number;
  filter: StatusFilter;
  onFilter: (filter: StatusFilter) => void;
  /** A table from 60 rem, cards below: one DOM, never both. */
  wide: boolean;
  /** The server's now: «desde hoy 09:02» is relative to it. */
  now: string | Date;
  hasMore: boolean;
  onLoadMore: () => void;
  loadingMore: boolean;
  loadMoreFailed: boolean;
  /** The first page is loading or failed: the list says so instead of «No hay refrigeradores». */
  loading: boolean;
  error: Error | null;
  onRetry: () => void;
  /** The button of each row or card (the detail, in the screen that has one). */
  action?: (fridge: FridgeDashboardItem) => ReactNode;
}

/** The units: the filter by state (the server filters), then a table on a wide screen or cards on a narrow one, then «Cargar más». */
export function UnitsList({ units, total, filter, onFilter, wide, now, hasMore, onLoadMore, loadingMore, loadMoreFailed, loading, error, onRetry, action }: Props) {
  const columns: ReadonlyArray<TableColumn<FridgeDashboardItem>> = [
    { key: 'unit', header: 'Unidad', render: (fridge) => <UnitName fridge={fridge} /> },
    { key: 'range', header: 'Rango permitido', render: (fridge) => rangeText(fridge) },
    { key: 'last', header: 'Última temperatura', render: (fridge) => <LastReading fridge={fridge} /> },
    { key: 'status', header: 'Estado', render: (fridge) => <StatusChip fridge={fridge} now={now} /> },
    ...(action ? [{ key: 'action', header: 'Acción', render: (fridge: FridgeDashboardItem) => action(fridge) }] : []),
  ];
  const empty = !loading && !error && total === 0 && units.length === 0;

  return (
    <section aria-labelledby="cold-units-title" className="cold-section">
      <div className="cold-units__head">
        <h2 id="cold-units-title">Unidades</h2>
        <Select label="Estado" value={filter} onChange={(event) => onFilter(event.target.value as StatusFilter)}>
          {STATUS_FILTERS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      </div>
      {loading ? (
        <p className="donor-note">Cargando unidades…</p>
      ) : error ? (
        <ErrorState title="No pudimos cargar las unidades" detail={coldChainErrorMessage(error)} onRetry={isTransient(statusOf(error)) ? onRetry : undefined} />
      ) : empty ? (
        filter === 'ALL' ? (
          <EmptyState title={NO_UNITS} description={NO_UNITS_DETAIL} />
        ) : (
          <p className="donor-note">{NO_MATCH}</p>
        )
      ) : wide ? (
        <Table caption="Unidades de la cadena de frío" captionHidden className="cold-table" columns={columns} rows={units} getRowKey={(fridge) => fridge.id} rowHeaderKey="unit" />
      ) : (
        <ul className="cold-cards">
          {units.map((fridge) => (
            <li key={fridge.id}>
              <Card as="article" className="cold-card" headingLevel={3} heading={fridge.label} footer={action?.(fridge)}>
                <p className="cold-card__status">
                  <StatusChip fridge={fridge} now={now} />
                </p>
                <dl className="cold-facts">
                  <div>
                    <dt>Guarda</dt>
                    <dd>{componentName(fridge.component)}</dd>
                  </div>
                  <div>
                    <dt>Última temperatura</dt>
                    <dd>
                      <LastReading fridge={fridge} />
                    </dd>
                  </div>
                  <div>
                    <dt>Rango permitido</dt>
                    <dd>{rangeText(fridge)}</dd>
                  </div>
                </dl>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {!empty && !loading && !error && (
        <div className="cold-more">
          <p>Mostrando {countText(units.length, total)} unidades.</p>
          {hasMore && (
            <Button variant="secondary" loading={loadingMore} onClick={onLoadMore}>
              Cargar más
            </Button>
          )}
        </div>
      )}
      {loadMoreFailed && <p className="donor-note">{LOAD_MORE_ERROR}</p>}
      {units.some((fridge) => fridge.status === 'NO_DATA') && <p className="donor-note">{NO_DATA_NOTE}</p>}
    </section>
  );
}
