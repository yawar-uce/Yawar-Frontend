import { updatedText } from '@yawar/shared/coldChainView';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { FridgeDashboardItem } from '@yawar/shared/coldChain';
import { useAuth } from '../auth/context';
import { Alert, Button, ButtonLink, ErrorState } from '../ui';
import { DEFAULT_DETAIL_HOURS, type DetailHours } from './coldChain/detailModel';
import { OpenExcursions } from './coldChain/OpenExcursions';
import { Summary } from './coldChain/Summary';
import { UnitDetail } from './coldChain/UnitDetail';
import { UnitsList } from './coldChain/UnitsList';
import { ALERTS_INACTIVE, alertText, COLD_CHAIN_PATH, coldChainErrorMessage, NOTE_DIFFER, NOTE_TIME, summaryText, type StatusFilter } from './coldChain/coldChainText';
import { useColdChain } from './coldChain/useColdChain';
import { useFridgeDetail } from './coldChain/useFridgeDetail';
import { isTransient, needsNewSignIn, statusOf } from './donorMessages';
import { useColdChainTransport } from './coldChain/liveContext';
import { useWideScreen } from './useWideScreen';
import './coldChain/coldChain.css';
import './donor.css';

/** Re-renders now and then so «Actualizado hace N s» keeps counting. It never reads the API: it only moves the text. */
function useTicker(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}

/**
 * The cold chain (HU-14, HU-16): the state of every refrigerator for logistics staff. The numbers of the whole fleet first, the
 * open excursions next, then the units, a page at a time. Every status is the server's. Nothing polls: it reads on opening, on
 * «Actualizar», on the return of the window and on an alert of the WebSocket when the app has a transport (liveContext.ts);
 * while it has none the screen says so.
 */
export function StaffColdChain() {
  const { login } = useAuth();
  const heading = useRef<HTMLHeadingElement>(null);
  const wide = useWideScreen();
  const transport = useColdChainTransport();
  const [filter, setFilter] = useState<StatusFilter>('ALL');
  // What the alert region says about an alert that arrived by the WebSocket, until the next read. Alerts only.
  const [alertNote, setAlertNote] = useState<string | null>(null);
  const now = useTicker(10_000);
  // The unit open in the detail lives in the address (?unidad=<id>): the back button closes it and a link reopens it.
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('unidad');
  const [hours, setHours] = useState<DetailHours>(DEFAULT_DETAIL_HOURS);
  // What the keyboard is on in the chart, for the polite region; empty when it is not on the chart.
  const [reading, setReading] = useState('');
  // The «Ver detalle» that opened the detail, so closing it can give the focus back to it.
  const opener = useRef<HTMLElement | null>(null);
  const previousId = useRef<string | null>(null);

  const cold = useColdChain(filter, (event, fridge) => setAlertNote(alertText(event.type, fridge ? fridge.label : 'Una unidad')));
  const { overview, units, error, loading } = cold;
  const asOf = cold.asOf ?? new Date(now).toISOString();
  const age = cold.baseAgeSeconds + (cold.updatedAt === 0 ? 0 : Math.max(0, now - cold.updatedAt) / 1000);

  const detail = useFridgeDetail(selectedId, hours, cold.asOf);
  const selectedFridge: FridgeDashboardItem | undefined =
    detail.fridge ?? units.find((unit) => unit.id === selectedId) ?? cold.open?.items.find((unit) => unit.id === selectedId);

  // Focus is moved before the browser paints, so it is already in place when the view changes (and tests can rely on it).
  // With a unit open the detail takes it. On opening the screen the title does; on closing the detail, the «Ver detalle» that
  // opened it (or the title when that button is gone, as when the address was typed).
  useLayoutEffect(() => {
    const before = previousId.current;
    previousId.current = selectedId;
    if (selectedId) return;
    if (before && opener.current?.isConnected) opener.current.focus();
    else heading.current?.focus();
  }, [selectedId]);

  const close = () => {
    setReading('');
    setParams({});
  };
  const detailLink = (fridge: FridgeDashboardItem) => (
    <ButtonLink
      to={`${COLD_CHAIN_PATH}?unidad=${fridge.id}`}
      variant="secondary"
      aria-label={`Ver detalle de ${fridge.label}`}
      onClick={(event) => {
        opener.current = event.currentTarget;
      }}
    >
      Ver detalle
    </ButtonLink>
  );

  const statusText = loading ? 'Cargando la cadena de frío…' : overview ? reading || summaryText(overview) : '';

  return (
    <div className="donor-page cold-page">
      <h1 ref={heading} tabIndex={-1}>
        Cadena de frío
      </h1>
      <p>
        <Link to="/staff">Volver al portal del personal</Link>
      </p>
      <p className="donor-note">{NOTE_TIME}</p>
      {!transport && (
        <Alert tone="info" live={false} title="Alertas automáticas">
          <p>{ALERTS_INACTIVE}</p>
        </Alert>
      )}

      {/* Two live regions: alerts are assertive and nothing else is; the rest of the news is polite. */}
      <div role="alert" className="cold-alerts">
        <p>{alertNote}</p>
      </div>
      <div role="status" className="cold-status">
        <p>
          {loading && <span className="ui-loading__spinner" aria-hidden="true" />}
          {statusText}
        </p>
      </div>

      {error && (
        <div className="donor-state">
          <ErrorState
            title="No pudimos cargar la cadena de frío"
            detail={coldChainErrorMessage(error)}
            onRetry={isTransient(statusOf(error)) ? cold.retry : undefined}
          />
          {needsNewSignIn(statusOf(error)) && <Button onClick={() => void login(COLD_CHAIN_PATH)}>Ingresar de nuevo</Button>}
        </div>
      )}

      {!error && overview && (
        <>
          <div className="cold-toolbar">
            {cold.updatedAt > 0 && <p className="donor-freshness">{updatedText(age)}</p>}
            <Button
              variant="secondary"
              loading={cold.fetching && !loading}
              onClick={() => {
                setAlertNote(null);
                cold.refresh();
              }}
            >
              Actualizar
            </Button>
          </div>

          {cold.refreshFailed && (
            <Alert tone="warning" live={false} title="No pudimos actualizar la cadena de frío">
              <p>Lo que ves puede estar desactualizado. {updatedText(age)}.</p>
              <Button variant="secondary" onClick={cold.retry}>
                Reintentar
              </Button>
            </Alert>
          )}
          <Summary overview={overview} />
          <p className="donor-note">{NOTE_DIFFER}</p>
          {selectedId && (
            <UnitDetail
              key={selectedId}
              fridge={selectedFridge}
              detail={detail}
              serverNow={asOf}
              hours={hours}
              onHours={(next) => {
                setReading('');
                setHours(next);
              }}
              onClose={close}
              onAnnounce={setReading}
            />
          )}
          {cold.open ? (
            <OpenExcursions fridges={cold.open.items} total={cold.open.total} complete={cold.open.complete} summaryCount={overview.byStatus.excursion} now={asOf} action={detailLink} />
          ) : (
            cold.openFailed && (
              <Alert tone="warning" live={false} title="No pudimos leer las excursiones abiertas">
                <p>El resto de la pantalla se muestra. Pulsa Actualizar para intentarlo de nuevo.</p>
              </Alert>
            )
          )}
          <UnitsList
            units={units}
            total={cold.unitsTotal}
            filter={filter}
            onFilter={setFilter}
            wide={wide}
            now={asOf}
            hasMore={cold.hasMore}
            onLoadMore={cold.loadMore}
            loadingMore={cold.loadingMore}
            loadMoreFailed={cold.loadMoreFailed}
            action={detailLink}
            loading={cold.listLoading}
            error={cold.listError}
            onRetry={cold.retryList}
          />
        </>
      )}
    </div>
  );
}
