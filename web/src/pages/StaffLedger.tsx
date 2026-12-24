import { formatUnitDateTime } from '@yawar/shared/inventoryView';
import { exportEvents, listEvents, verifyLedger, type BrokenReason, type EventFilters, type IntegrityReport, type LedgerEvent } from '@yawar/shared/traceability';
import { traceabilityFailure } from '@yawar/shared/traceabilityFailure';
import { EVENT_TYPES, eventTypeText, exportRangeError } from '@yawar/shared/traceabilityView';
import type { ApiClient } from '@yawar/shared';
import { useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { useApi } from '../api/context';
import { Alert, Button, EmptyState, TextInput } from '../ui';
import { InventoryFrame, ReadError } from './inventory/InventoryFrame';
import { Pager } from './inventory/Pager';
import { OptionSelect } from './inventory/UnitBits';
import { LEDGER_PATH, pageOf, TITLE_LEDGER, TRACE_PATH, withPage } from './traceability/traceabilityText';
import { useTraceRead } from './traceability/useTraceability';

const BROKEN_TEXT: Readonly<Record<BrokenReason, string>> = {
  HASH_MISMATCH: 'El contenido del evento no coincide con su huella.',
  BROKEN_LINK: 'El evento no enlaza con el anterior.',
  MISSING_POSITION: 'Falta el evento de esa posición.',
};

const dateOf = (text: string | null) => (text && /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : '');

interface Draft {
  eventType: string;
  aggregateId: string;
  from: string;
  to: string;
}
const same = (a: Draft, b: Draft) => a.eventType === b.eventType && a.aggregateId.trim() === b.aggregateId && a.from === b.from && a.to === b.to;

function CheckResult({ report }: { report: IntegrityReport }) {
  const { valid, finished, checkedRows, firstBrokenPosition, reason, checkedAt } = report;
  const when = `Se revisaron ${checkedRows} eventos. Verificado el ${formatUnitDateTime(checkedAt)}.`;
  if (!valid) {
    return (
      <Alert tone="danger" title="El registro fue alterado">
        <p>
          Primera posición alterada: {firstBrokenPosition ?? 'sin datos'}. {reason ? (BROKEN_TEXT[reason] ?? reason) : ''}
        </p>
        <p>{when}</p>
      </Alert>
    );
  }
  return (
    <Alert tone={finished ? 'success' : 'warning'} title={finished ? 'El registro está íntegro' : 'La verificación no terminó'}>
      <p>
        {when}
        {!finished && ' Quedan eventos sin revisar: vuelve a verificar.'}
      </p>
    </Alert>
  );
}

function EventEntry({ event }: { event: LedgerEvent }) {
  return (
    <li>
      <p className="inv-history__change">{eventTypeText(event.eventType)}</p>
      <p className="inv-history__meta">
        Posición {event.position} · <time dateTime={event.occurredAt}>{formatUnitDateTime(event.occurredAt)}</time> · {event.producer} · {event.eventType}
      </p>
      <p>Entidad {event.aggregateId}</p>
      <details>
        <summary>Ver contenido y huella</summary>
        <pre>{JSON.stringify(event.payload, null, 2)}</pre>
        <p className="inv-history__meta">Huella: {event.hash}</p>
        <p className="inv-history__meta">Huella anterior: {event.previousHash}</p>
        <p className="inv-history__meta">Correlación: {event.correlationId}</p>
      </details>
    </li>
  );
}

/** One action of the person at a time: its result, its failure, and no second call while the first is out. */
function useAction<Result>(run: (api: ApiClient) => Promise<Result>) {
  const api = useApi();
  const inFlight = useRef(false);
  const [state, setState] = useState<{ busy: boolean; result?: Result; error?: unknown }>({ busy: false });
  const start = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setState({ busy: true });
    try {
      setState({ busy: false, result: await run(api) });
    } catch (error) {
      setState({ busy: false, error });
    } finally {
      inFlight.current = false;
    }
  };
  return { ...state, failure: state.error === undefined ? undefined : traceabilityFailure(state.error), start: () => void start(), reset: () => setState({ busy: false }) };
}

/**
 * «Registro de eventos» (GET /traceability/events, /integrity and /events/export) for audit and administration: the ledger, the
 * last event recorded first, the check of its hash chain and its export. The filters live in the address except the id of the
 * entity, which may be of a donor.
 */
export function StaffLedger() {
  const [params, setParams] = useSearchParams();
  const [entity, setEntity] = useState('');
  const applied: Draft = { eventType: (params.get('tipo') ?? '').slice(0, 120), aggregateId: entity, from: dateOf(params.get('desde')), to: dateOf(params.get('hasta')) };
  const key = JSON.stringify(applied);
  const [draft, setDraft] = useState({ key, values: applied });
  // The address changed by itself (back button, a link): the form follows it.
  if (draft.key !== key) setDraft({ key, values: applied });
  const { values } = draft;
  const [dateError, setDateError] = useState<string>();
  const edit = (change: Partial<Draft>) => setDraft({ key, values: { ...values, ...change } });
  const filters: EventFilters = applied;
  const page = pageOf(params);
  const { data, failure, busy, retry, frame } = useTraceRead(['events', key, page], (api, signal) => listEvents(api, { ...filters, page }, signal), { paged: true });
  const check = useAction((api) => verifyLedger(api));
  const download = useAction(async (api) => {
    // Loaded with the first export: it brings the native share sheet, which reading the ledger does not need.
    const [{ saveFile }, file] = await Promise.all([import('./saveFile'), exportEvents(api, applied)]);
    await saveFile(file);
    return true;
  });

  const apply = (event: FormEvent) => {
    event.preventDefault();
    if (values.from && values.to && values.to < values.from) return setDateError(exportRangeError(values.from, values.to));
    setDateError(undefined);
    setEntity(values.aggregateId.trim().slice(0, 200));
    const next = new URLSearchParams();
    for (const [name, value] of [['tipo', values.eventType], ['desde', values.from], ['hasta', values.to]]) if (value) next.set(name, value);
    setParams(next);
  };
  const clear = () => {
    setDateError(undefined);
    setEntity('');
    setDraft({ key, values: { eventType: '', aggregateId: '', from: '', to: '' } });
    setParams({});
  };
  const exportFiltered = () => {
    const problem = same(values, applied) ? exportRangeError(applied.from, applied.to) : 'Pulsa Filtrar para aplicar los cambios antes de exportar.';
    setDateError(problem);
    download.reset();
    if (!problem) download.start();
  };

  const types = values.eventType === '' || EVENT_TYPES.includes(values.eventType) ? EVENT_TYPES : [values.eventType, ...EVENT_TYPES];
  const first = data ? data.page * data.size + 1 : 0;
  const count = data && data.items.length > 0 ? `Mostrando ${first}–${first + data.items.length - 1} de ${data.totalItems} ${data.totalItems === 1 ? 'evento' : 'eventos'}` : '';

  return (
    <InventoryFrame
      title={TITLE_LEDGER}
      back={{ to: TRACE_PATH, label: 'Volver a la trazabilidad' }}
      note="Todo lo que pasó en la red, en el orden en que se registró. Las fechas son hora de Ecuador."
      status={frame.loading ? 'Cargando los eventos…' : count}
      {...frame}
    >
      <section className="inv-section" aria-labelledby="ledger-check">
        <h2 id="ledger-check">Integridad</h2>
        <p>Cada evento lleva la huella del anterior. La verificación recorre todo el registro y encuentra cualquier cambio.</p>
        <div className="donor-actions">
          <Button variant="secondary" loading={check.busy} onClick={check.start}>
            Verificar integridad
          </Button>
        </div>
        {check.result && <CheckResult report={check.result} />}
        {check.failure && <ReadError failure={check.failure} title="No pudimos verificar el registro" path={LEDGER_PATH} onRetry={check.start} />}
      </section>

      <form className="inv-filters" aria-label="Filtros" noValidate onSubmit={apply}>
        <OptionSelect label="Tipo de evento" all="Todos" value={values.eventType} options={types.map((value) => ({ value, label: eventTypeText(value) }))} onChange={(eventType) => edit({ eventType })} />
        <TextInput label="Identificador de la entidad" value={values.aggregateId} onChange={(event) => edit({ aggregateId: event.target.value })} />
        <TextInput label="Desde" type="date" value={values.from} error={dateError} onChange={(event) => edit({ from: event.target.value })} />
        <TextInput label="Hasta" type="date" value={values.to} onChange={(event) => edit({ to: event.target.value })} />
        <div className="inv-filters__actions">
          <Button type="submit">Filtrar</Button>
          <Button variant="secondary" onClick={clear}>
            Limpiar
          </Button>
          <Button variant="secondary" loading={download.busy} onClick={exportFiltered}>
            Exportar CSV
          </Button>
        </div>
      </form>
      <p className="donor-note">La exportación usa los filtros aplicados y necesita las dos fechas, de 31 días como máximo.</p>
      <div role="status">{download.result && <p>Archivo descargado.</p>}</div>
      {download.failure && <ReadError failure={download.failure} title="No pudimos exportar los eventos" path={LEDGER_PATH} onRetry={exportFiltered} />}

      {failure && <ReadError failure={failure} title="No pudimos cargar los eventos" path={LEDGER_PATH} onRetry={retry} />}

      {data?.items.length === 0 && <EmptyState title="No hay eventos" description="Ningún evento coincide con los filtros elegidos." />}

      {data && data.items.length > 0 && (
        <>
          <ol className="inv-history" aria-label="Eventos">
            {data.items.map((event) => (
              <EventEntry key={event.position} event={event} />
            ))}
          </ol>
          <Pager page={data.page} totalPages={data.totalPages} busy={busy} onPage={(next) => setParams(withPage(params, next))} />
        </>
      )}
    </InventoryFrame>
  );
}
