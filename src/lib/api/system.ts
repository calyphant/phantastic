/**
 * src/lib/api/system.ts
 *
 * Health and readiness checks. No auth required.
 */

import { apiCall } from "./transport.js";
import type { ApiResult, RequestOptions } from "./transport.js";
import type { HealthResponse } from "./types.js";

export function checkHealth(
  opts: Pick<RequestOptions, "fetchImpl"> = {}
): Promise<ApiResult<HealthResponse>> {
  return apiCall("/health", opts);
}

export function checkReadiness(
  opts: Pick<RequestOptions, "fetchImpl"> = {}
): Promise<ApiResult<HealthResponse>> {
  return apiCall("/health/ready", opts);
}