import { describe, expect, it, vi } from 'vitest';
import { ApiError, type ProblemDetail } from './api';
import {
  inventoryFailure,
  inventoryFailureText,
  isInventoryRetryable,
  logClientBug,
  needsReload,
  needsSignIn,
  waitText,
} from './inventoryFailure';
import {
  gatewayProblem,
  PROBLEM_BLOOD_TYPE_REQUIRED,
  PROBLEM_DISCARD_REASON_REQUIRED,
  PROBLEM_IF_MATCH_REQUIRED_UNIT,
  PROBLEM_INVALID_NOTE,
  PROBLEM_INVALID_THRESHOLDS,
  PROBLEM_INVALID_TRANSITION,
  PROBLEM_INVENTORY_CONCURRENT_CHANGE,
  PROBLEM_STALE_THRESHOLDS,
  PROBLEM_STALE_UNIT,
  PROBLEM_STATE_NOT_SETTABLE,
  PROBLEM_UNIT_EXPIRED,
  PROBLEM_UNIT_NOT_FOUND,
} from './testing/inventoryFixtures';

const failed = (problem: ProblemDetail, retryAfter?: number) => new ApiError(problem.status ?? 0, problem, retryAfter);

describe('inventoryFailure: the codes of the service', () => {
  it.each([
    ['stale-unit', PROBLEM_STALE_UNIT, 'stale'],
    ['stale-thresholds', PROBLEM_STALE_THRESHOLDS, 'stale'],
    ['concurrent-change', PROBLEM_INVENTORY_CONCURRENT_CHANGE, 'concurrent-change'],
    ['invalid-request', PROBLEM_INVALID_NOTE, 'invalid-request'],
    ['unit-not-found', PROBLEM_UNIT_NOT_FOUND, 'not-found'],
    ['invalid-unit-transition', PROBLEM_INVALID_TRANSITION, 'rejected'],
    ['discard-reason-required', PROBLEM_DISCARD_REASON_REQUIRED, 'rejected'],
    ['state-not-settable', PROBLEM_STATE_NOT_SETTABLE, 'rejected'],
    ['blood-type-required', PROBLEM_BLOOD_TYPE_REQUIRED, 'rejected'],
    ['unit-expired', PROBLEM_UNIT_EXPIRED, 'rejected'],
    ['invalid-thresholds', PROBLEM_INVALID_THRESHOLDS, 'rejected'],
    ['if-match-required', PROBLEM_IF_MATCH_REQUIRED_UNIT, 'client-bug'],
  ] as const)('maps %s to its kind and keeps the code, the title and the detail', (code, problem, kind) => {
    const failure = inventoryFailure(failed(problem), { write: true });

    expect(failure).toMatchObject({ kind, code, status: problem.status, title: problem.title, detail: problem.detail });
  });

  it('carries the fields of an invalid request and the reason of invalid thresholds', () => {
    expect(inventoryFailure(failed(PROBLEM_INVALID_NOTE)).fields).toEqual(['note']);
    expect(inventoryFailure(failed(PROBLEM_INVALID_THRESHOLDS)).reason).toBe('duplicate rule for bank and blood type');
    expect(inventoryFailure(failed(PROBLEM_STALE_UNIT)).fields).toEqual([]);
  });

  it('falls back on the status when the body has no code: 412, 428, 404, 400, 409 and 422', () => {
    const bare = (status: number) => inventoryFailure(new ApiError(status), { write: true }).kind;

    expect(bare(412)).toBe('stale');
    expect(bare(428)).toBe('client-bug');
    expect(bare(404)).toBe('not-found');
    expect(bare(400)).toBe('invalid-request');
    expect(bare(409)).toBe('rejected');
    expect(bare(422)).toBe('rejected');
    expect(bare(418)).toBe('unknown');
  });
});

describe('inventoryFailure: a code this client does not know', () => {
  const unknown = (status: number) => failed({ type: 'https://yawar.ec/problems/unit-recalled', title: 'Unit recalled', status, detail: 'Batch 7 was recalled.' });

  it('is «unknown» for a 400, 404, 409 or 422, and keeps the code for the message', () => {
    for (const status of [400, 404, 409, 422]) {
      expect(inventoryFailure(unknown(status), { write: true }), String(status)).toMatchObject({ kind: 'unknown', code: 'unit-recalled', status });
    }
  });

  it('keeps what HTTP itself says of a 412 (the copy is old) and of a 428 (no If-Match), whatever the code', () => {
    expect(inventoryFailure(unknown(412), { write: true }).kind).toBe('stale');
    expect(inventoryFailure(unknown(428), { write: true }).kind).toBe('client-bug');
  });

  it('gets a generic Spanish text that names the code, never the text of the service', () => {
    const text = inventoryFailureText(inventoryFailure(unknown(422)));

    expect(text).toEqual({
      title: 'No se pudo completar la acción.',
      detail: 'El servicio respondió algo que esta versión de la aplicación no reconoce (código unit-recalled). Recarga la página e inténtalo de nuevo.',
    });
  });

  it('is not retried and asks for no reload', () => {
    const failure = inventoryFailure(unknown(409), { write: true });

    expect(isInventoryRetryable(failure)).toBe(false);
    expect(needsReload(failure)).toBe(false);
  });

  it('still reads the documented generic codes by their status: 404 not-found is «not found», 500 internal-error «unavailable»', () => {
    const generic = (code: string, status: number) => failed({ type: `https://yawar.ec/problems/${code}`, title: 'x', status, detail: 'y' });

    expect(inventoryFailure(generic('not-found', 404)).kind).toBe('not-found');
    expect(inventoryFailure(generic('internal-error', 500)).kind).toBe('unavailable');
    expect(inventoryFailure(generic('internal-error', 500), { write: true }).kind).toBe('unknown-outcome');
  });
});

describe('inventoryFailure: the API Gateway (type about:blank, decide by status)', () => {
  it('401 asks to sign in again and 403 says there is no permission', () => {
    expect(inventoryFailure(failed(gatewayProblem(401)))).toMatchObject({ kind: 'session-expired', code: undefined });
    expect(inventoryFailure(failed(gatewayProblem(403)))).toMatchObject({ kind: 'forbidden', code: undefined });
    expect(needsSignIn(inventoryFailure(failed(gatewayProblem(401))))).toBe(true);
    expect(needsSignIn(inventoryFailure(failed(gatewayProblem(403))))).toBe(false);
  });

  it('429 carries the seconds of Retry-After', () => {
    const failure = inventoryFailure(failed(gatewayProblem(429), 12));

    expect(failure).toMatchObject({ kind: 'rate-limited', retryAfterSeconds: 12 });
    expect(inventoryFailureText(failure).detail).toBe('Espera 12 s y vuelve a intentarlo.');
    expect(waitText(undefined)).toBe('Espera un minuto y vuelve a intentarlo.');
    expect(waitText(0)).toBe('Espera un minuto y vuelve a intentarlo.');
  });

  it('503 means nothing was done, for a read and for a write: it can be repeated without reloading', () => {
    for (const write of [false, true]) {
      const failure = inventoryFailure(failed(gatewayProblem(503)), { write });

      expect(failure.kind).toBe('unavailable');
      expect(isInventoryRetryable(failure)).toBe(true);
      expect(needsReload(failure)).toBe(false);
    }
  });

  it('504 on a WRITE leaves the outcome unknown: reload before repeating', () => {
    const failure = inventoryFailure(failed(gatewayProblem(504)), { write: true });

    expect(failure.kind).toBe('unknown-outcome');
    expect(needsReload(failure)).toBe(true);
    expect(isInventoryRetryable(failure)).toBe(true);
    expect(inventoryFailureText(failure).title).toBe('No sabemos si el cambio se guardó.');
  });

  it('504 on a READ is just an unavailable service', () => {
    const failure = inventoryFailure(failed(gatewayProblem(504)));

    expect(failure.kind).toBe('unavailable');
    expect(needsReload(failure)).toBe(false);
  });

  it('no answer at all is «unreachable» for a read and an unknown outcome for a write', () => {
    expect(inventoryFailure(new ApiError(0)).kind).toBe('unreachable');
    expect(inventoryFailure(new ApiError(0), { write: true }).kind).toBe('unknown-outcome');
  });
});

describe('what the screen does next', () => {
  it('reloads after a 412, an unknown outcome and a transition the unit can no longer make', () => {
    expect(needsReload(inventoryFailure(failed(PROBLEM_STALE_UNIT)))).toBe(true);
    expect(needsReload(inventoryFailure(failed(PROBLEM_INVALID_TRANSITION)))).toBe(true);
    expect(needsReload(inventoryFailure(failed(PROBLEM_INVENTORY_CONCURRENT_CHANGE)))).toBe(false);
    expect(needsReload(inventoryFailure(failed(PROBLEM_BLOOD_TYPE_REQUIRED)))).toBe(false);
    // The unit expired since it was read: the screen must read it again to say so and withdraw the release.
    expect(needsReload(inventoryFailure(failed(PROBLEM_UNIT_EXPIRED)))).toBe(true);
  });

  it('lets a 412 and a 409 concurrent-change be repeated, but not a business rule or a missing permission', () => {
    expect(isInventoryRetryable(inventoryFailure(failed(PROBLEM_STALE_UNIT)))).toBe(true);
    expect(isInventoryRetryable(inventoryFailure(failed(PROBLEM_INVENTORY_CONCURRENT_CHANGE)))).toBe(true);
    expect(isInventoryRetryable(inventoryFailure(failed(PROBLEM_UNIT_EXPIRED)))).toBe(false);
    expect(isInventoryRetryable(inventoryFailure(failed(gatewayProblem(403))))).toBe(false);
    expect(isInventoryRetryable(inventoryFailure(failed(PROBLEM_IF_MATCH_REQUIRED_UNIT)))).toBe(false);
  });
});

describe('inventoryFailureText', () => {
  it('says «La unidad cambió, se recargaron los datos.» after a 412 of a unit, and the same of the thresholds', () => {
    expect(inventoryFailureText(inventoryFailure(failed(PROBLEM_STALE_UNIT)), 'unit').title).toBe('La unidad cambió, se recargaron los datos.');
    expect(inventoryFailureText(inventoryFailure(failed(PROBLEM_STALE_THRESHOLDS)), 'thresholds').title).toBe('Los umbrales cambiaron, se recargaron los datos.');
  });

  it('shows the title and the detail of the service as they come', () => {
    for (const problem of [PROBLEM_INVALID_TRANSITION, PROBLEM_BLOOD_TYPE_REQUIRED, PROBLEM_UNIT_EXPIRED, PROBLEM_INVALID_THRESHOLDS, PROBLEM_UNIT_NOT_FOUND, PROBLEM_INVALID_NOTE, PROBLEM_INVENTORY_CONCURRENT_CHANGE]) {
      expect(inventoryFailureText(inventoryFailure(failed(problem)))).toEqual({ title: problem.title, detail: problem.detail });
    }
  });

  it('never shows the English title of the gateway: its answers get a fixed Spanish text', () => {
    for (const status of [401, 403, 429, 503, 504] as const) {
      const text = inventoryFailureText(inventoryFailure(failed(gatewayProblem(status)), { write: true }));

      expect(`${text.title} ${text.detail}`).not.toMatch(/Unauthorized|Forbidden|Too Many|Unavailable|Timeout/);
    }
    expect(inventoryFailureText(inventoryFailure(failed(gatewayProblem(403)))).detail).toBe('Tu cuenta no tiene permiso para esta acción.');
    expect(inventoryFailureText(inventoryFailure(failed(gatewayProblem(503)))).title).toBe('El servicio no está disponible.');
  });

  it('has a text for an answer without a body', () => {
    expect(inventoryFailureText(inventoryFailure(new ApiError(404)), 'unit').title).toBe('No encontramos esa unidad.');
    expect(inventoryFailureText(inventoryFailure(new ApiError(422))).title).toBe('No se pudo completar la acción.');
    expect(inventoryFailureText(inventoryFailure(new ApiError(418))).title).toBe('Algo salió mal.');
  });
});

describe('a bug of the client', () => {
  it('is what a 428 means, and what an error thrown before sending means', () => {
    expect(inventoryFailure(failed(PROBLEM_IF_MATCH_REQUIRED_UNIT)).kind).toBe('client-bug');
    expect(inventoryFailure(new RangeError('The ETag of the last read is required to write'))).toEqual({ kind: 'client-bug', status: 0, fields: [] });
  });

  it('is logged with the operation, the status and the code, and nothing else is', () => {
    const log = vi.fn<(message: string) => void>();

    logClientBug(inventoryFailure(failed(PROBLEM_IF_MATCH_REQUIRED_UNIT)), 'PATCH /units/{id}/state', log);
    logClientBug(inventoryFailure(failed(PROBLEM_STALE_UNIT)), 'PATCH /units/{id}/state', log);

    expect(log.mock.calls).toEqual([['[inventory] client bug in PATCH /units/{id}/state: status 428, code if-match-required']]);
  });
});
