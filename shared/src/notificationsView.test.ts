import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import { CHANNELS, DELIVERY_STATUSES, NOTIFICATION_KINDS } from './notifications';
import { canRepeat, notificationsFailure, notificationsFailureText } from './notificationsFailure';
import { badgeText, channelText, deliveryErrorText, deliveryStatusText, internalLink, kindText, unreadText } from './notificationsView';
import { NOTIFICATION_PROBLEMS as PROBLEMS } from './testing/notificationsFixtures';

const failed = (problem: { status: number }, retryAfter?: number) => notificationsFailure(new ApiError(problem.status, problem, retryAfter), { write: true });

describe('the count', () => {
  it('is said in words, singular and plural', () => {
    expect([0, 1, 3].map(unreadText)).toEqual(['Sin mensajes nuevos', '1 mensaje sin leer', '3 mensajes sin leer']);
  });

  it('is short on the bell', () => {
    expect([1, 99, 100].map(badgeText)).toEqual(['1', '99', '99+']);
  });
});

describe('internalLink', () => {
  it.each(['/donor/appointments', '/donor/points', '/staff/requests/7f0f6f5e-2c1b-4e0a-8d3b-5a4c3b2a1908', '/staff/inventory'])('follows %s', (link) => {
    expect(internalLink(link)).toBe(link);
  });

  it.each([null, undefined, '', '/', 'https://evil.example/donor/', '//evil.example/staff/', 'javascript:alert(1)', '/donor/../logout', '/staff\\evil', '/donorx/a', '/staff/ a'])('does not follow %s', (link) => {
    expect(internalLink(link)).toBeUndefined();
  });
});

describe('the words of the log', () => {
  it('has words for every value of the contract and shows an unknown one as it came', () => {
    for (const [list, text] of [[NOTIFICATION_KINDS, kindText], [CHANNELS, channelText], [DELIVERY_STATUSES, deliveryStatusText]] as const) {
      const words = list.map((value) => text(value));
      expect(new Set(words).size).toBe(words.length);
      for (const [index, word] of words.entries()) expect(word).not.toBe(list[index]);
      expect(text('NEW_VALUE')).toBe('NEW_VALUE');
      expect(text('toString')).toBe('toString');
    }
    expect(['TIMEOUT', 'UNAVAILABLE', 'RATE_LIMITED', 'BLOCKED', 'REJECTED', 'NO_ADDRESS', 'EXPIRED'].map(deliveryErrorText)).toEqual([
      'El canal tardó demasiado en responder',
      'El canal no estaba disponible',
      'El canal pidió esperar',
      'La persona bloqueó el bot',
      'El canal rechazó el mensaje',
      'No hay una dirección verificada',
      'La cita empezó antes de poder enviarlo',
    ]);
    expect(deliveryErrorText('X')).toBe('X');
  });

  it('names an invitation of a campaign as what it asks', () => {
    expect(kindText('CAMPAIGN_INVITATION')).toBe('Invitación a donar');
  });

  it('never names a disease or a result', () => {
    for (const kind of NOTIFICATION_KINDS) expect(kindText(kind)).not.toMatch(/enferm|result|positiv|reactiv|infec|diagn/i);
  });
});

describe('notificationsFailure', () => {
  it.each([
    [PROBLEMS.notFound, 'not-found'],
    [PROBLEMS.donorNotFound, 'not-found'],
    [PROBLEMS.siteMissing, 'rejected'],
    [PROBLEMS.siteInvalid, 'rejected'],
    [PROBLEMS.notLinked, 'rejected'],
    [PROBLEMS.noBot, 'rejected'],
    [PROBLEMS.notReachable, 'rejected'],
    [PROBLEMS.notReady, 'concurrent-change'],
  ])('shows the words of the service for %j', (problem, kind) => {
    const failure = failed(problem);
    expect(failure.kind).toBe(kind);
    expect(notificationsFailureText(failure)).toEqual({ title: problem.title, detail: problem.detail });
  });

  it('lets a donor who is not ready repeat', () => {
    expect(canRepeat(failed(PROBLEMS.notReady, 3))).toBe(true);
    expect(canRepeat(failed(PROBLEMS.notReachable))).toBe(false);
  });

  it('lets who asked too often repeat after the wait, and not who has no permission', () => {
    expect(canRepeat(failed({ status: 429 }, 42))).toBe(true);
    expect(canRepeat(failed({ status: 403 }))).toBe(false);
  });

  it('says that the old settings were read again', () => {
    const failure = failed(PROBLEMS.stale);
    expect(failure.kind).toBe('stale');
    expect(notificationsFailureText(failure)).toEqual({ title: 'Tus preferencias cambiaron, se recargaron.', detail: 'Revísalas y repite el cambio si aún lo quieres.' });
  });

  it('says how long to wait for another link to Telegram', () => {
    const failure = failed(PROBLEMS.linkLimit, 1200);
    expect(failure).toMatchObject({ kind: 'rate-limited', retryAfterSeconds: 1200 });
    expect(notificationsFailureText(failure)).toEqual({ title: 'Demasiados enlaces', detail: 'Pediste demasiados enlaces en la última hora. Espera un momento e inténtalo de nuevo.' });
  });

  it('reads a key that was refused as a bug, and a used one as already sent', () => {
    for (const problem of [PROBLEMS.keyRequired, PROBLEMS.keyInvalid, PROBLEMS.ifMatch]) expect(failed(problem).kind).toBe('client-bug');
    const reused = failed(PROBLEMS.keyReused);
    expect(reused.kind).toBe('already-sent');
    expect(notificationsFailureText(reused)).toEqual({ title: 'Esta solicitud ya fue enviada.', detail: 'Actualiza para ver su estado.' });
  });

  it('has words for an answer without any, and says that a lost write may have been saved', () => {
    expect(notificationsFailure(new Error('bug')).kind).toBe('client-bug');
    expect([0, 503, 504].map((status) => failed({ status }).kind)).toEqual(['unknown-outcome', 'unavailable', 'unknown-outcome']);
    expect(notificationsFailure(new ApiError(504)).kind).toBe('unavailable');
    expect(notificationsFailureText(failed({ status: 429 })).title).toBe('Demasiadas solicitudes en poco tiempo.');
    expect(notificationsFailureText(failed({ status: 404 })).title).toBe('No se pudo completar la acción.');
    expect(notificationsFailureText(failed({ status: 418 })).title).toBe('No se pudo completar la acción.');
  });

  it('leaves the answers of the gateway as they are everywhere', () => {
    expect([0, 401, 403, 429, 503].map((status) => notificationsFailure(new ApiError(status)).kind)).toEqual(['unreachable', 'session-expired', 'forbidden', 'rate-limited', 'unavailable']);
  });
});
