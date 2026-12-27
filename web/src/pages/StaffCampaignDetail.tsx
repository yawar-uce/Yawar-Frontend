import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ApiResponse } from '@yawar/shared';
import { countAudience, getCampaign, getCampaignResults, listTemplates, type Campaign } from '@yawar/shared/campaigns';
import { canManageCampaigns } from '@yawar/shared/campaignsAccess';
import { campaignsFailure, needsReload, type CampaignsFailure } from '@yawar/shared/campaignsFailure';
import { audienceNote, audienceText, campaignActions, closeReasonText, durationText, originText, resultsView } from '@yawar/shared/campaignsView';
import { bloodTypeText, formatUnitDateTime } from '@yawar/shared/inventoryView';
import { useId, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router';
import { useApi } from '../api/context';
import { Alert, Button, Table, type TableColumn } from '../ui';
import { CampaignActionDialog } from './campaigns/CampaignActionDialog';
import { CampaignStatus, ReadError, useCampaignPoints, WriteError } from './campaigns/CampaignBits';
import { ACTION_LABEL, campaignPath, campaignQueryKey, CAMPAIGNS_PATH, CAMPAIGNS_QUERY_KEY, DONE_TEXT, READ_ONLY_NOTE, type CampaignAction } from './campaigns/campaignsText';
import { InventoryFrame } from './inventory/InventoryFrame';
import { useRoles } from './inventory/useInventory';
import { READ_RETRY } from './readRetry';
import { useRead } from './useRead';

/** How long a campaign that is not waiting for anything counts as fresh. */
const STALE_TIME_MS = 30_000;
type ResultRow = ReturnType<typeof resultsView>['rows'][number];
const RESULT_COLUMNS: ReadonlyArray<TableColumn<ResultRow>> = [
  { key: 'label', header: 'Total', render: (row) => row.label },
  { key: 'figure', header: 'Cantidad', numeric: true, render: (row) => row.figure },
];
const readFailure = (error: unknown) => campaignsFailure(error);

/**
 * The detail of a campaign (GET /campaigns/{id}): what it is, the message as the donors will receive it, how many people it could
 * invite, the writes its status and the role admit, why it closed and what it achieved. Never who.
 *
 * Nothing polls. While the donors are being counted the campaign is never «fresh»: it is read again on «Actualizar» and when the
 * window comes back to the foreground, and only then.
 */
export function StaffCampaignDetail() {
  const { id = '' } = useParams();
  const api = useApi();
  const client = useQueryClient();
  const roles = useRoles();
  const { pointText } = useCampaignPoints();
  const messageTitle = useId();
  const query = useQuery({
    queryKey: campaignQueryKey(id),
    queryFn: ({ signal }) => getCampaign(api, id, signal),
    staleTime: (current) => (current.state.data?.data.audience.status === 'PENDING' ? 0 : STALE_TIME_MS),
    ...READ_RETRY,
  });
  const campaign = query.data?.data;
  const launched = Boolean(campaign?.launchedAt);
  const templates = useRead(CAMPAIGNS_QUERY_KEY, ['templates'], (client_, signal) => listTemplates(client_, signal), readFailure);
  const results = useQuery({
    queryKey: [...CAMPAIGNS_QUERY_KEY, 'results', id],
    queryFn: ({ signal }) => getCampaignResults(api, id, signal),
    enabled: launched,
    staleTime: STALE_TIME_MS,
    ...READ_RETRY,
  });
  const failure = useMemo(() => (query.error && !query.data ? campaignsFailure(query.error) : undefined), [query.error, query.data]);
  const resultsFailure = useMemo(() => (results.error && !results.data ? campaignsFailure(results.error) : undefined), [results.error, results.data]);

  const [action, setAction] = useState<CampaignAction>();
  // What the last write did, for the live region.
  const [done, setDone] = useState('');
  // A write the service refused, said on the page.
  const [refused, setRefused] = useState<CampaignsFailure>();
  const counting = useRef(false);
  const [asking, setAsking] = useState(false);

  /** The answer of a write (the campaign and its NEW ETag) replaces the one on screen; the list and the results are stale. */
  const store = (response: ApiResponse<Campaign>) => {
    client.setQueryData(campaignQueryKey(id), response);
    void client.invalidateQueries({ queryKey: CAMPAIGNS_QUERY_KEY, predicate: (each) => each.queryKey[1] !== 'one' && each.queryKey[1] !== 'templates' });
  };
  const start = (next: CampaignAction) => {
    setRefused(undefined);
    setDone('');
    setAction(next);
  };
  /** Asks again how many donors there are: no confirmation, it changes nothing a person sees but the number. */
  const count = async () => {
    if (counting.current) return;
    counting.current = true;
    setAsking(true);
    setRefused(undefined);
    setDone('');
    try {
      store(await countAudience(api, id));
      setDone('Contando donantes…');
    } catch (error) {
      const failed = campaignsFailure(error, { write: true });
      setRefused(failed);
      if (needsReload(failed)) void query.refetch();
    } finally {
      counting.current = false;
      setAsking(false);
    }
  };

  const template = campaign && templates.data?.items.find(({ id: templateId }) => templateId === campaign.templateId);
  const pending = campaign?.audience.status === 'PENDING';
  const may = campaign ? campaignActions(campaign, roles) : undefined;
  const name = campaign ? `${bloodTypeText(campaign.bloodType)} · ${pointText(campaign.pointId)}` : '';
  const closed = campaign?.closeReason ? closeReasonText(campaign.closeReason) : undefined;
  const achieved = results.data && resultsView(results.data.data);
  const when = (label: string, instant: string | null | undefined) =>
    instant && (
      <div>
        <dt>{label}</dt>
        <dd>{formatUnitDateTime(instant)}</dd>
      </div>
    );

  return (
    <InventoryFrame
      title="Detalle de la campaña"
      back={{ to: CAMPAIGNS_PATH, label: 'Volver a las campañas' }}
      status={query.isPending ? 'Cargando la campaña…' : done}
      loading={query.isPending}
      updatedAt={campaign ? query.dataUpdatedAt : 0}
      dataAgeSeconds={query.data?.dataAgeSeconds}
      refreshing={query.isFetching}
      refreshFailed={Boolean(campaign && query.error)}
      onRefresh={() => void client.invalidateQueries({ queryKey: CAMPAIGNS_QUERY_KEY })}
    >
      {failure && <ReadError failure={failure} title="No pudimos cargar la campaña" path={campaignPath(id)} onRetry={() => void query.refetch()} />}

      {campaign && may && (
        <>
          <div className="inv-unit-head">
            <h2>{name}</h2>
            <p>
              <CampaignStatus campaign={campaign} />
            </p>
          </div>

          {refused && <WriteError failure={refused} path={campaignPath(id)} />}
          {closed && (
            <Alert live={false} title={closed.title}>
              {closed.detail && <p>{closed.detail}</p>}
            </Alert>
          )}
          {campaign.demo && <p className="donor-note">Esta campaña nació de datos ficticios del pronóstico. Si la lanzas, las invitaciones son reales.</p>}

          <dl className="donor-dl">
            <div>
              <dt>Tipo de sangre</dt>
              <dd>{bloodTypeText(campaign.bloodType)}</dd>
            </div>
            <div>
              <dt>Punto</dt>
              <dd>{pointText(campaign.pointId)}</dd>
            </div>
            <div>
              <dt>Origen</dt>
              <dd>{originText(campaign, pointText(campaign.pointId))}</dd>
            </div>
            <div>
              <dt>Personas a invitar</dt>
              <dd>{audienceText(campaign.audience)}</dd>
              {audienceNote(campaign.audience) && <dd className="donor-note">{audienceNote(campaign.audience)}</dd>}
            </div>
            <div>
              <dt>Días que estará abierta</dt>
              <dd>{durationText(campaign.durationDays)}</dd>
            </div>
            {when('Creada', campaign.createdAt)}
            {when('Lanzada', campaign.launchedAt)}
            {campaign.status === 'ACTIVE' && when('Se cierra sola', campaign.closesAt)}
            {when('Cerrada', campaign.closedAt)}
            {when('Cancelada', campaign.cancelledAt)}
          </dl>
          {pending && <p className="donor-note">El número llega en unos segundos. Pulsa Actualizar para verlo.</p>}
          {may.launchBlocked && <p className="donor-note">{may.launchBlocked}</p>}

          <div role="group" aria-labelledby={messageTitle}>
            <h3 id={messageTitle}>Mensaje que recibirán</h3>
            {template ? (
              <>
                <p>
                  <strong>{template.subject}</strong>
                </p>
                <p>{template.body}</p>
                <p className="donor-note">{`Plantilla «${template.name}». El texto es fijo: no se puede escribir otro.`}</p>
              </>
            ) : (
              !templates.frame.loading && <p>No pudimos leer el texto del mensaje. Pulsa Actualizar para intentarlo de nuevo.</p>
            )}
          </div>

          {!canManageCampaigns(roles) && <p className="donor-note">{READ_ONLY_NOTE}</p>}
          <div className="donor-actions">
            {/* Nobody launches a message without reading it. */}
            {may.launch && template && <Button onClick={() => start('launch')}>{ACTION_LABEL.launch}</Button>}
            {may.count && !pending && (
              <Button variant="secondary" loading={asking} onClick={() => void count()}>
                Actualizar el conteo
              </Button>
            )}
            {may.close && (
              <Button variant="secondary" onClick={() => start('close')}>
                {ACTION_LABEL.close}
              </Button>
            )}
            {may.cancel && (
              <Button variant="danger" onClick={() => start('cancel')}>
                {ACTION_LABEL.cancel}
              </Button>
            )}
          </div>

          {launched && (
            <section aria-label="Resultados">
              <h3>Resultados</h3>
              {resultsFailure && <ReadError failure={resultsFailure} title="No pudimos cargar los resultados" path={campaignPath(id)} onRetry={() => void results.refetch()} />}
              {achieved && (
                <>
                  <p>{achieved.summary}</p>
                  <Table caption="Resultados de la campaña" captionHidden columns={RESULT_COLUMNS} rows={achieved.rows} getRowKey={(row) => row.key} rowHeaderKey="label" />
                  {achieved.rows.some(({ figure }) => figure === 'Menos de 5') && (
                    <p className="donor-note">Un total de 1 a 4 personas se muestra como «Menos de 5» para no señalar a nadie.</p>
                  )}
                </>
              )}
            </section>
          )}

          {action && query.data && (
            <CampaignActionDialog
              key={action}
              action={action}
              response={query.data}
              name={name}
              template={template}
              onClose={() => setAction(undefined)}
              onStale={(failed) => {
                setAction(undefined);
                setRefused(failed);
                void query.refetch();
              }}
              onDone={(finished, response) => {
                store(response);
                setAction(undefined);
                setDone(DONE_TEXT[finished]);
              }}
            />
          )}
        </>
      )}
    </InventoryFrame>
  );
}
