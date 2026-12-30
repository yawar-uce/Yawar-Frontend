import type { Audience, Campaign, CampaignResults, Total } from './campaigns';
import { canManageCampaigns } from './campaignsAccess';
import { formatLocalDate } from './guayaquilTime';

/**
 * How the screens WRITE a campaign: its status, where it came from, why it closed, what can be done with it and what it
 * achieved, in Spanish. Presentation only: the service decides every status and every number. Never a person: only totals.
 * Staff code: import it from `@yawar/shared/campaignsView`.
 */
const STATUS_TEXT: Readonly<Record<string, string>> = {
  DRAFT: 'Borrador',
  READY: 'Lista para lanzar',
  ACTIVE: 'En curso',
  CLOSED: 'Cerrada',
  CANCELLED: 'Cancelada',
};

const CLOSE_TEXT: Readonly<Record<string, { title: string; detail: string }>> = {
  MANUAL: { title: 'Cerrada por el personal', detail: 'Alguien del equipo la cerró antes de que se cumpliera su plazo.' },
  EXPIRED: { title: 'Cerrada al cumplirse su plazo', detail: 'Pasaron los días que debía estar abierta.' },
  NO_RECIPIENTS: {
    title: 'Cerrada sin invitaciones',
    detail: 'Al lanzarla ya no quedaba nadie a quien invitar: las personas que podían recibirla retiraron su permiso, dejaron de poder donar o ya habían recibido otra invitación. No es un error.',
  },
};

const lookup = <Value>(table: Readonly<Record<string, Value>>, key: string): Value | undefined => (Object.hasOwn(table, key) ? table[key] : undefined);

/** A status in words; one this client does not know (a newer service) is shown as it came. */
export const campaignStatusText = (status: string): string => lookup(STATUS_TEXT, status) ?? status;

/** «Stock crítico en …», «Escasez prevista para la semana del …». `pointName`: what `campaignPointText` gives. */
export function originText({ origin, pointId, forecastWeek }: Pick<Campaign, 'origin' | 'pointId' | 'forecastWeek'>, pointName: string): string {
  switch (origin) {
    case 'MANUAL':
      return 'Creada por el personal';
    case 'STOCK_ALERT':
      return `Stock crítico en ${pointId ? pointName : 'todos los puntos'}`;
    case 'SHORTAGE_FORECAST':
      return forecastWeek ? `Escasez prevista para la semana del ${formatLocalDate(forecastWeek)}` : 'Escasez prevista por el pronóstico de demanda';
    default:
      return origin;
  }
}

/** The name of the point of a campaign; `nameOf` is the catalog of ms-appointments. */
export const campaignPointText = (pointId: string | null | undefined, nameOf: (id: string) => string | undefined): string =>
  pointId ? (nameOf(pointId) ?? 'Punto no disponible') : 'Todos los puntos';

const CEILING = 'Es el máximo. No recibirán la invitación quienes se dieron de baja de las invitaciones ni quienes ya recibieron una hace poco.';
/** Why a number of people is not given: the service masks it for who also reads the donors in the traceability ledger. */
const SMALL_NUMBER = 'Un total de 1 a 4 personas se muestra como «menos de 5» para no señalar a nadie.';

/** «128 personas», «1 persona», «menos de 5 personas»: the people a campaign could invite, when there is somebody. */
export const audiencePeople = ({ total, masked }: Audience): string => (masked ? 'menos de 5 personas' : total === 1 ? '1 persona' : `${total ?? 0} personas`);

/**
 * What «Hasta N personas» leaves out; null when no number is shown. The count is of the donors of the blood type who allow
 * messages of campaigns; ms-notifications still skips who unsubscribed from the invitations, and ms-campaigns who was invited
 * in the last weeks, so fewer invitations may go out.
 */
export function audienceNote({ status, total, masked }: Audience): string | null {
  if (status === 'PENDING') return null;
  if (masked) return `${SMALL_NUMBER} ${CEILING}`;
  return typeof total !== 'number' || total === 0 ? null : CEILING;
}

/** Why a campaign is CLOSED, with a line that explains it. */
export const closeReasonText = (reason: string): { title: string; detail: string } => lookup(CLOSE_TEXT, reason) ?? { title: reason, detail: '' };

/** «Contando donantes…», «Hasta 128 personas», «Menos de 5 personas» (no «Hasta»: it would say the limit twice). */
export function audienceText(audience: Audience): string {
  const { status, total, masked } = audience;
  if (status === 'PENDING') return 'Contando donantes…';
  if (masked) return 'Menos de 5 personas';
  if (typeof total !== 'number') return 'Sin datos';
  if (total === 0) return 'Nadie a quien invitar por ahora';
  return `Hasta ${audiencePeople(audience)}`;
}

export const durationText = (days: number): string => (days === 1 ? '1 día' : `${days} días`);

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

const NO_ACTIONS: CampaignActions = { edit: false, count: false, launch: false, cancel: false, close: false };
const COUNTING = 'Estamos contando a cuántas personas se puede invitar. Podrás lanzarla cuando termine el conteo.';
const NOBODY =
  'No se puede lanzar: por ahora no hay donantes de ese tipo de sangre y ese punto que puedan donar, hayan aceptado recibir comunicaciones y no hayan sido invitados en los últimos 30 días. Actualiza el conteo más tarde.';

/** What `roles` may do with a campaign in its status. UI guard only: the service decides again. */
export function campaignActions({ status, audience }: Pick<Campaign, 'status' | 'audience'>, roles: readonly string[]): CampaignActions {
  if (!canManageCampaigns(roles)) return NO_ACTIONS;
  if (status === 'ACTIVE') return { ...NO_ACTIONS, cancel: true, close: true };
  if (status !== 'DRAFT' && status !== 'READY') return NO_ACTIONS;
  // A masked number is between 1 and 4: somebody to invite.
  const total = audience.status !== 'COUNTED' ? undefined : audience.masked ? 1 : typeof audience.total === 'number' ? audience.total : undefined;
  const launch = status === 'READY' && total !== undefined && total > 0;
  return { edit: true, count: true, launch, cancel: true, close: false, ...(!launch && { launchBlocked: total === 0 ? NOBODY : COUNTING }) };
}

/** A total as a figure: «Menos de 5» when the service masked it. */
export const totalText = ({ value, masked }: Total): string => (masked ? 'Menos de 5' : value === null ? 'Sin datos' : String(value));

export interface ResultRow {
  key: 'recipients' | 'invited' | 'pending' | 'notSent' | 'appointments' | 'donations';
  label: string;
  figure: string;
  /** The figure with its words, for who does not see the table. */
  text: string;
}

/** Each total: its label, and its words in singular and plural. */
const ROWS: ReadonlyArray<[ResultRow['key'], string, string, string]> = [
  ['recipients', 'Personas a invitar', 'persona a invitar', 'personas a invitar'],
  ['invited', 'Invitaciones enviadas', 'invitación enviada', 'invitaciones enviadas'],
  ['pending', 'Invitaciones por enviar', 'invitación por enviar', 'invitaciones por enviar'],
  ['notSent', 'Invitaciones no enviadas', 'invitación no enviada', 'invitaciones no enviadas'],
  ['appointments', 'Citas reservadas', 'cita reservada', 'citas reservadas'],
  ['donations', 'Donaciones', 'donación', 'donaciones'],
];

const known = ({ value, masked }: Total): boolean => masked || value !== null;
const isOne = ({ value, masked }: Total): boolean => !masked && value === 1;

/** «12 reservaron una cita», «1 donó», «ninguna donó», «menos de 5 donaron». Only for a total that is known. */
function said(total: Total, one: string, many: string): string {
  if (total.masked) return `menos de 5 ${many}`;
  if (total.value === 0) return `ninguna ${one}`;
  return isOne(total) ? `1 ${one}` : `${total.value} ${many}`;
}

/** The results of a campaign as rows and as one sentence. */
export function resultsView(results: CampaignResults): { rows: ResultRow[]; summary: string } {
  const rows = ROWS.map(([key, label, one, many]): ResultRow => {
    const total = results[key];
    return { key, label, figure: totalText(total), text: known(total) ? `${totalText(total)} ${isOne(total) ? one : many}` : `Sin datos de ${many}` };
  });
  const { invited, appointments, donations } = results;
  if (!known(invited)) return { rows, summary: 'Todavía no hay datos de esta campaña.' };
  if (invited.value === 0 && !invited.masked) return { rows, summary: 'Todavía no se envió ninguna invitación.' };

  const achieved = [known(appointments) && said(appointments, 'reservó una cita', 'reservaron una cita'), known(donations) && said(donations, 'donó', 'donaron')].filter((part) => part !== false);
  const missing = [!known(appointments) && 'citas', !known(donations) && 'donaciones'].filter((part) => part !== false);
  const sent = isOne(invited) ? 'Se envió 1 invitación' : `Se enviaron ${invited.masked ? 'menos de 5' : invited.value} invitaciones`;
  const main = achieved.length > 0 ? `De ${said(invited, 'persona invitada', 'personas invitadas')}, ${achieved.join(' y ')}.` : `${sent}.`;
  return { rows, summary: missing.length > 0 ? `${main} Todavía no hay datos de ${missing.join(' ni de ')}.` : main };
}
