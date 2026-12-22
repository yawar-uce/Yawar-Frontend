import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { getUnitHistory } from '@yawar/shared/inventory';
import { changeActorText, formatUnitDateTime, pageText, shortId, statusChangeReasonText } from '@yawar/shared/inventoryView';
import { useState } from 'react';
import { Link } from 'react-router';
import { useApi } from '../../api/context';
import { Button } from '../../ui';
import { READ_RETRY } from '../readRetry';
import { ReadError } from './InventoryFrame';
import { INVENTORY_QUERY_KEY, INVENTORY_STALE_TIME_MS, unitPath } from './inventoryText';
import { StatusBadge } from './UnitBits';
import { useReadFailure } from './useInventory';

/** Changes of state a page of the history shows. */
export const HISTORY_PAGE_SIZE = 10;

export interface UnitHistoryProps {
  unitId: string;
  /** Where the cold chain shows the refrigerator of the unit, for a reader who may open it; without it an excursion is only named. */
  coldChainTo?: string;
}

/**
 * «Historial» of the detail of a unit (GET /units/{id}/history): every change of state, oldest first as the server sorts them,
 * ten a page. A chunk of its own, with its copy: the detail loads it once the unit is on screen. Its query starts with the
 * inventory key, so «Actualizar» and a write of the unit read it again. Nothing polls.
 */
export function UnitHistory({ unitId, coldChainTo }: UnitHistoryProps) {
  const api = useApi();
  const [page, setPage] = useState(0);
  const query = useQuery({
    queryKey: [...INVENTORY_QUERY_KEY, 'history', unitId, page],
    queryFn: ({ signal }) => getUnitHistory(api, unitId, { page, size: HISTORY_PAGE_SIZE, signal }),
    placeholderData: keepPreviousData,
    staleTime: INVENTORY_STALE_TIME_MS,
    ...READ_RETRY,
  });
  const failure = useReadFailure(query.data ? null : query.error);
  const history = query.data?.data;

  return (
    <section className="inv-section" aria-labelledby="inv-history">
      <h2 id="inv-history">Historial</h2>

      {query.isPending && <p className="donor-note">Cargando el historial…</p>}

      {failure && <ReadError failure={failure} title="No pudimos cargar el historial" subject="unit" path={unitPath(unitId)} onRetry={() => void query.refetch()} />}

      {history && history.totalItems === 0 && <p>Esta unidad aún no tiene cambios de estado registrados.</p>}

      {history && history.items.length > 0 && (
        <ol className="inv-history">
          {history.items.map((change, index) => (
            <li key={`${change.at}|${index}`}>
              <p className="inv-history__change">
                {change.from ? (
                  <>
                    <StatusBadge status={change.from} />
                    <span aria-hidden="true">→</span>
                    <span className="visually-hidden">pasa a</span>
                  </>
                ) : (
                  <span>Estado inicial: </span>
                )}
                <StatusBadge status={change.to} />
              </p>
              <p className="inv-history__meta">
                <time dateTime={change.at}>{formatUnitDateTime(change.at)}</time>
                <span aria-hidden="true"> · </span>
                <span>{changeActorText(change.actor)}</span>
              </p>
              {change.reason && <p>Motivo: {statusChangeReasonText(change.reason)}</p>}
              {change.note && <p>Nota: {change.note}</p>}
              {change.excursionId && (
                <p>
                  {coldChainTo ? (
                    <Link to={coldChainTo}>Excursión {shortId(change.excursionId)} (ver en la cadena de frío)</Link>
                  ) : (
                    <span>Excursión {shortId(change.excursionId)}</span>
                  )}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}

      {history && history.totalPages > 1 && (
        <nav className="inv-pager" aria-label="Páginas del historial">
          <Button variant="secondary" disabled={history.page <= 0 || query.isFetching} onClick={() => setPage(history.page - 1)}>
            Anterior
          </Button>
          <p>{pageText(history.page, history.totalPages)}</p>
          <Button variant="secondary" disabled={history.page + 1 >= history.totalPages || query.isFetching} onClick={() => setPage(history.page + 1)}>
            Siguiente
          </Button>
        </nav>
      )}
    </section>
  );
}
