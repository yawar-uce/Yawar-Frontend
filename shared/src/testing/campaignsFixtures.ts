import type { ProblemDetail } from '../api';
import type { Campaign, CampaignResults, Template, Total } from '../campaigns';
import { POINT_FIXED, POINT_SECOND_PAGE } from './appointmentsFixtures';

/**
 * Canonical payloads of ms-campaigns, written from contracts/ms-campaigns.openapi.yaml. campaigns.contract.test.ts validates
 * them against the snapshot. Test data only (subpath "./testing/campaigns"). No payload holds a person.
 */
export const CAMPAIGNS_NOW = '2026-12-24T15:00:00Z';

export type CampaignProblem = ProblemDetail & { type: string; status: number; campaignId?: string; from?: string; to?: string };

/** A point ms-appointments no longer lists. */
export const POINT_GONE_ID = '3f1b6a52-8c1e-4d6f-9a57-0b6f6c1d2eff';

/** The fixed texts of the invitations (the example of the contract). */
export const TEMPLATES: readonly Template[] = [
  {
    id: 'URGENT_NEED',
    version: 1,
    name: 'Necesidad urgente',
    subject: 'Tu donación puede ayudar esta semana',
    body: 'Hola. En este momento necesitamos más donantes de sangre. Si puedes donar, reserva tu cita en el punto de donación que prefieras. Gracias por ser parte de Yawar.',
  },
];

const DAY = 86_400_000;
const instant = (at: number) => new Date(at).toISOString().replace('.000', '');

/** A campaign that was just created by hand: the number of donors has not arrived. */
const campaign = (n: number, createdAt: string, fields: Partial<Campaign>): Campaign => {
  const { launchedAt = null, durationDays = 14 } = fields;
  return {
    id: `c1000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    status: 'DRAFT',
    origin: 'MANUAL',
    demo: false,
    bloodType: 'A_POS',
    pointId: POINT_FIXED.id,
    templateId: TEMPLATES[0].id,
    templateVersion: TEMPLATES[0].version,
    durationDays,
    forecastWeek: null,
    audience: { status: 'PENDING', total: null, masked: false, countedAt: null },
    createdAt,
    launchedAt,
    closesAt: launchedAt ? instant(Date.parse(launchedAt) + durationDays * DAY) : null,
    closedAt: null,
    closeReason: null,
    cancelledAt: null,
    version: 1,
    ...fields,
  };
};
/** The number arrives seconds after the campaign is born. */
const counted = (total: number, createdAt: string): Campaign['audience'] => ({ status: 'COUNTED', total, masked: false, countedAt: instant(Date.parse(createdAt) + 4000) });

export const CAMPAIGN_DRAFT = campaign(1, '2026-12-24T14:59:40Z', {});
export const CAMPAIGN_READY = campaign(2, '2026-12-24T13:00:00Z', { status: 'READY', origin: 'STOCK_ALERT', bloodType: 'O_NEG', audience: counted(128, '2026-12-24T13:00:00Z'), version: 2 });
/** Nobody can be invited: it cannot be launched. */
export const CAMPAIGN_READY_EMPTY = campaign(3, '2026-12-24T11:00:00Z', {
  status: 'READY', bloodType: 'AB_NEG', pointId: POINT_SECOND_PAGE.id, audience: counted(0, '2026-12-24T11:00:00Z'), version: 2,
});
/** Born from fictitious data of ms-analytics. */
export const CAMPAIGN_READY_DEMO = campaign(4, '2026-12-23T16:00:00Z', {
  status: 'READY', origin: 'SHORTAGE_FORECAST', demo: true, bloodType: 'B_NEG', pointId: null, forecastWeek: '2027-01-18', audience: counted(40, '2026-12-23T16:00:00Z'), version: 2,
});
export const CAMPAIGN_ACTIVE = campaign(5, '2026-12-22T14:00:00Z', {
  status: 'ACTIVE', origin: 'SHORTAGE_FORECAST', bloodType: 'O_POS', pointId: null, forecastWeek: '2027-01-04', audience: counted(86, '2026-12-22T14:00:00Z'),
  launchedAt: '2026-12-22T15:00:00Z', version: 3,
});
/** At the launch nobody was left: it closed by itself. */
export const CAMPAIGN_CLOSED_NO_RECIPIENTS = campaign(6, '2026-12-20T14:00:00Z', {
  status: 'CLOSED', bloodType: 'AB_POS', pointId: null, audience: counted(3, '2026-12-20T14:00:00Z'), launchedAt: '2026-12-20T15:00:00Z', closedAt: '2026-12-20T15:00:02Z',
  closeReason: 'NO_RECIPIENTS', version: 4,
});
export const CAMPAIGN_CANCELLED = campaign(7, '2026-12-15T14:00:00Z', {
  status: 'CANCELLED', bloodType: 'O_NEG', pointId: POINT_GONE_ID, audience: counted(12, '2026-12-15T14:00:00Z'), cancelledAt: '2026-12-16T09:30:00Z', version: 3,
});
export const CAMPAIGN_CLOSED_EXPIRED = campaign(8, '2026-12-03T14:00:00Z', {
  status: 'CLOSED', origin: 'STOCK_ALERT', bloodType: 'B_POS', pointId: POINT_SECOND_PAGE.id, audience: counted(57, '2026-12-03T14:00:00Z'), launchedAt: '2026-12-03T15:00:00Z',
  closedAt: '2026-12-17T15:00:05Z', closeReason: 'EXPIRED', version: 4,
});
export const CAMPAIGN_CLOSED_MANUAL = campaign(9, '2026-12-01T14:00:00Z', {
  status: 'CLOSED', bloodType: 'A_NEG', durationDays: 21, audience: counted(31, '2026-12-01T14:00:00Z'), launchedAt: '2026-12-01T15:00:00Z', closedAt: '2026-12-10T12:00:00Z',
  closeReason: 'MANUAL', version: 4,
});

/** One campaign of every status, origin and close reason, the newest first. */
export const CAMPAIGNS: readonly Campaign[] = [
  CAMPAIGN_DRAFT, CAMPAIGN_READY, CAMPAIGN_READY_EMPTY, CAMPAIGN_READY_DEMO, CAMPAIGN_ACTIVE, CAMPAIGN_CLOSED_NO_RECIPIENTS, CAMPAIGN_CANCELLED, CAMPAIGN_CLOSED_EXPIRED,
  CAMPAIGN_CLOSED_MANUAL,
];

const exact = (value: number): Total => ({ value, masked: false });
const MASKED: Total = { value: null, masked: true };

/** What recruitment reads of the active campaign: exact numbers. */
export const CAMPAIGN_RESULTS: CampaignResults = {
  campaignId: CAMPAIGN_ACTIVE.id,
  status: 'ACTIVE',
  recipients: exact(86),
  pending: exact(20),
  invited: exact(64),
  notSent: exact(2),
  appointments: exact(12),
  donations: exact(3),
  updatedAt: '2026-12-24T14:58:00Z',
};

/** What the auditor reads of a closed one: a total between 1 and 4 comes masked. */
export const CAMPAIGN_RESULTS_MASKED: CampaignResults = {
  campaignId: CAMPAIGN_CLOSED_MANUAL.id,
  status: 'CLOSED',
  recipients: exact(31),
  pending: exact(0),
  invited: exact(28),
  notSent: MASKED,
  appointments: exact(9),
  donations: MASKED,
  updatedAt: '2026-12-10T12:00:00Z',
};

const BASE = '/api/v1/campaigns';
const problem = (status: number, code: string, title: string, detail: string, path: string, extra: Partial<CampaignProblem> = {}): CampaignProblem => ({
  type: `https://yawar.ec/problems/${code}`,
  title,
  status,
  detail,
  instance: BASE + path,
  ...extra,
});
const ONE = `/${CAMPAIGN_READY.id}`;
/** Problem bodies of the service, with its words (the examples of the contract and the answers of the backend). */
export const CAMPAIGN_PROBLEMS = {
  invalidRequest: problem(400, 'invalid-request', 'Datos no válidos', 'Revisa los datos enviados.', '', { fields: ['durationDays'] }),
  keyRequired: problem(400, 'idempotency-key-required', 'Falta Idempotency-Key', 'Envía en Idempotency-Key una clave única para esta solicitud.', ''),
  keyInvalid: problem(400, 'idempotency-key-invalid', 'Idempotency-Key no válida', 'La clave debe tener de 8 a 64 letras, dígitos o los signos . _ : -', ''),
  notFound: problem(404, 'campaign-not-found', 'Campaña no encontrada', 'No encontramos esa campaña.', '/x'),
  alreadyOpen: problem(409, 'campaign-already-open', 'Ya hay una campaña abierta', 'Ya existe una campaña abierta para ese tipo de sangre y ese punto.', '', { campaignId: CAMPAIGN_READY.id }),
  transition: problem(409, 'invalid-campaign-transition', 'Cambio de estado no permitido', 'La campaña no puede pasar de CLOSED a CANCELLED.', `/${CAMPAIGN_CLOSED_MANUAL.id}/cancel`, {
    from: 'CLOSED',
    to: 'CANCELLED',
  }),
  withoutRecipients: problem(409, 'campaign-without-recipients', 'Campaña sin destinatarios', 'Por ahora no hay donantes a quienes invitar con esta campaña.', `/${CAMPAIGN_READY_EMPTY.id}/launch`),
  concurrent: problem(409, 'concurrent-change', 'Cambio simultáneo', 'Los datos cambiaban al mismo tiempo y no se guardó nada. Repite la operación.', ONE),
  stale: problem(412, 'stale-campaign', 'La campaña cambió', 'La campaña cambió mientras la veías. Vuelve a cargarla e intenta de nuevo.', `${ONE}/launch`),
  keyReused: problem(422, 'idempotency-key-reused', 'Clave de idempotencia ya usada', 'Esa clave ya se usó para una solicitud con otros datos.', ''),
  ifMatch: problem(428, 'if-match-required', 'Falta If-Match', 'Envía en If-Match la versión que estás editando.', ONE),
  unavailable: problem(503, 'campaigns-unavailable', 'Servicio no disponible', 'No pudimos consultar las campañas. Intenta de nuevo en unos segundos.', ''),
} as const satisfies Record<string, CampaignProblem>;
