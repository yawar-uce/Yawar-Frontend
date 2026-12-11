import { describe, expect, it, vi } from 'vitest';
import { createApiClient } from './api';
import {
  APPOINTMENT_STATUSES,
  bookAppointment,
  cancelAppointment,
  CANCEL_REASONS,
  getAppointment,
  listMyAppointments,
  rescheduleAppointment,
} from './appointments';
import { appointmentFailure } from './appointmentFailure';
import { idempotencyKey } from './idempotencyKey';
import {
  APPOINTMENT_BOOKED,
  APPOINTMENT_MOVED,
  APPOINTMENTS_PAGE_FIRST,
  IDEMPOTENCY_KEY,
  PROBLEM_DONOR_NOT_READY,
  PROBLEM_SLOT_FULL,
  PROBLEM_STALE_APPOINTMENT,
} from './testing/bookingFixtures';

const SLOT = 'a1000000-0000-4000-8000-000000000001';
const OTHER_SLOT = 'a1000000-0000-4000-8000-000000000002';
const ID = APPOINTMENT_BOOKED.id;

type Reply = () => Response;

/** A client over a fake gateway: every request it sends is kept for the assertions. */
function clientWith(reply: Reply = () => Response.json(APPOINTMENT_BOOKED, { status: 201, headers: { ETag: '"0"' } })) {
  const fetchMock = vi.fn<typeof fetch>(async () => reply());
  const api = createApiClient({ baseUrl: 'http://gateway/', getToken: async () => 'jwt', fetch: fetchMock });
  const sent = (index = 0) => {
    const [url, init] = fetchMock.mock.calls[index];
    const headers = new Headers(init?.headers);
    return {
      url: String(url),
      method: init?.method,
      body: init?.body === undefined ? undefined : (JSON.parse(String(init.body)) as unknown),
      header: (name: string) => headers.get(name),
    };
  };
  return { api, fetchMock, sent };
}

const problem = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/problem+json', ...headers } });

describe('bookAppointment', () => {
  it('POSTs the slot with the Idempotency-Key, the token and a JSON body', async () => {
    const { api, sent } = clientWith();

    const result = await bookAppointment(api, SLOT, IDEMPOTENCY_KEY);

    expect(sent()).toMatchObject({ url: 'http://gateway/api/v1/appointments', method: 'POST', body: { slotId: SLOT } });
    expect(sent().header('Idempotency-Key')).toBe(IDEMPOTENCY_KEY);
    expect(sent().header('Authorization')).toBe('Bearer jwt');
    expect(sent().header('Content-Type')).toBe('application/json');
    expect(result).toMatchObject({ status: 201, etag: '"0"', data: { id: ID, status: 'BOOKED' } });
  });

  it('sends nothing but the slot in the body', async () => {
    const { api, sent } = clientWith();

    await bookAppointment(api, SLOT, IDEMPOTENCY_KEY);

    expect(Object.keys(sent().body as object)).toEqual(['slotId']);
  });

  it('sends the SAME key on every retry of one intent and a new one for another intent', async () => {
    const { api, sent, fetchMock } = clientWith();
    const intent = idempotencyKey();

    await bookAppointment(api, SLOT, intent);
    await bookAppointment(api, SLOT, intent);
    await bookAppointment(api, OTHER_SLOT, idempotencyKey());

    expect(sent(0).header('Idempotency-Key')).toBe(intent);
    expect(sent(1).header('Idempotency-Key')).toBe(intent);
    expect(sent(2).header('Idempotency-Key')).not.toBe(intent);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it.each(['', 'short', 'a'.repeat(65), 'has a space 1234', 'ñandú-12345678'])('refuses the key %j before any request leaves', (key) => {
    const { api, fetchMock } = clientWith();

    expect(() => bookAppointment(api, SLOT, key)).toThrow(RangeError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reads a refused key as a programming error, never as an answer that may have been lost', () => {
    const { api } = clientWith();
    let thrown: unknown;
    try {
      void bookAppointment(api, SLOT, 'short');
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(RangeError);
    expect(appointmentFailure(thrown)).toEqual({ kind: 'unknown', status: 0 });
  });

  it('turns a 409 slot-full into the typed failure', async () => {
    const { api } = clientWith(() => problem(409, PROBLEM_SLOT_FULL));

    const error = await bookAppointment(api, SLOT, IDEMPOTENCY_KEY).catch((failure: unknown) => failure);

    expect(appointmentFailure(error)).toEqual({ kind: 'slot-full' });
  });

  it('reads Retry-After of a 409 donor-not-ready', async () => {
    const { api } = clientWith(() => problem(409, PROBLEM_DONOR_NOT_READY, { 'Retry-After': '5' }));

    const error = await bookAppointment(api, SLOT, IDEMPOTENCY_KEY).catch((failure: unknown) => failure);

    expect(appointmentFailure(error)).toEqual({ kind: 'donor-not-ready', retryAfterSeconds: 5 });
  });

  it('is a network failure when nothing answers, and the same key can then be sent again', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce(Response.json(APPOINTMENT_BOOKED, { status: 201 }));
    const api = createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch: fetchMock });

    const lost = await bookAppointment(api, SLOT, IDEMPOTENCY_KEY).catch((failure: unknown) => failure);
    const retried = await bookAppointment(api, SLOT, IDEMPOTENCY_KEY);

    expect(appointmentFailure(lost)).toEqual({ kind: 'unreachable' });
    expect(retried.status).toBe(201);
    const keys = fetchMock.mock.calls.map(([, init]) => new Headers(init?.headers).get('Idempotency-Key'));
    expect(keys).toEqual([IDEMPOTENCY_KEY, IDEMPOTENCY_KEY]);
  });
});

describe('listMyAppointments', () => {
  it('asks for the first page of 20 by default, like the API', async () => {
    const { api, sent } = clientWith(() => Response.json(APPOINTMENTS_PAGE_FIRST));

    const result = await listMyAppointments(api);

    expect(sent()).toMatchObject({ url: 'http://gateway/api/v1/appointments/me?page=0&size=20', method: 'GET' });
    expect(result.data.items).toHaveLength(3);
  });

  it('passes page and size, and the age of cached data', async () => {
    const { api, sent } = clientWith(() => Response.json(APPOINTMENTS_PAGE_FIRST, { headers: { 'X-Data-Age': '12' } }));

    const result = await listMyAppointments(api, { page: 2, size: 50 });

    expect(sent().url).toBe('http://gateway/api/v1/appointments/me?page=2&size=50');
    expect(result.dataAgeSeconds).toBe(12);
  });

  it('keeps the etag of each item, the version to send in If-Match', async () => {
    const { api } = clientWith(() => Response.json(APPOINTMENTS_PAGE_FIRST));

    const { data } = await listMyAppointments(api);

    expect(data.items[0].etag).toBe('"0"');
  });
});

describe('getAppointment', () => {
  it('GETs one appointment and returns its ETag header', async () => {
    const { api, sent } = clientWith(() => Response.json(APPOINTMENT_BOOKED, { headers: { ETag: '"3"' } }));

    const result = await getAppointment(api, ID);

    expect(sent().url).toBe(`http://gateway/api/v1/appointments/${ID}`);
    expect(result.etag).toBe('"3"');
  });

  it('encodes the id so it cannot change the path', async () => {
    const { api, sent } = clientWith(() => Response.json(APPOINTMENT_BOOKED));

    await getAppointment(api, '../donors/me');

    expect(sent().url).toBe('http://gateway/api/v1/appointments/..%2Fdonors%2Fme');
  });
});

describe('rescheduleAppointment', () => {
  it('PUTs the new slot with the ETag, as it was read, in If-Match', async () => {
    const { api, sent } = clientWith(() => Response.json(APPOINTMENT_MOVED, { headers: { ETag: '"1"' } }));

    const result = await rescheduleAppointment(api, ID, OTHER_SLOT, '"0"');

    expect(sent()).toMatchObject({ url: `http://gateway/api/v1/appointments/${ID}`, method: 'PUT', body: { slotId: OTHER_SLOT } });
    expect(sent().header('If-Match')).toBe('"0"');
    expect(sent().header('Idempotency-Key')).toBeNull();
    expect(result).toMatchObject({ status: 200, etag: '"1"', data: { slotId: APPOINTMENT_MOVED.slotId } });
  });

  it('turns a 412 into stale-appointment', async () => {
    const { api } = clientWith(() => problem(412, PROBLEM_STALE_APPOINTMENT));

    const error = await rescheduleAppointment(api, ID, OTHER_SLOT, '"0"').catch((failure: unknown) => failure);

    expect(appointmentFailure(error)).toEqual({ kind: 'stale-appointment' });
  });
});

describe('cancelAppointment', () => {
  it('DELETEs the appointment without a body and takes 204 as done', async () => {
    const { api, sent } = clientWith(() => new Response(null, { status: 204 }));

    const result = await cancelAppointment(api, ID);

    expect(sent()).toMatchObject({ url: `http://gateway/api/v1/appointments/${ID}`, method: 'DELETE', body: undefined });
    expect(result.status).toBe(204);
    expect(result.data).toBeUndefined();
  });
});

describe('the enums', () => {
  it('lists the statuses and the cancel reasons of the API', () => {
    expect([...APPOINTMENT_STATUSES]).toEqual(['BOOKED', 'CANCELLED', 'COMPLETED', 'NO_SHOW']);
    expect([...CANCEL_REASONS]).toEqual(['DONOR', 'POINT_CLOSED', 'RESCHEDULED']);
  });
});
