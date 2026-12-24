import { CAMPAIGN_BLOOD_TYPES, CAMPAIGN_STATUSES, listCampaigns, type Campaign } from '@yawar/shared/campaigns';
import { canManageCampaigns } from '@yawar/shared/campaignsAccess';
import { campaignsFailure } from '@yawar/shared/campaignsFailure';
import { audienceText, campaignStatusText, originText } from '@yawar/shared/campaignsView';
import { bloodTypeText, formatUnitDateTime } from '@yawar/shared/inventoryView';
import { Link, useSearchParams } from 'react-router';
import { ButtonLink, Card, EmptyState, Table, type TableColumn } from '../ui';
import { CampaignStatus, ReadError, useCampaignPoints } from './campaigns/CampaignBits';
import { campaignPath, CAMPAIGNS_PATH, CAMPAIGNS_QUERY_KEY, NEW_CAMPAIGN_PATH, READ_ONLY_NOTE, TITLE_CAMPAIGNS } from './campaigns/campaignsText';
import { InventoryFrame } from './inventory/InventoryFrame';
import { Pager } from './inventory/Pager';
import { OptionSelect } from './inventory/UnitBits';
import { useRoles } from './inventory/useInventory';
import { shownText } from './notifications/notificationsText';
import { pageOf, withPage } from './pageParam';
import { useRead } from './useRead';
import { useWideScreen } from './useWideScreen';

const STATUS_OPTIONS = CAMPAIGN_STATUSES.map((value) => ({ value, label: campaignStatusText(value) }));
const BLOOD_OPTIONS = CAMPAIGN_BLOOD_TYPES.map((value) => ({ value, label: bloodTypeText(value) }));
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

/**
 * «Campañas de donación» (GET /campaigns) for recruitment, administration and audit: every campaign with its status, where it came
 * from and how many people it could invite. Never who. A campaign is named by its blood type and its point, never by an id. The
 * filters and the page live in the address, so the back button and a shared link keep them.
 */
export function StaffCampaigns() {
  const [params, setParams] = useSearchParams();
  const roles = useRoles();
  const wide = useWideScreen();
  const { pointText, options } = useCampaignPoints();
  const status = CAMPAIGN_STATUSES.find((value) => value === params.get('estado'));
  const bloodType = CAMPAIGN_BLOOD_TYPES.find((value) => value === params.get('tipo'));
  const point = params.get('punto') ?? '';
  const pointId = UUID.test(point) ? point : undefined;
  const page = pageOf(params);
  const { data, failure, busy, retry, frame } = useRead(
    CAMPAIGNS_QUERY_KEY,
    ['list', status ?? '', bloodType ?? '', pointId ?? '', page],
    (api, signal) => listCampaigns(api, { status, bloodType, pointId, page }, signal),
    campaignsFailure,
    { paged: true },
  );

  /** A new filter starts on the first page. */
  const filter = (name: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    next.delete('pagina');
    setParams(next);
  };

  const name = (campaign: Campaign) => <Link to={campaignPath(campaign.id)}>{`${bloodTypeText(campaign.bloodType)} · ${pointText(campaign.pointId)}`}</Link>;
  const origin = (campaign: Campaign) => originText(campaign, pointText(campaign.pointId));
  const columns: ReadonlyArray<TableColumn<Campaign>> = [
    { key: 'name', header: 'Campaña', render: name },
    { key: 'status', header: 'Estado', render: (campaign) => <CampaignStatus campaign={campaign} /> },
    { key: 'origin', header: 'Origen', render: origin },
    { key: 'audience', header: 'Personas a invitar', render: (campaign) => audienceText(campaign.audience) },
    { key: 'createdAt', header: 'Creada', render: (campaign) => formatUnitDateTime(campaign.createdAt) },
  ];

  return (
    <InventoryFrame
      title={TITLE_CAMPAIGNS}
      note="Cada campaña invita a donar a quienes pueden ayudar con un tipo de sangre. Aquí se ve cuántas personas, nunca quiénes."
      status={frame.loading ? 'Cargando las campañas…' : data ? shownText(data, 'campaña', 'campañas') : ''}
      {...frame}
    >
      {canManageCampaigns(roles) ? (
        <div className="donor-actions">
          <ButtonLink to={NEW_CAMPAIGN_PATH}>Nueva campaña</ButtonLink>
        </div>
      ) : (
        <p className="donor-note">{READ_ONLY_NOTE}</p>
      )}
      <div className="inv-filters">
        <OptionSelect label="Estado" all="Todos" value={status ?? ''} options={STATUS_OPTIONS} onChange={(value) => filter('estado', value)} />
        <OptionSelect label="Tipo de sangre" all="Todos" value={bloodType ?? ''} options={BLOOD_OPTIONS} onChange={(value) => filter('tipo', value)} />
        <OptionSelect label="Punto" all="Todos" value={pointId ?? ''} options={options} onChange={(value) => filter('punto', value)} />
      </div>

      {failure && <ReadError failure={failure} title="No pudimos cargar las campañas" path={CAMPAIGNS_PATH} onRetry={retry} />}

      {data?.items.length === 0 && (
        <EmptyState
          title="No hay campañas"
          description={
            status || bloodType || pointId
              ? 'Ninguna campaña coincide con los filtros elegidos.'
              : 'Las campañas aparecen aquí cuando el personal crea una o cuando hay una escasez real o prevista.'
          }
        />
      )}

      {data && data.items.length > 0 && (
        <>
          {wide ? (
            <Table caption={TITLE_CAMPAIGNS} captionHidden columns={columns} rows={data.items} getRowKey={(campaign) => campaign.id} rowHeaderKey="name" />
          ) : (
            <ul className="inv-cards inv-cards--list" aria-label={TITLE_CAMPAIGNS}>
              {data.items.map((campaign) => (
                <li key={campaign.id}>
                  <Card as="article" heading={name(campaign)} headingLevel={2}>
                    <p>
                      <CampaignStatus campaign={campaign} />
                    </p>
                    <p>{origin(campaign)}</p>
                    <p>{audienceText(campaign.audience)}</p>
                    <p>{formatUnitDateTime(campaign.createdAt)}</p>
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
