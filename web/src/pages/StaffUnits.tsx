import type { BloodType, Unit, UnitComponent, UnitStatus } from '@yawar/shared/inventory';
import { bankText, bloodTypeText, pageText, shortId, unitComponentText } from '@yawar/shared/inventoryView';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Button, Card, EmptyState, Table, TextInput, type TableColumn } from '../ui';
import { InventoryFrame, ReadError } from './inventory/InventoryFrame';
import {
  BLOOD_TYPE_OPTIONS,
  COMPONENT_OPTIONS,
  DAYS_ERROR,
  daysOf,
  filtersOf,
  INVENTORY_PATH,
  NO_UNITS,
  NO_UNITS_DETAIL,
  NOTE_TIME,
  paramsOf,
  rangeText,
  STATUS_OPTIONS,
  TITLE_UNITS,
  unitPath,
  UNITS_PATH,
  type UnitFilterValues,
} from './inventory/inventoryText';
import { BankSelect, Expiry, OptionSelect, StatusBadge } from './inventory/UnitBits';
import { asOfOf, useBankNames, useInventoryCache, useReadFailure, useUnits } from './inventory/useInventory';
import { useWideScreen } from './useWideScreen';

interface FilterDraft {
  bloodType: BloodType | '';
  component: UnitComponent | '';
  status: UnitStatus | '';
  bankId: string;
  days: string;
}

const draftOf = (filters: UnitFilterValues): FilterDraft => ({
  bloodType: filters.bloodType ?? '',
  component: filters.component ?? '',
  status: filters.status ?? '',
  bankId: filters.bankId ?? '',
  days: filters.expiringWithinDays === undefined ? '' : String(filters.expiringWithinDays),
});

const unitName = (unit: Unit) => `Unidad ${shortId(unit.id)}`;

/**
 * «Unidades» (GET /units) for logistics, administration and audit: the units a page of 20 at a time, in the order the server
 * returns them (the one that expires first, first), filtered by the server. The filters and the page live in the address, so
 * the back button and a shared link keep them.
 */
export function StaffUnits() {
  const [params, setParams] = useSearchParams();
  const filters = filtersOf(params);
  const filterKey = paramsOf({ ...filters, page: 0 }).toString();
  const [draft, setDraft] = useState<{ key: string; values: FilterDraft }>({ key: filterKey, values: draftOf(filters) });
  // The address changed by itself (back button, a link of the summary): the form follows it.
  if (draft.key !== filterKey) setDraft({ key: filterKey, values: draftOf(filters) });
  const [daysError, setDaysError] = useState<string>();
  const wide = useWideScreen();
  const banks = useBankNames();
  const { refresh } = useInventoryCache();
  const query = useUnits(filters);
  const failure = useReadFailure(query.data ? null : query.error);
  const page = query.data?.data;
  const now = asOfOf(query.data, query.dataUpdatedAt);
  const loading = query.isPending;
  const values = draft.values;
  const edit = (change: Partial<FilterDraft>) => setDraft({ key: filterKey, values: { ...values, ...change } });

  const apply = (event: FormEvent) => {
    event.preventDefault();
    const days = values.days.trim() === '' ? undefined : daysOf(values.days);
    if (values.days.trim() !== '' && days === undefined) {
      setDaysError(DAYS_ERROR);
      return;
    }
    setDaysError(undefined);
    setParams(
      paramsOf({
        bloodType: values.bloodType || undefined,
        component: values.component || undefined,
        status: values.status || undefined,
        bankId: values.bankId || undefined,
        expiringWithinDays: days,
      }),
    );
  };

  const clear = () => {
    setDaysError(undefined);
    setParams(new URLSearchParams());
  };

  const goTo = (target: number) => setParams(paramsOf({ ...filters, page: target }));

  const columns: ReadonlyArray<TableColumn<Unit>> = [
    { key: 'id', header: 'Unidad', render: (unit) => <Link to={unitPath(unit.id)}>{unitName(unit)}</Link> },
    { key: 'bloodType', header: 'Tipo de sangre', render: (unit) => bloodTypeText(unit.bloodType) },
    { key: 'component', header: 'Componente', render: (unit) => unitComponentText(unit.component) },
    { key: 'status', header: 'Estado', render: (unit) => <StatusBadge status={unit.status} /> },
    { key: 'bankId', header: 'Banco', render: (unit) => bankText(unit.bankId, banks.names) },
    { key: 'expiresAt', header: 'Caducidad', render: (unit) => <Expiry unit={unit} now={now} /> },
  ];

  return (
    <InventoryFrame
      title={TITLE_UNITS}
      back={{ to: INVENTORY_PATH, label: 'Volver al resumen de inventario' }}
      note={NOTE_TIME}
      status={loading ? 'Cargando las unidades…' : page ? rangeText(page.page, page.size, page.items.length, page.totalItems) : ''}
      loading={loading}
      updatedAt={query.data ? query.dataUpdatedAt : 0}
      dataAgeSeconds={query.data?.dataAgeSeconds}
      refreshing={query.isFetching}
      refreshFailed={Boolean(query.data && query.error)}
      onRefresh={() => void refresh()}
    >
      <form className="inv-filters" aria-label="Filtros" noValidate onSubmit={apply}>
        <OptionSelect label="Tipo de sangre" all="Todos" value={values.bloodType} options={BLOOD_TYPE_OPTIONS} onChange={(bloodType) => edit({ bloodType })} />
        <OptionSelect label="Componente" all="Todos" value={values.component} options={COMPONENT_OPTIONS} onChange={(component) => edit({ component })} />
        <OptionSelect label="Estado" all="Todos" value={values.status} options={STATUS_OPTIONS} onChange={(status) => edit({ status })} />
        <BankSelect value={values.bankId} options={banks.options} unknownLabel={(id) => bankText(id, banks.names)} onChange={(bankId) => edit({ bankId })} />
        <TextInput
          label="Por vencer en (días)"
          hint="De 0 a 365. Vacío: todas."
          inputMode="numeric"
          value={values.days}
          error={daysError}
          onChange={(event) => edit({ days: event.target.value })}
        />
        <div className="inv-filters__actions">
          <Button type="submit">Filtrar</Button>
          <Button variant="secondary" onClick={clear}>
            Limpiar filtros
          </Button>
        </div>
      </form>

      {failure && <ReadError failure={failure} title="No pudimos cargar las unidades" path={UNITS_PATH} onRetry={() => void query.refetch()} />}

      {page && page.items.length === 0 && (
        <EmptyState
          title={NO_UNITS}
          description={NO_UNITS_DETAIL}
          action={filters.page > 0 ? <Button onClick={() => goTo(0)}>Ir a la primera página</Button> : undefined}
        />
      )}

      {page && page.items.length > 0 && (
        <>
          {wide ? (
            <Table caption="Unidades de sangre" captionHidden columns={columns} rows={page.items} getRowKey={(unit) => unit.id} rowHeaderKey="id" />
          ) : (
            <ul className="inv-cards inv-cards--list" aria-label="Unidades de sangre">
              {page.items.map((unit) => (
                <li key={unit.id}>
                  <Card as="article" heading={<Link to={unitPath(unit.id)}>{unitName(unit)}</Link>} headingLevel={2}>
                    <p>
                      {bloodTypeText(unit.bloodType)} · {unitComponentText(unit.component)}
                    </p>
                    <p>
                      <StatusBadge status={unit.status} />
                    </p>
                    <p>{bankText(unit.bankId, banks.names)}</p>
                    <p>
                      <Expiry unit={unit} now={now} />
                    </p>
                  </Card>
                </li>
              ))}
            </ul>
          )}

          <nav className="inv-pager" aria-label="Páginas">
            <Button variant="secondary" disabled={page.page <= 0 || query.isFetching} onClick={() => goTo(page.page - 1)}>
              Anterior
            </Button>
            <p>{pageText(page.page, page.totalPages)}</p>
            <Button variant="secondary" disabled={page.page + 1 >= page.totalPages || query.isFetching} onClick={() => goTo(page.page + 1)}>
              Siguiente
            </Button>
          </nav>
        </>
      )}
    </InventoryFrame>
  );
}
