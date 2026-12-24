/** The campaign screens (ms-campaigns): routes, query keys and the copy more than one of them uses. */
export const CAMPAIGNS_PATH = '/staff/campaigns';
export const NEW_CAMPAIGN_PATH = '/staff/campaigns/new';
export const campaignPath = (id: string) => `${CAMPAIGNS_PATH}/${encodeURIComponent(id)}`;

/** Every query of the campaigns starts with this key, so one invalidation refreshes them all. */
export const CAMPAIGNS_QUERY_KEY = ['campaigns'] as const;

export const TITLE_CAMPAIGNS = 'Campañas de donación';
/** A campaign born from fictitious data of ms-analytics. */
export const DEMO_LABEL = 'Datos ficticios';
export const READ_ONLY_NOTE = 'Tu rol solo permite consultar las campañas.';
