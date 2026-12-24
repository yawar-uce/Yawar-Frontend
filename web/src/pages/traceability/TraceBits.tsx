import type { UnitSummary } from '@yawar/shared/traceability';
import { StatusBadge } from '../inventory/UnitBits';
import { missingText } from './traceabilityText';

/** The state the ledger gives a unit: the words of the inventory, plus «Sin datos» when no event says it. */
export function TraceState({ state }: { state: string }) {
  return state === 'UNKNOWN' ? <span className="inv-badge inv-badge--neutral">Sin datos</span> : <StatusBadge status={state} />;
}

/** Whether every link of the chain is there and, when not, which ones are missing: words, not only a colour. */
export function ChainMark({ unit }: { unit: Pick<UnitSummary, 'complete' | 'missingLinks'> }) {
  if (unit.complete) return <span className="inv-badge inv-badge--success">Completa</span>;
  return (
    <span className="inv-expiry">
      <span>
        <span className="inv-badge inv-badge--warning">Incompleta</span>
      </span>
      <span className="inv-expiry__left">{missingText(unit)}</span>
    </span>
  );
}
