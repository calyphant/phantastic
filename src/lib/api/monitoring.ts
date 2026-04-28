/**
 * src/lib/api/monitoring.ts
 *
 * Database health monitoring. All endpoints fail gracefully when the DB role
 * lacks monitoring privileges — returns restricted: true with a message
 * instead of 403. Always check monitoring_available before rendering stats.
 */

import { apiCall } from "./transport.js";
import type { ApiResult, RequestOptions } from "./transport.js";
import type {
  MonitoringOverview,
  TableStats,
  IndexStats,
  SlowQuery,
  ConnectionPoolStats,
  RecommendationsResponse,
  ApplyRecommendationParams,
  LocksResponse,
  CacheStats,
  BloatResponse,
} from "./types.js";
type AuthOpts = Pick<RequestOptions, "token" | "fetchImpl">;

export function getOverview(
  connectionId: string,
  opts: AuthOpts
): Promise<ApiResult<MonitoringOverview>> {
  return apiCall(`/monitoring/${connectionId}/overview`, opts);
}

export function getTableStats(
  connectionId: string,
  opts: AuthOpts,
  schemaName = "public"
): Promise<ApiResult<{ tables: TableStats[]; restricted: boolean }>> {
  return apiCall(`/monitoring/${connectionId}/tables?schema_name=${schemaName}`, opts);
}

export function getIndexStats(
  connectionId: string,
  opts: AuthOpts,
  schemaName = "public"
): Promise<ApiResult<{ indexes: IndexStats[]; restricted: boolean }>> {
  return apiCall(`/monitoring/${connectionId}/indexes?schema_name=${schemaName}`, opts);
}

export function getSlowQueries(
  connectionId: string,
  opts: AuthOpts,
  options: { min_ms?: number; limit?: number } = {}
): Promise<ApiResult<{ queries: SlowQuery[]; restricted: boolean }>> {
  const qs = new URLSearchParams(
    Object.entries(options)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [k, String(v)])
  ).toString();
  return apiCall(`/monitoring/${connectionId}/queries${qs ? `?${qs}` : ""}`, opts);
}

/**
 * Active PostgreSQL lock conflicts.
 * Returns LocksResponse — check restricted flag before rendering.
 */
export function getLocks(
  connectionId: string,
  opts: AuthOpts
): Promise<ApiResult<LocksResponse>> {
  return apiCall(`/monitoring/${connectionId}/locks`, opts);
}

export function getConnectionPoolStats(
  connectionId: string,
  opts: AuthOpts
): Promise<ApiResult<ConnectionPoolStats>> {
  return apiCall(`/monitoring/${connectionId}/connections`, opts);
}

/**
 * Buffer cache hit ratios.
 * Returns CacheStats — check restricted flag before rendering.
 */
export function getCacheStats(
  connectionId: string,
  opts: AuthOpts
): Promise<ApiResult<CacheStats>> {
  return apiCall(`/monitoring/${connectionId}/cache`, opts);
}

/**
 * Table and index bloat estimates.
 * Expensive query — call at most once per page mount.
 * Returns BloatResponse — check restricted flag before rendering.
 */
export function getBloat(
  connectionId: string,
  opts: AuthOpts
): Promise<ApiResult<BloatResponse>> {
  return apiCall(`/monitoring/${connectionId}/bloat`, opts);
}

/** Rate limited: 3/minute. */
export function getIndexRecommendations(
  connectionId: string,
  opts: AuthOpts,
  options: { schemaName?: string; min_ms?: number } = {}
): Promise<ApiResult<RecommendationsResponse>> {
  const qs = new URLSearchParams({
    ...(options.schemaName ? { schema_name: options.schemaName } : {}),
    ...(options.min_ms !== undefined ? { min_ms: String(options.min_ms) } : {}),
  }).toString();
  return apiCall(
    `/monitoring/${connectionId}/recommendations${qs ? `?${qs}` : ""}`,
    { method: "POST", ...opts }
  );
}

export function applyRecommendation(
  connectionId: string,
  params: ApplyRecommendationParams,
  opts: AuthOpts
): Promise<ApiResult<unknown>> {
  return apiCall(`/monitoring/${connectionId}/recommendations/apply`, {
    method: "POST",
    body: params,
    ...opts,
  });
}