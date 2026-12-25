import type { Dataset, TrainingRun } from './analytics';
import type { ApiClient, ApiResponse } from './api';
import { isIdempotencyKey } from './idempotencyKey';

/**
 * The two calls of a training on demand (ms-analytics, administrator only). Apart from `analytics` so that the screens that
 * only read do not download the check of the Idempotency-Key. Staff code: import it from `@yawar/shared/analyticsTraining`.
 */
const TRAIN = '/api/v1/analytics/models/train';
const RUNS = '/api/v1/analytics/models/runs';

/** One training run: read it again until it is SUCCEEDED or FAILED. Administrator only. */
export function getTrainingRun(api: ApiClient, id: string, signal?: AbortSignal): Promise<ApiResponse<TrainingRun>> {
  if (id === '') throw new RangeError('A run is required');
  return api.request(`${RUNS}/${encodeURIComponent(id)}`, { signal });
}

/** Asks to train the forecast again (202, QUEUED). `key`: one per intent, the same on every retry of it. Administrator only. */
export function trainModels(api: ApiClient, dataset: Dataset, key: string): Promise<ApiResponse<TrainingRun>> {
  if (!isIdempotencyKey(key)) throw new RangeError('The Idempotency-Key is not valid');
  return api.request(TRAIN, { method: 'POST', body: { dataset }, headers: { 'Idempotency-Key': key } });
}
