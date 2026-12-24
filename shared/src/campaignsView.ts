import type { Audience, Campaign, CampaignResults, Total } from './campaigns';

/**
 * How the screens WRITE a campaign: its status, where it came from, why it closed, what can be done with it and what it
 * achieved, in Spanish. Presentation only: the service decides every status and every number. Never a person: only totals.
 * Staff code: import it from `@yawar/shared/campaignsView`.
 */
export const campaignStatusText = (_status: string): string => '';

/** «Stock crítico en …», «Escasez prevista para la semana del …». `pointName`: what `campaignPointText` gives. */
export const originText = (_campaign: Pick<Campaign, 'origin' | 'pointId' | 'forecastWeek'>, _pointName: string): string => '';

/** The name of the point of a campaign; `nameOf` is the catalog of ms-appointments. */
export const campaignPointText = (_pointId: string | null | undefined, _nameOf: (id: string) => string | undefined): string => '';

/** Why a campaign is CLOSED, with a line that explains it. */
export const closeReasonText = (_reason: string): { title: string; detail: string } => ({ title: '', detail: '' });

/** «Contando donantes…», «Hasta 128 personas». */
export const audienceText = (_audience: Audience): string => '';

export const durationText = (_days: number): string => '';

export interface CampaignActions {
  edit: boolean;
  /** Ask again how many donors could be invited. */
  count: boolean;
  launch: boolean;
  cancel: boolean;
  close: boolean;
  /** Why a campaign that is not launched yet cannot be; only for who could launch it. */
  launchBlocked?: string;
}

/** What `roles` may do with a campaign in its status. UI guard only: the service decides again. */
export const campaignActions = (_campaign: Pick<Campaign, 'status' | 'audience'>, _roles: readonly string[]): CampaignActions => ({
  edit: true, count: true, launch: true, cancel: true, close: true,
});

/** A total as a figure: «Menos de 5» when the service masked it. */
export const totalText = (_total: Total): string => '';

export interface ResultRow {
  key: 'recipients' | 'invited' | 'pending' | 'notSent' | 'appointments' | 'donations';
  label: string;
  figure: string;
  /** The figure with its words, for who does not see the table. */
  text: string;
}

/** The results of a campaign as rows and as one sentence. */
export const resultsView = (_results: CampaignResults): { rows: ResultRow[]; summary: string } => ({ rows: [], summary: '' });
