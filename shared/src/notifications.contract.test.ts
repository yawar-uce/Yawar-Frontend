import { describe, expect, it } from 'vitest';
import {
  CHANNELS, CONTACT_STATUSES, DELIVERY_CHANNELS, DELIVERY_STATUSES, NOTIFICATION_KINDS, NOTIFICATION_PAGE_MAX, NOTIFICATION_PAGE_SIZE, NOTIFICATION_PAGE_SIZE_MAX, REACHABILITIES,
  type ContactRequest, type ContactRequestPage, type Delivery, type Notification, type NotificationConsents, type NotificationSettings, type ReminderAppointment, type TelegramLink,
  type TelegramSettings, type UnreadCount, UNSUBSCRIBE_CODE_MAX,
} from './notifications';
import { canAskForContact, DELIVERY_ROLES } from './notificationsAccess';
import { ROLES } from './roles';
import { readContract } from './testing/contractDocument';
import { CONTACT_REQUEST, DELIVERIES, DONOR_MESSAGES, HOSPITAL_MESSAGES, NOTIFICATION_PROBLEMS, SETTINGS_EMAIL, SETTINGS_TELEGRAM, STAFF_MESSAGES, TELEGRAM_LINK, UNSUBSCRIBE_CODE } from './testing/notificationsFixtures';
import { assertSupportedDocument, validateAgainstSchema, type OpenApiParameter } from './testing/openapiSchema';
import { problemTextErrors } from './testing/problemTexts';
import { tracePageOf } from './testing/traceabilityFixtures';

// Contract test of the messages against contracts/ms-notifications.openapi.yaml, a byte-equal copy of the backend's file.
const spec = readContract('ms-notifications');
const { info, components } = spec as unknown as { info: { description: string }; components: { parameters: Record<string, OpenApiParameter> } };
const schemas = spec.components!.schemas!;
const BASE = '/api/v1/notifications';
const operations = Object.entries(spec.paths!).flatMap(([path, methods]) => Object.entries(methods).map(([method, operation]) => ({ call: `${method} ${path.replace(BASE, '')}`, operation })));
const named = (id: string) => operations.find(({ operation }) => operation.operationId === id)!.operation;
const parametersOf = (id: string) => (named(id).parameters ?? []).map((entry) => ('$ref' in entry ? components.parameters[String(entry.$ref).split('/').pop()!].name : entry.name));

const MODELED = {
  Notification: { id: true, kind: true, title: true, body: true, link: true, createdAt: true, readAt: true } satisfies Record<keyof Notification, true>,
  UnreadCount: { unread: true } satisfies Record<keyof UnreadCount, true>,
  Settings: {
    donorId: true, channel: true, effectiveChannel: true, email: true, telegram: true, consents: true, eligible: true, campaignInvitations: true, appointments: true, version: true,
  } satisfies Record<keyof NotificationSettings, true>,
  TelegramSettings: { available: true, linked: true, chatId: true, linkedAt: true } satisfies Record<keyof TelegramSettings, true>,
  Consents: { dataProcessing: true, communications: true } satisfies Record<keyof NotificationConsents, true>,
  ReminderAppointment: { appointmentId: true, date: true, startsAt: true, pointName: true, pointAddress: true, reminderAt: true } satisfies Record<keyof ReminderAppointment, true>,
  TelegramLink: { url: true, expiresAt: true } satisfies Record<keyof TelegramLink, true>,
  Delivery: {
    id: true, notificationId: true, donorId: true, kind: true, channel: true, status: true, attempts: true, errorCode: true, createdAt: true, nextAttemptAt: true, sentAt: true,
  } satisfies Record<keyof Delivery, true>,
  ContactRequest: { id: true, donorId: true, requestedBy: true, requestedAt: true, status: true } satisfies Record<keyof ContactRequest, true>,
  ContactRequestPage: { donorId: true, reachability: true, items: true, page: true, size: true, totalItems: true, totalPages: true } satisfies Record<keyof ContactRequestPage, true>,
};

describe('the ms-notifications snapshot', () => {
  it('uses only keywords the validator implements', () => {
    expect(() => assertSupportedDocument(spec)).not.toThrow();
  });

  it('documents exactly the operations the client calls', () => {
    expect(operations.map(({ call }) => call).sort()).toEqual(
      [
        'get ', 'get /unread-count', 'post /{id}/read', 'post /read-all', 'get /settings', 'put /settings', 'post /telegram-links', 'delete /telegram-link', 'get /deliveries',
        'post /contact-requests', 'get /contact-requests', 'post /campaigns/unsubscribe',
      ].sort(),
    );
  });

  it('takes the parameters and the headers the client sends', () => {
    expect(parametersOf('listNotifications')).toEqual(['unread', 'page', 'size']);
    expect(parametersOf('listDeliveries')).toEqual(['status', 'channel', 'donorId', 'from', 'to', 'page', 'size']);
    expect(parametersOf('listContactRequests')).toEqual(['donorId', 'page', 'size']);
    expect(parametersOf('updateSettings')).toEqual(['If-Match']);
    expect(parametersOf('createContactRequest')).toEqual(['Idempotency-Key']);
    expect(Object.keys(schemas.UpdateSettings.properties!)).toEqual(['channel', 'campaignInvitations']);
    // No reason and no free text can travel to a donor.
    expect(Object.keys(schemas.CreateContactRequest.properties!)).toEqual(['donorId']);
  });

  it('says which rule the dates broke in the code of a problem, and nothing else in it', () => {
    expect(schemas.Problem.properties!.code.description).toContain('date-range-inverted');
  });

  it('answers the statuses the client handles, so a new one is noticed', () => {
    const statuses = Object.fromEntries(operations.map(({ operation }) => [operation.operationId, Object.keys(operation.responses ?? {}).join()]));
    expect(statuses).toEqual({
      listNotifications: '200,400,401,403', countUnread: '200,401,403', markRead: '204,400,401,403,404', markAllRead: '204,401,403', getSettings: '200,401,403,409',
      updateSettings: '200,400,401,403,409,412,428', createTelegramLink: '201,401,403,409,429', deleteTelegramLink: '204,401,403,409', listDeliveries: '200,400,401,403',
      createContactRequest: '201,400,401,403,404,409,422', listContactRequests: '200,400,401,403', unsubscribeFromCampaigns: '204,400,429',
    });
  });

  it('gives each operation to the roles of the client', () => {
    const row = (operation: string) => info.description.split('\n').find((line) => line.startsWith('|') && line.includes(`${operation}\``))!.split('|')[2].trim();
    expect(row('/unread-count')).toBe('donor, recruitment, logistics, hospital, administrator, auditor');
    expect(row('/settings')).toBe('donor');
    expect(row('/deliveries')).toBe([...DELIVERY_ROLES].join(', '));
    expect(row('/contact-requests')).toBe(ROLES.filter((role) => canAskForContact([role])).join(', '));
    expect(row('/campaigns/unsubscribe')).toBe('none: public, limited by address');
  });

  it('declares exactly the members the client models', () => {
    for (const [name, members] of Object.entries(MODELED)) {
      expect(Object.keys(schemas[name].properties!).sort(), name).toEqual(Object.keys(members).sort());
    }
  });

  it('brings the campaign invitations as they were agreed: always in the settings, optional in their change, and a public unsubscribe', () => {
    expect(schemas.Settings.required).toContain('campaignInvitations');
    expect(schemas.UpdateSettings.required).toEqual(['channel']);
    for (const body of [{ channel: 'EMAIL' }, { channel: 'EMAIL', campaignInvitations: false }]) expect(validateAgainstSchema(spec, 'UpdateSettings', body)).toEqual([]);

    expect(named('unsubscribeFromCampaigns')).toMatchObject({ security: [] });
    expect(schemas.Unsubscribe).toMatchObject({ required: ['code'], properties: { code: { minLength: 1, maxLength: UNSUBSCRIBE_CODE_MAX } } });
    expect(validateAgainstSchema(spec, 'Unsubscribe', { code: UNSUBSCRIBE_CODE })).toEqual([]);
  });

  it('has the words of the limit of the unsubscribe among the ones the services answer', () => {
    const { responses } = named('unsubscribeFromCampaigns') as unknown as { responses: Record<string, { content: Record<string, { example: unknown }> }> };
    expect(problemTextErrors('ms-notifications', responses['429'].content['application/problem+json'].example)).toEqual([]);
  });

  it('lists the values the client exports', () => {
    expect(schemas.NotificationKind.enum).toEqual([...NOTIFICATION_KINDS]);
    expect(schemas.Channel.enum).toEqual([...CHANNELS]);
    expect(schemas.DeliveryChannel.enum).toEqual([...DELIVERY_CHANNELS]);
    expect(schemas.DeliveryStatus.enum).toEqual([...DELIVERY_STATUSES]);
    expect(schemas.ContactRequest.properties!.status.enum).toEqual([...CONTACT_STATUSES]);
    expect(schemas.ContactRequestPage.properties!.reachability.enum).toEqual([...REACHABILITIES]);
    expect(components.parameters.page.schema).toMatchObject({ maximum: NOTIFICATION_PAGE_MAX });
    expect(components.parameters.size.schema).toMatchObject({ maximum: NOTIFICATION_PAGE_SIZE_MAX, default: NOTIFICATION_PAGE_SIZE });
  });
});

describe('the fixtures', () => {
  it('are bodies of the contract', () => {
    const errors = [
      ...[DONOR_MESSAGES, HOSPITAL_MESSAGES, STAFF_MESSAGES].flatMap((items) => validateAgainstSchema(spec, 'NotificationPage', tracePageOf(items))),
      ...[SETTINGS_EMAIL, SETTINGS_TELEGRAM].flatMap((settings) => validateAgainstSchema(spec, 'Settings', settings)),
      ...validateAgainstSchema(spec, 'TelegramLink', TELEGRAM_LINK),
      ...validateAgainstSchema(spec, 'DeliveryPage', tracePageOf(DELIVERIES)),
      ...validateAgainstSchema(spec, 'ContactRequest', CONTACT_REQUEST),
    ];
    expect(errors).toEqual([]);
  });

  it('are problems of the contract, with the words the service answers', () => {
    for (const problem of Object.values(NOTIFICATION_PROBLEMS)) {
      expect(validateAgainstSchema(spec, 'Problem', problem), problem.type).toEqual([]);
      expect(problemTextErrors('ms-notifications', problem), problem.type).toEqual([]);
      expect(info.description).toContain(`\`${problem.type.split('/').pop()}\``);
    }
  });
});
