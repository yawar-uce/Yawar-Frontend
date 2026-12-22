import { REQUEST_STATUSES, type BloodRequest } from '@yawar/shared/distribution';
import { canCreateRequests, ownRequestsOnly } from '@yawar/shared/distributionAccess';
import { requestStatusText } from '@yawar/shared/distributionView';
import { hospitalText } from '@yawar/shared/hospitals';
import { bloodTypeText, formatUnitDateTime, pageText, unitComponentText, unitsText } from '@yawar/shared/inventoryView';
import { Link, useSearchParams } from 'react-router';
import { Button, ButtonLink, Card, EmptyState, Table, type TableColumn } from '../ui';
import { InventoryFrame, ReadError } from './inventory/InventoryFrame';
import { OptionSelect } from './inventory/UnitBits';
import { useRoles } from './inventory/useInventory';
import { ExpiringMark, PriorityBadge, RequestBadge } from './requests/RequestBits';
import { NEW_REQUEST_PATH, requestName, requestPath, REQUESTS_PATH, TITLE_INBOX, TITLE_NEW, TITLE_NEW_FOR_HOSPITAL } from './requests/requestsText';
import { useRequestCache, useRequestFailure, useRequests } from './requests/useRequests';
import { useWideScreen } from './useWideScreen';

const STATUS_OPTIONS = REQUEST_STATUSES.map((value) => ({ value, label: requestStatusText(value) }));

const link = (request: BloodRequest) => <Link to={requestPath(request.id)}>{requestName(request)}</Link>;
const status = (request: BloodRequest) => (
  <>
    <RequestBadge status={request.status} /> {request.reservationExpiringSoon && <ExpiringMark />}
  </>
);

const COLUMNS: ReadonlyArray<TableColumn<BloodRequest>> = [
  { key: 'id', header: 'Solicitud', render: link },
  { key: 'bloodType', header: 'Tipo de sangre', render: (request) => bloodTypeText(request.bloodType) },
  { key: 'component', header: 'Componente', render: (request) => unitComponentText(request.component) },
  { key: 'quantity', header: 'Cantidad', render: (request) => unitsText(request.quantity) },
  { key: 'priority', header: 'Prioridad', render: (request) => <PriorityBadge priority={request.priority} /> },
  { key: 'status', header: 'Estado', render: status },
  { key: 'createdAt', header: 'Registrada', render: (request) => formatUnitDateTime(request.createdAt) },
];
const INBOX_COLUMNS = COLUMNS.toSpliced(1, 0, { key: 'hospitalCode', header: 'Hospital', render: (request) => hospitalText(request.hospitalCode) });

/**
 * GET /requests: «Mis solicitudes» of a hospital (its own, the newest first) and «Bandeja de solicitudes» of the staff (every
 * hospital, the most urgent and oldest first). The service decides which ones and their order; a page of 20, filtered by it. The filter and the page live in the address, so the back button and a shared link keep them.
 */
export function StaffRequests() {
  const [params, setParams] = useSearchParams();
  const asked = REQUEST_STATUSES.find((value) => value === params.get('estado'));
  // The address counts pages from 1, as people do; the API from 0.
  const pageParam = params.get('pagina') ?? '';
  const query = useRequests(asked, /^[1-9]\d{0,3}$/.test(pageParam) ? Number(pageParam) - 1 : 0);
  const failure = useRequestFailure(query.data ? null : query.error);
  const { refresh } = useRequestCache();
  const wide = useWideScreen();
  const roles = useRoles();
  const own = ownRequestsOnly(roles);
  const page = query.data?.data;
  const first = page ? page.page * page.size + 1 : 0;

  const show = (estado: string, target = 0) => setParams({ ...(estado && { estado }), ...(target > 0 && { pagina: String(target + 1) }) });
  const goTo = (target: number) => show(asked ?? '', target);

  return (
    <InventoryFrame
      title={own ? 'Mis solicitudes' : TITLE_INBOX}
      status={
        page
          ? page.items.length === 0
            ? '0 solicitudes'
            : `Mostrando ${first}–${first + page.items.length - 1} de ${page.totalItems === 1 ? '1 solicitud' : `${page.totalItems} solicitudes`}`
          : query.isPending
            ? 'Cargando las solicitudes…'
            : ''
      }
      loading={query.isPending}
      updatedAt={page ? query.dataUpdatedAt : 0}
      dataAgeSeconds={query.data?.dataAgeSeconds}
      refreshing={query.isFetching}
      refreshFailed={Boolean(page && query.error)}
      onRefresh={() => void refresh()}
    >
      {canCreateRequests(roles) && (
        <p>
          <ButtonLink to={NEW_REQUEST_PATH}>{own ? TITLE_NEW : TITLE_NEW_FOR_HOSPITAL}</ButtonLink>
        </p>
      )}
      <div className="inv-filters">
        <OptionSelect label="Estado" all="Todos" value={asked ?? ''} options={STATUS_OPTIONS} onChange={show} />
      </div>

      {failure && <ReadError failure={failure} title="No pudimos cargar las solicitudes" path={REQUESTS_PATH} onRetry={() => void query.refetch()} />}

      {page?.items.length === 0 && (
        <EmptyState
          title="No hay solicitudes"
          description="Ninguna solicitud coincide con lo que buscas."
          action={page.page > 0 ? <Button onClick={() => goTo(0)}>Ir a la primera página</Button> : undefined}
        />
      )}

      {page && page.items.length > 0 && (
        <>
          {wide ? (
            <Table caption="Solicitudes de sangre" captionHidden columns={own ? COLUMNS : INBOX_COLUMNS} rows={page.items} getRowKey={(request) => request.id} rowHeaderKey="id" />
          ) : (
            <ul className="inv-cards inv-cards--list" aria-label="Solicitudes de sangre">
              {page.items.map((request) => (
                <li key={request.id}>
                  <Card as="article" heading={link(request)} headingLevel={2}>
                    {!own && <p>{hospitalText(request.hospitalCode)}</p>}
                    <p>
                      {bloodTypeText(request.bloodType)} · {unitComponentText(request.component)} · {unitsText(request.quantity)}
                    </p>
                    <p>
                      <PriorityBadge priority={request.priority} /> {status(request)}
                    </p>
                    <p>{formatUnitDateTime(request.createdAt)}</p>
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
