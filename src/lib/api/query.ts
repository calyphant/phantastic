/**
 * src/lib/api/query.ts
 *
 * SQL execution and EXPLAIN.
 *
 * requested_limit caps the number of rows returned (default 1000).
 * If `truncated: true` in the response, more rows exist — show a warning badge.
 * `error` in the response means the SQL failed (not an HTTP error).
 */

import { apiCall } from "./transport.js";
import type { ApiResult, RequestOptions } from "./transport.js";
import type { QueryExecuteResponse, QueryExecuteParams, QueryExplainParams } from "./types.js";

type AuthOpts = Pick<RequestOptions, "token" | "fetchImpl">;

export function executeQuery(
  connectionId: string,
  params: QueryExecuteParams,
  opts: AuthOpts
): Promise<ApiResult<QueryExecuteResponse>> {
  return apiCall(`/query/${connectionId}/execute`, { method: "POST", body: params, ...opts });
}

export function explainQuery(
  connectionId: string,
  params: QueryExplainParams,
  opts: AuthOpts
): Promise<ApiResult<unknown>> {
  return apiCall(`/query/${connectionId}/explain`, { method: "POST", body: params, ...opts });
}
