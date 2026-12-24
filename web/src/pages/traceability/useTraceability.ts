import type { ApiClient, ApiResponse } from '@yawar/shared';
import { traceabilityFailure } from '@yawar/shared/traceabilityFailure';
import { useRead } from '../useRead';
import { TRACE_QUERY_KEY } from './traceabilityText';

/** One read of ms-traceability (see useRead). */
export const useTraceRead = <Data>(key: readonly unknown[], read: (api: ApiClient, signal: AbortSignal) => Promise<ApiResponse<Data>>, options?: { paged?: boolean }) =>
  useRead(TRACE_QUERY_KEY, key, read, traceabilityFailure, options);
