import {
  POINT_CLOSE_TEMPORARY,
  POINT_CLOSED,
  POINT_CREATE_FIXED,
  POINT_CREATE_TEMPORARY,
  POINT_FIXED,
  POINT_NO_SLOTS,
  POINT_SECOND_PAGE,
  POINT_TEMPORARY,
  POINT_UPDATE,
  POINTS_PAGE_EMPTY,
  POINTS_PAGE_FIRST,
  POINTS_PAGE_LAST,
  POINTS_PAGE_ONLY,
  PROBLEM_BUSY,
  PROBLEM_CONCURRENT_CHANGE,
  PROBLEM_IF_MATCH_REQUIRED,
  PROBLEM_INVALID_POINT,
  PROBLEM_INVALID_POINT_REQUEST,
  PROBLEM_INVALID_REQUEST,
  PROBLEM_POINT_CLOSED,
  PROBLEM_POINT_NOT_FOUND,
  PROBLEM_STALE_POINT,
} from './appointmentsFixtures';

/**
 * What appointments.contract.test.ts validates against the OpenAPI snapshot in contracts/ (scripts/check-contracts.mjs
 * keeps the snapshot equal to the backend file). When the backend renames a field, the snapshot is refreshed, the contract
 * test fails and the fixtures (and the client) are fixed in one place. Test data only: not part of the app bundle.
 */

/** A payload of a documented response of the API: [label, payload]. */
export type LabelledPayload = readonly [label: string, payload: unknown];

export interface OperationFixtures {
  method: 'get' | 'post' | 'put';
  /** The path as the snapshot documents it. */
  path: string;
  status: string;
  mediaType: string;
  payloads: readonly LabelledPayload[];
}

/** The request bodies the client sends, by operation: the schema comes from `requestBody` of the snapshot. */
export interface RequestFixtures {
  method: 'post' | 'put';
  path: string;
  mediaType: string;
  payloads: readonly LabelledPayload[];
}

export const POINTS_PATH = '/api/v1/donation-points';
export const POINT_PATH = '/api/v1/donation-points/{id}';

/**
 * The responses the client reads, by operation. The schema each payload must satisfy comes from `paths` of the snapshot,
 * not from a name chosen here, so a response that moves to another schema is noticed.
 */
export const OPERATION_FIXTURES: readonly OperationFixtures[] = [
  {
    method: 'get',
    path: POINTS_PATH,
    status: '200',
    mediaType: 'application/json',
    payloads: [
      ['POINTS_PAGE_FIRST', POINTS_PAGE_FIRST],
      ['POINTS_PAGE_LAST', POINTS_PAGE_LAST],
      ['POINTS_PAGE_ONLY', POINTS_PAGE_ONLY],
      ['POINTS_PAGE_EMPTY', POINTS_PAGE_EMPTY],
    ],
  },
  {
    method: 'get',
    path: POINTS_PATH,
    status: '400',
    mediaType: 'application/problem+json',
    payloads: [['PROBLEM_INVALID_REQUEST', PROBLEM_INVALID_REQUEST]],
  },
  {
    method: 'get',
    path: POINT_PATH,
    status: '200',
    mediaType: 'application/json',
    payloads: [
      ['POINT_FIXED', POINT_FIXED],
      ['POINT_TEMPORARY', POINT_TEMPORARY],
      ['POINT_NO_SLOTS', POINT_NO_SLOTS],
      ['POINT_SECOND_PAGE', POINT_SECOND_PAGE],
      // Staff also read a closed point.
      ['POINT_CLOSED', POINT_CLOSED],
    ],
  },
  {
    method: 'get',
    path: POINT_PATH,
    status: '404',
    mediaType: 'application/problem+json',
    payloads: [['PROBLEM_POINT_NOT_FOUND', PROBLEM_POINT_NOT_FOUND]],
  },
  {
    method: 'post',
    path: POINTS_PATH,
    status: '201',
    mediaType: 'application/json',
    payloads: [
      ['POINT_FIXED', POINT_FIXED],
      ['POINT_TEMPORARY', POINT_TEMPORARY],
    ],
  },
  {
    method: 'post',
    path: POINTS_PATH,
    status: '400',
    mediaType: 'application/problem+json',
    payloads: [['PROBLEM_INVALID_POINT_REQUEST', PROBLEM_INVALID_POINT_REQUEST]],
  },
  {
    method: 'post',
    path: POINTS_PATH,
    status: '422',
    mediaType: 'application/problem+json',
    payloads: [['PROBLEM_INVALID_POINT', PROBLEM_INVALID_POINT]],
  },
  {
    method: 'put',
    path: POINT_PATH,
    status: '200',
    mediaType: 'application/json',
    payloads: [
      ['POINT_FIXED', POINT_FIXED],
      ['POINT_CLOSED', POINT_CLOSED],
    ],
  },
  {
    method: 'put',
    path: POINT_PATH,
    status: '400',
    mediaType: 'application/problem+json',
    payloads: [['PROBLEM_INVALID_POINT_REQUEST', PROBLEM_INVALID_POINT_REQUEST]],
  },
  {
    method: 'put',
    path: POINT_PATH,
    status: '404',
    mediaType: 'application/problem+json',
    payloads: [['PROBLEM_POINT_NOT_FOUND', PROBLEM_POINT_NOT_FOUND]],
  },
  {
    method: 'put',
    path: POINT_PATH,
    status: '409',
    mediaType: 'application/problem+json',
    payloads: [['PROBLEM_CONCURRENT_CHANGE', PROBLEM_CONCURRENT_CHANGE]],
  },
  {
    method: 'put',
    path: POINT_PATH,
    status: '412',
    mediaType: 'application/problem+json',
    payloads: [['PROBLEM_STALE_POINT', PROBLEM_STALE_POINT]],
  },
  {
    method: 'put',
    path: POINT_PATH,
    status: '422',
    mediaType: 'application/problem+json',
    payloads: [
      ['PROBLEM_POINT_CLOSED', PROBLEM_POINT_CLOSED],
      ['PROBLEM_INVALID_POINT', PROBLEM_INVALID_POINT],
    ],
  },
  {
    method: 'put',
    path: POINT_PATH,
    status: '428',
    mediaType: 'application/problem+json',
    payloads: [['PROBLEM_IF_MATCH_REQUIRED', PROBLEM_IF_MATCH_REQUIRED]],
  },
];

/** The bodies of POST and PUT of the points. */
export const REQUEST_FIXTURES: readonly RequestFixtures[] = [
  {
    method: 'post',
    path: POINTS_PATH,
    mediaType: 'application/json',
    payloads: [
      ['POINT_CREATE_FIXED', POINT_CREATE_FIXED],
      ['POINT_CREATE_TEMPORARY', POINT_CREATE_TEMPORARY],
    ],
  },
  {
    method: 'put',
    path: POINT_PATH,
    mediaType: 'application/json',
    payloads: [
      ['POINT_UPDATE', POINT_UPDATE],
      ['POINT_CLOSE_TEMPORARY', POINT_CLOSE_TEMPORARY],
    ],
  },
];

/**
 * Payloads checked by schema name: the fixtures of the operations above, and the ones the snapshot documents no response
 * for (503 busy-try-again is an open question for the backend, see contracts/README.md) that are still a valid `Problem`.
 */
export const CONTRACT_FIXTURES: ReadonlyArray<readonly [schema: string, payload: unknown, label: string]> = [
  ['PointResponse', POINT_FIXED, 'POINT_FIXED'],
  ['PointResponse', POINT_TEMPORARY, 'POINT_TEMPORARY'],
  ['PointResponse', POINT_NO_SLOTS, 'POINT_NO_SLOTS'],
  ['PointResponse', POINT_SECOND_PAGE, 'POINT_SECOND_PAGE'],
  ['PointResponse', POINT_CLOSED, 'POINT_CLOSED'],
  ['PointPageResponse', POINTS_PAGE_FIRST, 'POINTS_PAGE_FIRST'],
  ['PointPageResponse', POINTS_PAGE_LAST, 'POINTS_PAGE_LAST'],
  ['PointPageResponse', POINTS_PAGE_ONLY, 'POINTS_PAGE_ONLY'],
  ['PointPageResponse', POINTS_PAGE_EMPTY, 'POINTS_PAGE_EMPTY'],
  ['CreatePointRequest', POINT_CREATE_FIXED, 'POINT_CREATE_FIXED'],
  ['CreatePointRequest', POINT_CREATE_TEMPORARY, 'POINT_CREATE_TEMPORARY'],
  ['UpdatePointRequest', POINT_UPDATE, 'POINT_UPDATE'],
  ['UpdatePointRequest', POINT_CLOSE_TEMPORARY, 'POINT_CLOSE_TEMPORARY'],
  ['Problem', PROBLEM_INVALID_REQUEST, 'PROBLEM_INVALID_REQUEST'],
  ['Problem', PROBLEM_INVALID_POINT_REQUEST, 'PROBLEM_INVALID_POINT_REQUEST'],
  ['Problem', PROBLEM_INVALID_POINT, 'PROBLEM_INVALID_POINT'],
  ['Problem', PROBLEM_POINT_CLOSED, 'PROBLEM_POINT_CLOSED'],
  ['Problem', PROBLEM_CONCURRENT_CHANGE, 'PROBLEM_CONCURRENT_CHANGE'],
  ['Problem', PROBLEM_STALE_POINT, 'PROBLEM_STALE_POINT'],
  ['Problem', PROBLEM_IF_MATCH_REQUIRED, 'PROBLEM_IF_MATCH_REQUIRED'],
  ['Problem', PROBLEM_POINT_NOT_FOUND, 'PROBLEM_POINT_NOT_FOUND'],
  ['Problem', PROBLEM_BUSY, 'PROBLEM_BUSY'],
];
