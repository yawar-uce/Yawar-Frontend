import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { BrowserContext, Page, Route } from '@playwright/test';
import type { Thresholds, Unit, UnitStatusChange } from '@yawar/shared/inventory';
import {
  EXCURSION_ID,
  filterUnits,
  historyOf,
  historyPageOf,
  INVENTORY_NOW,
  INVENTORY_THRESHOLDS,
  INVENTORY_UNITS,
  PROBLEM_RATE_LIMIT,
  statusChange,
  stockOf,
  summaryOf,
  unitPageOf,
  type UnitFilters,
} from '@yawar/shared/testing/inventory';
import { validateAgainstSchema, type OpenApiDocument } from '../../shared/src/testing/openapiSchema';
import { checkProblemText, reportViolation } from './contractGuard';

const { load } = createRequire(import.meta.url)('js-yaml') as { load: (text: string) => unknown };

// contracts/ms-inventory.openapi.yaml is a byte-equal copy of the backend's docs/openapi/ms-inventory.yaml. The rules below are
// written by hand from its descriptions and every body served is checked against its schemas (contractGuard.ts).
const CONTRACT = load(readFileSync(new URL('../../contracts/ms-inventory.openapi.yaml', import.meta.url), 'utf8')) as OpenApiDocument;

const ORIGIN = 'http://localhost:5173';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BLOOD_TYPES = ['O_NEG', 'O_POS', 'A_NEG', 'A_POS', 'B_NEG', 'B_POS', 'AB_NEG', 'AB_POS'];
const COMPONENTS = ['WHOLE_BLOOD', 'RBC', 'PLASMA', 'PLATELETS'];
const STATUSES = ['QUARANTINE', 'AVAILABLE', 'RESERVED', 'IN_TRANSIT', 'DELIVERED', 'DISCARDED'];
const STAFF_REASONS = ['COLD_CHAIN_BREACH', 'DAMAGED', 'CONTAMINATED', 'FAILED_SCREENING', 'OTHER'];

// The role table of the contract.
const STOCK_ROLES = ['hospital', 'logistics', 'administrator', 'auditor'];
const READ_ROLES = ['logistics', 'administrator', 'auditor'];
const UNIT_WRITE_ROLES = ['logistics'];
const THRESHOLD_WRITE_ROLES = ['administrator'];

export interface InventoryCall {
  method: string;
  path: string;
  query: Record<string, string>;
  body: unknown;
  ifMatch: string | undefined;
}

export interface InventoryBackend {
  calls: InventoryCall[];
  /** The calls that change something (PATCH, POST, PUT). */
  writes(): InventoryCall[];
  /** The unit as the service holds it now. */
  unit(id: string): Unit | undefined;
  thresholds(): Thresholds;
  /** The unit passes its expiry on the server (no write: the version stays), while a screen still shows it as usable. */
  expire(id: string): void;
  /** Somebody else changes the unit behind the back of the screen: its version moves on. */
  change(id: string, fields: Partial<Unit>): void;
  /** The history of the unit as the service holds it now, oldest change first. */
  history(id: string): UnitStatusChange[];
  /**
   * A cold-chain excursion takes the unit out, as the consumer of the service does: quarantined when the excursion opened and
   * discarded two hours later, both by the service itself and with the id of the excursion.
   */
  excursion(id: string, excursionId?: string): void;
  /** The next `times` writes get this status from the gateway (`about:blank`) and change nothing. */
  failWrites(status: 429 | 503 | 504, times?: number): void;
  /** Responses that did not match the contract: a bug of the mock or of the contract, so a test expects none. */
  violations(): string[];
}

const problemBody = (status: number, code: string, title: string, detail: string, path: string, extra: Record<string, unknown> = {}) => ({
  type: `https://yawar.ec/problems/${code}`,
  title,
  status,
  detail,
  instance: path,
  ...extra,
});

/** The claims of the token, read the way a gateway does: the payload only, the signature is not the mock's business. */
function claimsOf(authorization: string | undefined): { sub?: string; realm_access?: { roles?: string[] } } {
  const payload = authorization?.slice('Bearer '.length).split('.')[1];
  return payload ? JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) : {};
}

const rolesOf = (authorization: string | undefined): string[] => claimsOf(authorization).realm_access?.roles ?? [];

const isInt = (value: string | null, min: number, max: number) => value !== null && /^\d+$/.test(value) && Number(value) >= min && Number(value) <= max;

/**
 * A simulated ms-inventory behind the gateway of a test: the units and the thresholds of the fixtures, kept in memory and served
 * by the rules of the contract, written by hand and not by calling the client of the app: the role table (401 without a token,
 * 403 without the role, both with no body), the filters of the lists (400 `invalid-request` with `fields`), a UUID in the path of a
 * unit that exists (404 `unit-not-found`), `If-Match` on every write (428 without it, 412 `stale-*` when it is not the current
 * `"<version>"`), the transitions of a unit (409 `invalid-unit-transition`, 422 `unit-expired`, `blood-type-required`,
 * `discard-reason-required`, `state-not-settable`) and one rule per bank and blood type (422 `invalid-thresholds`). It keeps the
 * history of every unit (GET /units/{id}/history, paged) and adds an entry with every change of state, with the `sub` of the
 * token as the actor. Every body it serves is checked against the contract (`violations()`).
 *
 * Add it AFTER `mockBackend`: its routes take priority for /api/v1/stock, /units and /thresholds; the rest is handed on.
 */
export async function inventoryBackend(page: Page | BrowserContext, { origin = ORIGIN }: { origin?: string } = {}): Promise<InventoryBackend> {
  const CORS = {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'authorization,content-type,if-match,accept,idempotency-key',
    'Access-Control-Allow-Methods': 'GET,PUT,POST,PATCH,DELETE,OPTIONS',
    'Access-Control-Expose-Headers': 'ETag,Location,X-Data-Age,Retry-After',
  };
  const calls: InventoryCall[] = [];
  const violations: string[] = [];
  const units = new Map<string, Unit>(INVENTORY_UNITS.map((unit) => [unit.id, { ...unit }]));
  let thresholds: Thresholds = { ...INVENTORY_THRESHOLDS, rules: INVENTORY_THRESHOLDS.rules.map((rule) => ({ ...rule })) };
  let writeFailure = { status: 0, left: 0 };
  const histories = new Map<string, UnitStatusChange[]>();
  const historyFor = (unit: Unit) => {
    if (!histories.has(unit.id)) histories.set(unit.id, historyOf(unit));
    return histories.get(unit.id)!;
  };

  const check = (schema: string, body: unknown, where: string) => {
    for (const problem of validateAgainstSchema(CONTRACT, schema, body)) {
      violations.push(`${where}: ${problem}`);
      reportViolation('ms-inventory', where, problem);
    }
  };

  const handler = async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    const unitMatch = /^\/api\/v1\/units(?:\/([^/]+)(\/state|\/release|\/history)?)?$/.exec(path);
    const known = path === '/api/v1/stock' || path === '/api/v1/stock/summary' || path === '/api/v1/thresholds' || unitMatch !== null;
    if (!known) return route.fallback();
    // The preflight of a cross-origin write: the gateway answers it, with PATCH among the methods.
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });

    const headers = request.headers();
    let body: unknown;
    try {
      body = request.postData() ? JSON.parse(request.postData()!) : undefined;
    } catch {
      body = undefined;
    }
    calls.push({ method, path, query: Object.fromEntries(url.searchParams), body, ifMatch: headers['if-match'] });

    const reply = (schema: string, payload: unknown, extra: Record<string, string> = {}) => {
      check(schema, payload, `${method} ${path}`);
      return route.fulfill({ status: 200, headers: { ...CORS, 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(payload) });
    };
    const refuse = (status: number, code: string, title: string, detail: string, extra: Record<string, unknown> = {}) => {
      const payload = problemBody(status, code, title, detail, path, extra);
      check('Problem', payload, `${method} ${path} ${status}`);
      checkProblemText('ms-inventory', `${method} ${path}`, payload);
      return route.fulfill({ status, headers: { ...CORS, 'Content-Type': 'application/problem+json' }, body: JSON.stringify(payload) });
    };
    /** An answer that is not of an operation: no body for a 401 or 403, the limit per user for a 429, `about:blank` of the gateway for the rest. */
    const gateway = (status: number, extra: Record<string, string> = {}) => {
      if (status === 401 || status === 403) return route.fulfill({ status, headers: { ...CORS, ...extra } });
      const payload = status === 429 ? { ...PROBLEM_RATE_LIMIT, instance: path } : { type: 'about:blank', status };
      return route.fulfill({ status, headers: { ...CORS, 'Content-Type': 'application/problem+json', ...extra }, body: JSON.stringify(payload) });
    };
    const invalid = (fields: string[]) => refuse(400, 'invalid-request', 'Datos no válidos', 'Revisa los datos enviados.', { fields });

    if (!headers.authorization?.startsWith('Bearer ')) return gateway(401);
    const roles = rolesOf(headers.authorization);
    const allowed = (list: string[]) => roles.some((role) => list.includes(role));
    const write = method !== 'GET';

    const needed =
      path === '/api/v1/stock' && !write
        ? STOCK_ROLES
        : path === '/api/v1/thresholds' && method === 'PUT'
          ? THRESHOLD_WRITE_ROLES
          : unitMatch?.[2] && (method === 'PATCH' || method === 'POST')
            ? UNIT_WRITE_ROLES
            : !write
              ? READ_ROLES
              : [];
    if (!allowed(needed)) return gateway(403);

    if (write && writeFailure.left > 0) {
      writeFailure.left -= 1;
      return gateway(writeFailure.status, writeFailure.status === 504 ? {} : { 'Retry-After': writeFailure.status === 429 ? '1' : '0' });
    }

    const all = [...units.values()];
    const query = url.searchParams;

    /** The filters of a list, or the names of the ones that are not valid. */
    const filters = (): UnitFilters | string[] => {
      const bad: string[] = [];
      const bloodType = query.get('bloodType');
      const component = query.get('component');
      const status = query.get('status');
      const bankId = query.get('bankId');
      const days = query.get('expiringWithinDays');
      if (bloodType !== null && !BLOOD_TYPES.includes(bloodType)) bad.push('bloodType');
      if (component !== null && !COMPONENTS.includes(component)) bad.push('component');
      if (status !== null && !STATUSES.includes(status)) bad.push('status');
      if (bankId !== null && !UUID.test(bankId)) bad.push('bankId');
      if (days !== null && !isInt(days, 0, 365)) bad.push('expiringWithinDays');
      if (bad.length > 0) return bad;
      return {
        bloodType: (bloodType ?? undefined) as UnitFilters['bloodType'],
        component: (component ?? undefined) as UnitFilters['component'],
        status: (status ?? undefined) as UnitFilters['status'],
        bankId: bankId ?? undefined,
        expiringWithinDays: days === null ? undefined : Number(days),
      };
    };

    if (path === '/api/v1/stock') {
      const asked = filters();
      if (Array.isArray(asked)) return invalid(asked);
      return reply('Stock', stockOf(all, asked, undefined, thresholds));
    }

    if (path === '/api/v1/stock/summary') {
      const bankId = query.get('bankId');
      if (bankId !== null && !UUID.test(bankId)) return invalid(['bankId']);
      return reply('StockSummary', summaryOf(all, thresholds, bankId ?? undefined));
    }

    if (path === '/api/v1/thresholds') {
      const etag = { ETag: `"${thresholds.version}"` };
      if (method === 'GET') return reply('Thresholds', thresholds, etag);
      if (method !== 'PUT') return gateway(403);
      if (headers['if-match'] === undefined) return refuse(428, 'if-match-required', 'Falta If-Match', 'Envía en If-Match la versión que estás editando.');
      if (headers['if-match'] !== `"${thresholds.version}"`) return refuse(412, 'stale-thresholds', 'Los umbrales cambiaron', 'Los umbrales cambiaron desde que los leíste. Vuelve a cargarlos y repite el cambio.');
      const sent = body as { defaultMinimum?: unknown; rules?: Array<{ bankId?: string | null; bloodType?: string; minimum?: unknown }> } | undefined;
      const validMinimum = (value: unknown) => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 10_000;
      if (!sent || !validMinimum(sent.defaultMinimum)) return invalid(['defaultMinimum']);
      if (!Array.isArray(sent.rules) || sent.rules.length > 500) return invalid(['rules']);
      for (const rule of sent.rules) {
        if (!BLOOD_TYPES.includes(rule.bloodType ?? '')) return invalid(['rules.bloodType']);
        if (!validMinimum(rule.minimum)) return invalid(['rules.minimum']);
        if (rule.bankId !== undefined && rule.bankId !== null && !UUID.test(rule.bankId)) return invalid(['rules.bankId']);
      }
      const pairs = sent.rules.map((rule) => `${rule.bankId ?? ''}|${rule.bloodType}`);
      if (new Set(pairs).size !== pairs.length) {
        return refuse(422, 'invalid-thresholds', 'Umbrales no válidos', 'Los umbrales no cumplen las reglas de negocio.', { reason: 'duplicate rule for bank and blood type' });
      }
      thresholds = {
        defaultMinimum: sent.defaultMinimum as number,
        rules: sent.rules.map((rule) => ({ bankId: rule.bankId ?? null, bloodType: rule.bloodType as Unit['bloodType'] & string, minimum: rule.minimum as number })),
        version: thresholds.version + 1,
      };
      return reply('Thresholds', thresholds, { ETag: `"${thresholds.version}"` });
    }

    const [, segment, action] = unitMatch!;

    if (segment === undefined) {
      if (method !== 'GET') return gateway(403);
      const asked = filters();
      const bad = Array.isArray(asked) ? asked : [];
      if (query.has('page') && !isInt(query.get('page'), 0, 1_000_000)) bad.push('page');
      if (query.has('size') && !isInt(query.get('size'), 1, 50)) bad.push('size');
      if (bad.length > 0 || Array.isArray(asked)) return invalid(bad);
      // By expiry, the one that expires first, first: the order of the API.
      const matching = filterUnits(all, asked);
      return reply('UnitPage', unitPageOf(matching, Number(query.get('page') ?? 0), Number(query.get('size') ?? 20)));
    }

    if (!UUID.test(segment)) return invalid(['id']);
    const unit = units.get(segment.toLowerCase());
    if (!unit) return refuse(404, 'unit-not-found', 'Unidad no encontrada', 'No existe una unidad de sangre con ese id.');
    if (action === undefined) {
      if (method !== 'GET') return gateway(403);
      return reply('Unit', unit, { ETag: `"${unit.version}"` });
    }
    if (action === '/history') {
      if (method !== 'GET') return gateway(403);
      const bad: string[] = [];
      if (query.has('page') && !isInt(query.get('page'), 0, 10_000)) bad.push('page');
      if (query.has('size') && !isInt(query.get('size'), 1, 50)) bad.push('size');
      if (bad.length > 0) return invalid(bad);
      return reply('UnitHistoryPage', historyPageOf(unit.id, historyFor(unit), Number(query.get('page') ?? 0), Number(query.get('size') ?? 50)));
    }
    if ((action === '/state' && method !== 'PATCH') || (action === '/release' && method !== 'POST')) return gateway(403);

    if (headers['if-match'] === undefined) return refuse(428, 'if-match-required', 'Falta If-Match', 'Envía en If-Match la versión que estás editando.');
    if (headers['if-match'] !== `"${unit.version}"`) return refuse(412, 'stale-unit', 'La unidad cambió', 'La unidad cambió desde que la leíste. Vuelve a cargarla y repite el cambio.');
    const sent = (body ?? {}) as { status?: string; reason?: string | null; note?: string | null; bloodType?: string | null; fridgeId?: string | null };
    const transition = (to: string) =>
      refuse(409, 'invalid-unit-transition', 'Cambio de estado no permitido', 'La unidad no puede pasar a ese estado desde su estado actual.', { from: unit.status, to });
    /** The change and its entry of the history, as the service writes them: in one transaction, by the user of the token. */
    const store = (next: Unit, recorded: Partial<UnitStatusChange> = {}) => {
      historyFor(unit).push(statusChange(next.status, INVENTORY_NOW, { from: unit.status, actor: claimsOf(headers.authorization).sub ?? 'system', ...recorded }));
      units.set(next.id, next);
      return reply('Unit', next, { ETag: `"${next.version}"` });
    };

    if (action === '/release') {
      if (sent.bloodType !== undefined && sent.bloodType !== null && !BLOOD_TYPES.includes(sent.bloodType)) return invalid(['bloodType']);
      if (sent.fridgeId !== undefined && sent.fridgeId !== null && !UUID.test(sent.fridgeId)) return invalid(['fridgeId']);
      if (unit.status !== 'QUARANTINE') return transition('AVAILABLE');
      if (unit.expired) return refuse(422, 'unit-expired', 'Unidad caducada', 'La unidad ya caducó y no se puede liberar ni entregar.');
      const bloodType = (sent.bloodType ?? unit.bloodType) as Unit['bloodType'];
      if (!bloodType) return refuse(422, 'blood-type-required', 'Falta el grupo sanguíneo', 'Confirma el grupo sanguíneo de la unidad para liberarla.');
      return store({ ...unit, status: 'AVAILABLE', bloodType, fridgeId: sent.fridgeId ?? unit.fridgeId, version: unit.version + 1 });
    }

    if (typeof sent.status !== 'string' || !STATUSES.includes(sent.status)) return invalid(['status']);
    if (sent.note !== undefined && sent.note !== null && sent.note.length > 200) return invalid(['note']);
    if (sent.status === 'QUARANTINE') {
      if (unit.status !== 'AVAILABLE' && unit.status !== 'RESERVED') return transition('QUARANTINE');
      return store({ ...unit, status: 'QUARANTINE', reservationId: null, version: unit.version + 1 }, { reason: 'MANUAL', note: sent.note ?? null });
    }
    if (sent.status === 'DISCARDED') {
      if (!sent.reason) return refuse(422, 'discard-reason-required', 'Falta el motivo del descarte', 'Indica un motivo válido para descartar la unidad.');
      if (!STAFF_REASONS.includes(sent.reason)) return invalid(['reason']);
      if (unit.status === 'DELIVERED' || unit.status === 'DISCARDED') return transition('DISCARDED');
      return store(
        { ...unit, status: 'DISCARDED', reservationId: null, discardReason: sent.reason as Unit['discardReason'], discardNote: sent.note ?? null, version: unit.version + 1 },
        { reason: sent.reason as UnitStatusChange['reason'], note: sent.note ?? null },
      );
    }
    return refuse(422, 'state-not-settable', 'Estado no permitido', 'Solo se puede poner una unidad en cuarentena o descartarla.');
  };

  await page.route('http://localhost:8000/**', handler);

  return {
    calls,
    writes: () => calls.filter((call) => call.method !== 'GET'),
    unit: (id) => units.get(id),
    thresholds: () => thresholds,
    expire: (id) => {
      const unit = units.get(id);
      if (unit) units.set(id, { ...unit, expired: true });
    },
    change: (id, fields) => {
      const unit = units.get(id);
      if (unit) units.set(id, { ...unit, ...fields, version: unit.version + 1 });
    },
    history: (id) => histories.get(id) ?? [],
    excursion: (id, excursionId = EXCURSION_ID) => {
      const unit = units.get(id);
      if (!unit) return;
      const opened = new Date(Date.parse(INVENTORY_NOW) - 3 * 3_600_000).toISOString().replace('.000Z', 'Z');
      const discarded = new Date(Date.parse(INVENTORY_NOW) - 3_600_000).toISOString().replace('.000Z', 'Z');
      historyFor(unit).push(
        statusChange('QUARANTINE', opened, { from: unit.status, reason: 'COLD_CHAIN_EXCURSION', excursionId }),
        statusChange('DISCARDED', discarded, { from: 'QUARANTINE', reason: 'COLD_CHAIN_BREACH', excursionId }),
      );
      units.set(id, { ...unit, status: 'DISCARDED', reservationId: null, discardReason: 'COLD_CHAIN_BREACH', discardNote: null, version: unit.version + 2 });
    },
    failWrites: (status, times = 1) => {
      writeFailure = { status, left: times };
    },
    violations: () => violations,
  };
}
