import { describe, expect, it } from 'vitest';
import {
  AUDIENCE_STATUSES, CAMPAIGN_BLOOD_TYPES, CAMPAIGN_DAYS_DEFAULT, CAMPAIGN_DAYS_MAX, CAMPAIGN_DAYS_MIN, CAMPAIGN_ORIGINS, CAMPAIGN_PAGE_MAX, CAMPAIGN_PAGE_SIZE, CAMPAIGN_PAGE_SIZE_MAX, CAMPAIGN_STATUSES, CLOSE_REASONS,
  type Audience, type Campaign, type CampaignDraft, type CampaignResults, type Template, type Total,
} from './campaigns';
import { CAMPAIGN_READ_ROLES, CAMPAIGN_WRITE_ROLES } from './campaignsAccess';
import { readContract } from './testing/contractDocument';
import { assertSupportedDocument, type OpenApiParameter } from './testing/openapiSchema';
import type { Page } from './traceability';

// Contract test of the campaigns against contracts/ms-campaigns.openapi.yaml, a byte-equal copy of the backend's
// docs/openapi/ms-campaigns.yaml: the lists, the roles and the types of the client must say what it says.
const spec = readContract('ms-campaigns');
const { info, components } = spec as unknown as { info: { description: string }; components: { parameters: Record<string, OpenApiParameter> } };
const schemas = spec.components!.schemas!;
const BASE = '/api/v1/campaigns';
const operations = Object.entries(spec.paths!).flatMap(([path, methods]) => Object.entries(methods).map(([method, operation]) => ({ call: `${method} ${path.replace(BASE, '')}`, operation })));
const named = (id: string) => operations.find(({ operation }) => operation.operationId === id)!.operation;
/** The names of the parameters of an operation, the shared ones included. */
const parametersOf = (id: string) => (named(id).parameters ?? []).map((entry) => ('$ref' in entry ? components.parameters[String(entry.$ref).split('/').pop()!].name : entry.name));
/** The roles the table of the description gives to the row that names `operation`. */
const rolesOf = (operation: string) =>
  info.description.split('\n').find((line) => line.startsWith('|') && line.includes(operation))!.split('|')[2].split(',').map((role) => role.trim());

/** Every member of the types of the client, as the compiler sees them. */
const MODELED = {
  Campaign: {
    id: true, status: true, origin: true, demo: true, bloodType: true, pointId: true, templateId: true, templateVersion: true, durationDays: true, forecastWeek: true, audience: true, createdAt: true,
    launchedAt: true, closesAt: true, closedAt: true, closeReason: true, cancelledAt: true, version: true,
  } satisfies Record<keyof Campaign, true>,
  Audience: { status: true, total: true, countedAt: true } satisfies Record<keyof Audience, true>,
  CampaignPage: { items: true, page: true, size: true, totalItems: true, totalPages: true } satisfies Record<keyof Page<Campaign>, true>,
  CreateCampaign: { bloodType: true, pointId: true, templateId: true, durationDays: true } satisfies Record<keyof CampaignDraft, true>,
  UpdateCampaign: { bloodType: true, pointId: true, templateId: true, durationDays: true } satisfies Record<keyof CampaignDraft, true>,
  Template: { id: true, version: true, name: true, subject: true, body: true } satisfies Record<keyof Template, true>,
  Total: { value: true, masked: true } satisfies Record<keyof Total, true>,
  CampaignResults: {
    campaignId: true, status: true, recipients: true, pending: true, invited: true, notSent: true, appointments: true, donations: true, updatedAt: true,
  } satisfies Record<keyof CampaignResults, true>,
};

describe('the ms-campaigns snapshot', () => {
  it('uses only keywords the validator implements', () => {
    expect(() => assertSupportedDocument(spec)).not.toThrow();
  });

  it('documents exactly the ten operations the client calls', () => {
    expect(operations.map(({ call, operation }) => `${call} ${operation.operationId}`).sort()).toEqual(
      [
        'get  listCampaigns', 'post  createCampaign', 'get /templates listTemplates', 'get /{id} getCampaign', 'put /{id} updateCampaign', 'post /{id}/audience countAudience',
        'post /{id}/launch launchCampaign', 'post /{id}/cancel cancelCampaign', 'post /{id}/close closeCampaign', 'get /{id}/results getCampaignResults',
      ].sort(),
    );
  });

  it('takes the parameters and the headers the client sends', () => {
    expect(parametersOf('listCampaigns')).toEqual(['status', 'bloodType', 'pointId', 'page', 'size']);
    expect(parametersOf('createCampaign')).toEqual(['Idempotency-Key']);
    expect(parametersOf('countAudience')).toEqual(['id']);
    for (const write of ['updateCampaign', 'launchCampaign', 'cancelCampaign', 'closeCampaign']) expect(parametersOf(write), write).toEqual(['id', 'If-Match']);
    expect(components.parameters.ifMatch.required).toBe(true);
    expect(components.parameters.idempotencyKey).toMatchObject({ required: true, schema: { pattern: '^[A-Za-z0-9._:-]{8,64}$' } });
  });

  it('has no member for a free text nor for a person in what staff sends', () => {
    for (const body of ['CreateCampaign', 'UpdateCampaign']) expect(Object.keys(schemas[body].properties!), body).toEqual(['bloodType', 'pointId', 'templateId', 'durationDays']);
    for (const write of ['countAudience', 'launchCampaign', 'cancelCampaign', 'closeCampaign']) expect(named(write).requestBody, write).toBeUndefined();
  });

  it('answers the statuses the client handles, so a new one is noticed', () => {
    const statuses = Object.fromEntries(operations.map(({ operation }) => [operation.operationId, Object.keys(operation.responses ?? {}).join()]));
    expect(statuses).toEqual({
      listCampaigns: '200,400,401,403,503', createCampaign: '201,400,401,403,409,422,503', listTemplates: '200,401,403', getCampaign: '200,400,401,403,404,503',
      updateCampaign: '200,400,401,403,404,409,412,428,503', countAudience: '202,400,401,403,404,409,503', launchCampaign: '202,400,401,403,404,409,412,428,503',
      cancelCampaign: '200,400,401,403,404,409,412,428,503', closeCampaign: '200,400,401,403,404,409,412,428,503', getCampaignResults: '200,400,401,403,404,503',
    });
  });

  it('gives each operation to the roles of the client', () => {
    for (const read of ['`GET /api/v1/campaigns`', '`GET /api/v1/campaigns/templates`', '`GET /api/v1/campaigns/{id}/results`']) expect(rolesOf(read), read).toEqual([...CAMPAIGN_READ_ROLES]);
    for (const write of ['`POST /api/v1/campaigns`', '`POST /api/v1/campaigns/{id}/audience`', '`POST /api/v1/campaigns/{id}/launch`']) expect(rolesOf(write), write).toEqual([...CAMPAIGN_WRITE_ROLES]);
  });

  it('declares exactly the members the client models', () => {
    for (const [name, members] of Object.entries(MODELED)) expect(Object.keys(schemas[name].properties!).sort(), name).toEqual(Object.keys(members).sort());
  });

  it('lists the values the client exports', () => {
    expect(schemas.CampaignStatus.enum).toEqual([...CAMPAIGN_STATUSES]);
    expect(schemas.CampaignOrigin.enum).toEqual([...CAMPAIGN_ORIGINS]);
    expect(schemas.AudienceStatus.enum).toEqual([...AUDIENCE_STATUSES]);
    expect(schemas.BloodType.enum).toEqual([...CAMPAIGN_BLOOD_TYPES]);
    expect(schemas.Campaign.properties!.closeReason.enum).toEqual([...CLOSE_REASONS, null]);
  });

  it('bounds the days a campaign stays open as the client does', () => {
    const bounds = { minimum: CAMPAIGN_DAYS_MIN, maximum: CAMPAIGN_DAYS_MAX };
    expect(schemas.Campaign.properties!.durationDays).toMatchObject(bounds);
    expect(schemas.Campaign.required).toContain('durationDays');
    expect(schemas.CreateCampaign.properties!.durationDays).toMatchObject({ ...bounds, default: CAMPAIGN_DAYS_DEFAULT });
    expect(schemas.UpdateCampaign.properties!.durationDays).toMatchObject(bounds);
    // Optional in both bodies: absent, 14 on a create and no change on an update.
    for (const body of ['CreateCampaign', 'UpdateCampaign']) expect(schemas[body].required, body).toEqual(['bloodType', 'templateId']);
  });

  it('says the week of a forecast as a local date, or null', () => {
    expect(schemas.Campaign.properties!.forecastWeek).toMatchObject({ type: ['string', 'null'], format: 'date' });
  });

  it('bounds the pages as the client does', () => {
    expect(components.parameters.page.schema).toMatchObject({ minimum: 0, maximum: CAMPAIGN_PAGE_MAX, default: 0 });
    expect(components.parameters.size.schema).toMatchObject({ minimum: 1, maximum: CAMPAIGN_PAGE_SIZE_MAX, default: CAMPAIGN_PAGE_SIZE });
  });
});
