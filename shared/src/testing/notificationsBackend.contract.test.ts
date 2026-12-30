import { describe, expect, it } from 'vitest';
import { readContract } from './contractDocument';
import { createNotificationsBackend, createNotificationsService, type NotificationCall, type NotificationData } from './notificationsBackend';
import { asInSnapshot, DONOR_MESSAGES, HOSPITAL_MESSAGES, SETTINGS_EMAIL, SETTINGS_TELEGRAM, UNSUBSCRIBE_CODE } from './notificationsFixtures';
import { validateAgainstSchema } from './openapiSchema';
import { problemTextErrors } from './problemTexts';
import { DONOR_ID, TRACE_REQUEST_ID } from './traceabilityFixtures';

// The simulated ms-notifications answers what the contract says: every body is checked against it.
const spec = readContract('ms-notifications');
const ROLES = ['donor', 'recruitment', 'logistics', 'hospital', 'administrator', 'auditor'];

function open(role: string, data?: NotificationData) {
  const service = createNotificationsService(data);
  const call = (method: string, path: string, more: Partial<NotificationCall> = {}, as = role) => {
    const url = new URL(`http://gateway/api/v1/notifications${path}`);
    const answer = service.handle({ method, path: url.pathname, query: url.searchParams, ...more }, [as]);
    if (answer.body !== undefined) {
      expect(answer.schema, `${method} ${path}`).toBeDefined();
      expect(validateAgainstSchema(spec, answer.schema!, asInSnapshot(answer.schema!, answer.body)), `${method} ${path}`).toEqual([]);
      if (answer.schema === 'Problem') expect(problemTextErrors('ms-notifications', answer.body)).toEqual([]);
    }
    return answer;
  };
  return { service, call };
}
const codeOf = ({ body }: { body?: unknown }) => (body as { type: string }).type.split('/').pop();
const items = ({ body }: { body?: unknown }) => (body as { items: Array<{ id: string; readAt: string | null }> }).items;

describe('the simulated ms-notifications', () => {
  it('gives each operation to its roles', () => {
    const allowed = (method: string, path: string) => ROLES.filter((role) => open(role).call(method, path).status !== 403);
    for (const path of ['', '/unread-count']) expect(allowed('GET', path)).toEqual(ROLES);
    for (const [method, path] of [['GET', '/settings'], ['PUT', '/settings'], ['POST', '/telegram-links'], ['DELETE', '/telegram-link']]) expect(allowed(method, path)).toEqual(['donor']);
    expect(allowed('GET', '/deliveries')).toEqual(['administrator', 'auditor']);
    expect(allowed('GET', `/contact-requests?donorId=${DONOR_ID}`)).toEqual(['administrator']);
    expect(allowed('POST', '/contact-requests')).toEqual(['administrator']);
  });

  it('gives the donor and the hospital their own messages, counts and marks them', () => {
    const { call } = open('donor');
    expect(items(call('GET', '')).map(({ id }) => id)).toEqual(DONOR_MESSAGES.map(({ id }) => id));
    expect(items(open('hospital').call('GET', ''))[0].id).toBe(HOSPITAL_MESSAGES[0].id);
    expect(call('GET', '/unread-count').body).toEqual({ unread: 3 });
    expect(call('POST', `/${DONOR_MESSAGES[0].id}/read`).status).toBe(204);
    expect(call('POST', `/${DONOR_MESSAGES[0].id}/read`).status).toBe(204);
    expect(call('GET', '/unread-count').body).toEqual({ unread: 2 });
    expect(items(call('GET', '?unread=true'))).toHaveLength(2);
    expect(codeOf(call('POST', `/${HOSPITAL_MESSAGES[0].id}/read`))).toBe('notification-not-found');
    expect(call('POST', '/read-all').status).toBe(204);
    expect(call('GET', '/unread-count').body).toEqual({ unread: 0 });
    expect(codeOf(call('GET', '?size=51'))).toBe('invalid-request');
  });

  it('puts a pushed message first, without reading', () => {
    const { service, call } = open('donor');
    service.push({ ...DONOR_MESSAGES[1], id: 'e1000099-0000-4000-8000-000000000099', createdAt: '2026-12-23T15:06:00Z', readAt: null });
    expect(items(call('GET', ''))[0].id).toMatch(/^e1000099/);
    expect(service.unread()).toBe(4);
  });

  it('changes the channel with If-Match and refuses an old or a missing one', () => {
    const { service, call } = open('donor', { settings: SETTINGS_TELEGRAM });
    const put = (channel: string, ifMatch: string | null) => call('PUT', '/settings', { body: { channel }, ifMatch });
    expect(call('GET', '/settings').headers).toEqual({ ETag: '"5"' });
    expect(codeOf(put('EMAIL', null))).toBe('if-match-required');
    expect(put('EMAIL', '"5"')).toMatchObject({ status: 200, body: { channel: 'EMAIL', effectiveChannel: 'EMAIL', version: 6 }, headers: { ETag: '"6"' } });
    expect(codeOf(put('TELEGRAM', '"5"'))).toBe('stale-settings');
    expect(put('PUSH', '"6"')).toMatchObject({ body: { channel: 'PUSH', effectiveChannel: 'EMAIL' } });
    service.touchSettings();
    expect(codeOf(put('EMAIL', '"7"'))).toBe('stale-settings');
  });

  it('links and unlinks Telegram', () => {
    const { service, call } = open('donor');
    expect(codeOf(call('PUT', '/settings', { body: { channel: 'TELEGRAM' }, ifMatch: '"4"' }))).toBe('telegram-not-linked');
    expect(call('POST', '/telegram-links')).toMatchObject({ status: 201, schema: 'TelegramLink' });
    expect(call('GET', '/settings').body).toMatchObject({ telegram: { linked: false } });
    service.linkTelegram();
    expect(call('GET', '/settings').body).toMatchObject({ channel: 'TELEGRAM', telegram: { linked: true }, version: 5 });
    expect(call('DELETE', '/telegram-link').status).toBe(204);
    expect(call('GET', '/settings').body).toMatchObject({ channel: 'EMAIL', telegram: { linked: false, chatId: null }, version: 6 });
    const noBot = open('donor', { settings: { ...SETTINGS_EMAIL, telegram: { available: false, linked: false } } });
    expect(codeOf(noBot.call('POST', '/telegram-links'))).toBe('telegram-not-available');
  });

  it('filters the deliveries by status, channel and local dates', () => {
    const { call } = open('auditor');
    const count = (query: string) => items(call('GET', `/deliveries${query}`)).length;
    expect([count(''), count('?status=FAILED'), count('?channel=EMAIL'), count('?status=SENT&channel=EMAIL'), count('?from=2026-12-22&to=2026-12-22')]).toEqual([4, 1, 2, 0, 1]);
    expect(call('GET', '/deliveries?from=2026-12-23&to=2026-12-22').body).toMatchObject({ type: 'https://yawar.ec/problems/invalid-request', code: 'date-range-inverted', fields: ['from', 'to'] });
  });

  it('asks a donor once per key, and says who cannot be reached', () => {
    const { call } = open('administrator');
    const ask = (donorId: string, idempotencyKey: string | null) => call('POST', '/contact-requests', { body: { donorId }, idempotencyKey });
    const list = () => call('GET', `/contact-requests?donorId=${DONOR_ID}`).body;
    expect(list()).toMatchObject({ reachability: 'REACHABLE', items: [] });
    expect(codeOf(ask(DONOR_ID, null))).toBe('idempotency-key-required');
    expect(codeOf(ask(DONOR_ID, 'x'))).toBe('idempotency-key-invalid');
    const first = ask(DONOR_ID, 'key-00001');
    expect(first).toMatchObject({ status: 201, body: { status: 'PENDING' } });
    expect(ask(DONOR_ID, 'key-00001').body).toEqual(first.body);
    expect(codeOf(ask(TRACE_REQUEST_ID, 'key-00001'))).toBe('idempotency-key-reused');
    // The message goes out in the background: the next read finds it sent.
    expect(list()).toMatchObject({ items: [{ status: 'SENT' }] });
    for (const [reachability, code] of [['UNREACHABLE', 'donor-not-reachable'], ['UNKNOWN', 'donor-not-found']] as const) {
      const other = open('administrator', { reachability });
      expect(codeOf(other.call('POST', '/contact-requests', { body: { donorId: DONOR_ID }, idempotencyKey: 'key-00002' }))).toBe(code);
      expect(other.call('GET', `/contact-requests?donorId=${DONOR_ID}`).body).toMatchObject({ reachability });
    }
    const inApp = open('administrator', { reachability: 'IN_APP_ONLY' });
    expect(inApp.call('POST', '/contact-requests', { body: { donorId: DONOR_ID }, idempotencyKey: 'key-00003' }).body).toMatchObject({ status: 'IN_APP_ONLY' });
  });

  it('is a fetch for the real client, and passes the other services on', async () => {
    const backend = createNotificationsBackend({ roles: ['donor'], next: async () => new Response('other'), intercept: ({ path }) => (path.endsWith('/read-all') ? new Response(null, { status: 503 }) : undefined) });
    expect(await (await backend.fetch('http://gateway/api/v1/notifications/unread-count')).json()).toEqual({ unread: 3 });
    expect((await backend.fetch('http://gateway/api/v1/notifications/read-all', { method: 'POST' })).status).toBe(503);
    expect(await (await backend.fetch('http://gateway/api/v1/donors/me')).text()).toBe('other');
    expect(backend.log()).toEqual(['GET /unread-count', 'POST /read-all']);
  });
});

// Agreed for YAW-410 of the backend and not in the snapshot yet (notifications.contract.test.ts): the bodies below are still
// checked against the snapshot, which allows a member it does not name.
describe('the simulated ms-notifications: the campaign invitations', () => {
  const fieldsOf = ({ body }: { body?: unknown }) => (body as { fields?: string[] }).fields;

  it('keeps them apart from the channel: on by default, changed only when the body says so', () => {
    const { call } = open('donor', { settings: SETTINGS_TELEGRAM });
    expect(call('GET', '/settings').body).toMatchObject({ campaignInvitations: true });

    const off = call('PUT', '/settings', { body: { channel: 'TELEGRAM', campaignInvitations: false }, ifMatch: '"5"' });
    expect(off.body).toMatchObject({ channel: 'TELEGRAM', campaignInvitations: false, version: 6 });
    // Absent: it does not change.
    expect(call('PUT', '/settings', { body: { channel: 'EMAIL' }, ifMatch: '"6"' }).body).toMatchObject({ channel: 'EMAIL', campaignInvitations: false, version: 7 });
    expect(call('PUT', '/settings', { body: { channel: 'EMAIL', campaignInvitations: true }, ifMatch: '"7"' }).body).toMatchObject({ campaignInvitations: true, version: 8 });
    const wrong = call('PUT', '/settings', { body: { channel: 'EMAIL', campaignInvitations: 'no' }, ifMatch: '"8"' });
    expect([wrong.status, codeOf(wrong), fieldsOf(wrong)]).toEqual([400, 'invalid-request', ['campaignInvitations']]);
  });

  it('answers 204 to an unsubscribe with any code, from anybody, and only the code of the donor turns the invitations off', () => {
    const { service, call } = open('donor');
    const unsubscribe = (body: unknown, roles: readonly string[] = []) =>
      service.handle({ method: 'POST', path: '/api/v1/notifications/campaigns/unsubscribe', query: new URLSearchParams(), body }, roles);

    for (const code of ['made-up', 'x'.repeat(200)]) expect(unsubscribe({ code })).toEqual({ status: 204 });
    expect(call('GET', '/settings').body).toMatchObject({ campaignInvitations: true, version: 4 });

    for (const role of ['hospital', 'donor']) expect(unsubscribe({ code: UNSUBSCRIBE_CODE }, [role]).status, role).toBe(204);
    expect(call('GET', '/settings').body).toMatchObject({ campaignInvitations: false, version: 5 });
    // Used already: the same answer, and nothing changes.
    expect(unsubscribe({ code: UNSUBSCRIBE_CODE })).toEqual({ status: 204 });
    expect(call('GET', '/settings').body).toMatchObject({ campaignInvitations: false, version: 5 });
  });

  it.each([[undefined], [{}], [{ code: '' }], [{ code: 7 }], [{ code: 'x'.repeat(201) }]])('refuses an unsubscribe without a usable code (%#)', (body) => {
    const { service } = open('donor');
    const answer = service.handle({ method: 'POST', path: '/api/v1/notifications/campaigns/unsubscribe', query: new URLSearchParams(), body }, []);

    expect([answer.status, answer.schema, codeOf(answer), fieldsOf(answer)]).toEqual([400, 'Problem', 'invalid-request', ['code']]);
    expect(problemTextErrors('ms-notifications', answer.body)).toEqual([]);
  });
});
