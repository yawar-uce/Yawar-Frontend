import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { getRequestHistory } from '@yawar/shared/distribution';
import { requestReasonText } from '@yawar/shared/distributionView';
import { changeActorText, formatUnitDateTime, pageText } from '@yawar/shared/inventoryView';
import { useState } from 'react';
import { useApi } from '../../api/context';
import { Button } from '../../ui';
import { ReadError } from '../inventory/InventoryFrame';
import { INVENTORY_STALE_TIME_MS } from '../inventory/inventoryText';
import { READ_RETRY } from '../readRetry';
import { RequestBadge } from './RequestBits';
import { requestPath, REQUESTS_QUERY_KEY } from './requestsText';
import { useRequestFailure } from './useRequests';

/** Changes of status a page of the history shows. */
export const HISTORY_PAGE_SIZE = 10;

/**
 * «Historial» of a request (GET /requests/{id}/history): every change of status, oldest first as the server sorts them, ten a
 * page. A chunk of its own. Its query starts with the key of the requests, so «Actualizar», a write and the re-read after a 202
 * bring it up to date.
 */
export function RequestHistory({ requestId }: { requestId: string }) {
  const api = useApi();
  const [page, setPage] = useState(0);
  const query = useQuery({
    queryKey: [...REQUESTS_QUERY_KEY, 'history', requestId, page],
    queryFn: ({ signal }) => getRequestHistory(api, requestId, { page, size: HISTORY_PAGE_SIZE, signal }),
    placeholderData: keepPreviousData,
    staleTime: INVENTORY_STALE_TIME_MS,
    ...READ_RETRY,
  });
  const failure = useRequestFailure(query.data ? null : query.error);
  const history = query.data?.data;

  return (
    <section className="inv-section" aria-labelledby="request-history">
      <h2 id="request-history">Historial</h2>
      {query.isPending && <p className="donor-note">Cargando el historial…</p>}
      {failure && <ReadError failure={failure} title="No pudimos cargar el historial" path={requestPath(requestId)} onRetry={() => void query.refetch()} />}

      {history && (
        <ol className="inv-history" aria-label="Historial">
          {history.items.map((change, index) => (
            <li key={`${change.at}|${index}`}>
              <p className="inv-history__change">
                {change.from ? (
                  <>
                    <RequestBadge status={change.from} />
                    <span aria-hidden="true">→</span>
                    <span className="visually-hidden">pasa a</span>
                  </>
                ) : (
                  <span>Estado inicial: </span>
                )}
                <RequestBadge status={change.to} />
              </p>
              <p className="inv-history__meta">
                <time dateTime={change.at}>{formatUnitDateTime(change.at)}</time>
                <span aria-hidden="true"> · </span>
                <span>{changeActorText(change.actor)}</span>
              </p>
              {change.reason && <p>Motivo: {requestReasonText(change.reason)}</p>}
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
