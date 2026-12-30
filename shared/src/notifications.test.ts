import { describe, expect, it, vi } from 'vitest';
import { createApiClient } from './api';
import {
  createContactRequest, createTelegramLink, deleteTelegramLink, getSettings, getUnreadCount, listContactRequests, listDeliveries, listNotifications, markAllRead, markRead, unsubscribeFromCampaigns, updateSettings,
} from './notifications';
import { canAskForContact, DELIVERY_ROLES } from './notificationsAccess';
import { ROLES } from './roles';
import { DONOR_ID } from './testing/traceabilityFixtures';
import { SETTINGS_EMAIL } from './testing/notificationsFixtures';

function clientOf(answer: () => Response = () => Response.json({})) {
  const calls: Array<{ call: string; body?: unknown; ifMatch: string | null; key: string | null }> = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    calls.push({
      call: `${init?.method} ${String(input).replace('http://gateway/api/v1/notifications', '')}`,
      ...(typeof init?.body === 'string' && { body: JSON.parse(init.body) as unknown }),
      ifMatch: headers.get('If-Match'),
      key: headers.get('Idempotency-Key'),
    });
    return answer();
  });
  return { api: createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch }), calls };
}
const noContent = () => new Response(null, { status: 204 });
const KEY = 'e1000001-0000-4000-8000-000000000001';

describe('the inbox', () => {
  it('asks for a page of 20, or only for the unread ones', async () => {
    const { api, calls } = clientOf();
    await listNotifications(api);
    await listNotifications(api, { unread: true, page: 2, size: 5 });
    expect(calls.map(({ call }) => call)).toEqual(['GET ?page=0&size=20', 'GET ?unread=true&page=2&size=5']);
  });

  it.each([{ page: -1 }, { page: 0.5 }, { page: 10_001 }, { size: 0 }, { size: 51 }])('refuses %o before anything leaves the device', (page) => {
    const { api, calls } = clientOf();
    expect(() => listNotifications(api, page)).toThrow(RangeError);
    expect(() => listDeliveries(api, page)).toThrow(RangeError);
    expect(calls).toEqual([]);
  });

  it('counts the unread, marks one and marks all, without a body', async () => {
    const { api, calls } = clientOf(noContent);
    await getUnreadCount(api);
    await markRead(api, 'a/b');
    await markAllRead(api);
    expect(calls.map(({ call }) => call)).toEqual(['GET /unread-count', 'POST /a%2Fb/read', 'POST /read-all']);
    expect(calls.every((call) => !('body' in call))).toBe(true);
  });

  it('refuses to mark a message without an id, which would be another address', () => {
    expect(() => markRead(clientOf().api, '')).toThrow(RangeError);
  });
});

describe('the settings of the donor', () => {
  it('reads them, and changes the channel with the ETag of the read', async () => {
    const { api, calls } = clientOf(() => Response.json(SETTINGS_EMAIL, { headers: { ETag: '"4"' } }));
    const read = await getSettings(api);
    await updateSettings(api, 'TELEGRAM', read);
    expect(calls).toEqual([
      { call: 'GET /settings', ifMatch: null, key: null },
      { call: 'PUT /settings', body: { channel: 'TELEGRAM' }, ifMatch: '"4"', key: null },
    ]);
  });

  it('builds the ETag from the version when the browser may not read the header', async () => {
    const { api, calls } = clientOf();
    await updateSettings(api, 'EMAIL', { data: SETTINGS_EMAIL });
    expect(calls[0].ifMatch).toBe('"4"');
  });

  it('turns the campaign invitations off with the channel it read, and leaves them out when only the channel changes', async () => {
    const { api, calls } = clientOf(() => Response.json(SETTINGS_EMAIL, { headers: { ETag: '"4"' } }));
    const read = await getSettings(api);
    await updateSettings(api, read.data.channel, read, { campaignInvitations: false });
    await updateSettings(api, read.data.channel, read, { campaignInvitations: true });
    await updateSettings(api, 'TELEGRAM', read);
    expect(calls.slice(1)).toEqual([
      { call: 'PUT /settings', body: { channel: 'EMAIL', campaignInvitations: false }, ifMatch: '"4"', key: null },
      { call: 'PUT /settings', body: { channel: 'EMAIL', campaignInvitations: true }, ifMatch: '"4"', key: null },
      { call: 'PUT /settings', body: { channel: 'TELEGRAM' }, ifMatch: '"4"', key: null },
    ]);
  });

  it('asks for a link to Telegram and disconnects it', async () => {
    const { api, calls } = clientOf(noContent);
    await createTelegramLink(api);
    await deleteTelegramLink(api);
    expect(calls.map(({ call }) => call)).toEqual(['POST /telegram-links', 'DELETE /telegram-link']);
  });
});

describe('the public unsubscribe from the campaign invitations', () => {
  it('sends the code of the link and nothing else', async () => {
    const { api, calls } = clientOf(noContent);
    await unsubscribeFromCampaigns(api, 'b3B0LW91dA');
    expect(calls).toEqual([{ call: 'POST /campaigns/unsubscribe', body: { code: 'b3B0LW91dA' }, ifMatch: null, key: null }]);
  });

  it.each([[''], ['x'.repeat(201)]])('refuses a code the service would refuse, without asking (%#)', (code) => {
    const { api, calls } = clientOf(noContent);
    expect(() => unsubscribeFromCampaigns(api, code)).toThrow(RangeError);
    expect(calls).toEqual([]);
  });
});

describe('the delivery log', () => {
  it('sends only the filters that are set', async () => {
    const { api, calls } = clientOf();
    await listDeliveries(api, { status: 'FAILED', channel: 'TELEGRAM', from: '2026-12-01', to: '2026-12-23', page: 1 });
    await listDeliveries(api);
    expect(calls.map(({ call }) => call)).toEqual(['GET /deliveries?status=FAILED&channel=TELEGRAM&from=2026-12-01&to=2026-12-23&page=1&size=20', 'GET /deliveries?page=0&size=20']);
  });
});

describe('the request to contact the blood bank', () => {
  it('sends only the donor, with the key of the intent', async () => {
    const { api, calls } = clientOf();
    await createContactRequest(api, DONOR_ID, KEY);
    expect(calls).toEqual([{ call: 'POST /contact-requests', body: { donorId: DONOR_ID }, ifMatch: null, key: KEY }]);
  });

  it('refuses a key the service would refuse', () => {
    const { api, calls } = clientOf();
    expect(() => createContactRequest(api, DONOR_ID, 'short')).toThrow(RangeError);
    expect(calls).toEqual([]);
  });

  it('reads the latest requests made to a donor', async () => {
    const { api, calls } = clientOf();
    await listContactRequests(api, DONOR_ID);
    expect(calls[0].call).toBe(`GET /contact-requests?donorId=${DONOR_ID}&page=0&size=20`);
  });
});

describe('roles', () => {
  it('gives the delivery log to administrator and auditor, and the contact request to the administrator only', () => {
    expect(DELIVERY_ROLES).toEqual(['administrator', 'auditor']);
    expect(ROLES.filter((role) => canAskForContact([role]))).toEqual(['administrator']);
  });
});
