import { searchUnits, type UnitSummary } from '@yawar/shared/traceability';
import { canSeeDonor } from '@yawar/shared/traceabilityAccess';
import { bloodTypeText, formatUnitDateTime, shortId, unitComponentText } from '@yawar/shared/inventoryView';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Button, Card, EmptyState, Select, Table, TextInput, type TableColumn } from '../ui';
import { InventoryFrame, ReadError } from './inventory/InventoryFrame';
import { rangeText } from './inventory/inventoryText';
import { Pager } from './inventory/Pager';
import { useRoles } from './inventory/useInventory';
import { ChainMark, TraceState } from './traceability/TraceBits';
import { ID_ERROR, idOf, LEDGER_PATH, pageOf, SEARCH_BY, TITLE_SEARCH, TRACE_PATH, tracePath, withPage } from './traceability/traceabilityText';
import { useTraceRead } from './traceability/useTraceability';
import { useWideScreen } from './useWideScreen';

const unitLink = (unit: UnitSummary) => <Link to={tracePath(unit.unitId)}>Unidad {shortId(unit.unitId)}</Link>;
const component = (unit: UnitSummary) => (unit.component ? unitComponentText(unit.component) : 'Sin datos');

const COLUMNS: ReadonlyArray<TableColumn<UnitSummary>> = [
  { key: 'unitId', header: 'Unidad', render: unitLink },
  { key: 'bloodType', header: 'Tipo de sangre', render: (unit) => bloodTypeText(unit.bloodType) },
  { key: 'component', header: 'Componente', render: component },
  { key: 'state', header: 'Estado', render: (unit) => <TraceState state={unit.state} /> },
  { key: 'complete', header: 'Cadena', render: (unit) => <ChainMark unit={unit} /> },
  { key: 'lastEventAt', header: 'Último evento', render: (unit) => formatUnitDateTime(unit.lastEventAt) },
];

/**
 * «Trazabilidad de unidades» (GET /traceability/units, HU-38) for logistics, audit and administration: a unit found by its id, its
 * donation or a request, 20 a page. The search and the page live in the address. Looking for the units of a donor starts from the
 * chain of one of them, so the id of a donor is never in an address.
 */
export function StaffTraceability() {
  const [params, setParams] = useSearchParams();
  const active = SEARCH_BY.find(({ value }) => idOf(params.get(value)));
  const id = active ? idOf(params.get(active.value))! : '';
  const key = `${active?.value ?? ''}=${id}`;
  const start = { key, by: active?.value ?? SEARCH_BY[0].value, id, error: undefined as string | undefined };
  const [draft, setDraft] = useState(start);
  // The address changed by itself (back button, a link): the form follows it.
  if (draft.key !== key) setDraft(start);
  const readsLedger = canSeeDonor(useRoles());
  const wide = useWideScreen();
  const page = pageOf(params);
  const { data, failure, busy, retry, frame } = useTraceRead(
    ['units', key, page],
    (api, signal) => searchUnits(api, { ...(active && { [active.parameter]: id }), page }, signal),
    { paged: true },
  );

  const apply = (event: FormEvent) => {
    event.preventDefault();
    const wanted = idOf(draft.id);
    if (wanted) setParams({ [draft.by]: wanted });
    else setDraft({ ...draft, error: ID_ERROR });
  };
  const clear = () => {
    setDraft({ ...draft, id: '', error: undefined });
    setParams({});
  };

  return (
    <InventoryFrame
      title={TITLE_SEARCH}
      note="Sigue una unidad desde la donación hasta el hospital. Las fechas son hora de Ecuador."
      status={frame.loading ? 'Buscando unidades…' : data ? rangeText(data.page, data.size, data.items.length, data.totalItems) : ''}
      {...frame}
    >
      {readsLedger && (
        <p>
          <Link to={LEDGER_PATH}>Ver el registro de eventos</Link>
        </p>
      )}

      <form className="inv-filters" aria-label="Búsqueda" noValidate onSubmit={apply}>
        <Select label="Buscar por" value={draft.by} onChange={(event) => setDraft({ ...draft, by: event.target.value as typeof draft.by })}>
          {SEARCH_BY.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
        <TextInput label="Identificador" value={draft.id} error={draft.error} onChange={(event) => setDraft({ ...draft, id: event.target.value })} />
        <div className="inv-filters__actions">
          <Button type="submit">Buscar</Button>
          <Button variant="secondary" onClick={clear}>
            Limpiar
          </Button>
        </div>
      </form>

      {failure && <ReadError failure={failure} title="No pudimos buscar las unidades" path={TRACE_PATH} onRetry={retry} />}

      {data?.items.length === 0 && <EmptyState title="No encontramos ninguna unidad" description="Revisa el identificador o limpia la búsqueda." />}

      {data && data.items.length > 0 && (
        <>
          {wide ? (
            <Table caption="Unidades" captionHidden columns={COLUMNS} rows={data.items} getRowKey={(unit) => unit.unitId} rowHeaderKey="unitId" />
          ) : (
            <ul className="inv-cards inv-cards--list" aria-label="Unidades">
              {data.items.map((unit) => (
                <li key={unit.unitId}>
                  <Card as="article" heading={unitLink(unit)} headingLevel={2}>
                    <p>
                      {bloodTypeText(unit.bloodType)} · {component(unit)}
                    </p>
                    <p>
                      <TraceState state={unit.state} />
                    </p>
                    <p>
                      <ChainMark unit={unit} />
                    </p>
                    <p>{formatUnitDateTime(unit.lastEventAt)}</p>
                  </Card>
                </li>
              ))}
            </ul>
          )}
          <Pager page={data.page} totalPages={data.totalPages} busy={busy} onPage={(next) => setParams(withPage(params, next))} />
        </>
      )}
    </InventoryFrame>
  );
}
