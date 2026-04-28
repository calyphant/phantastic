/**
 * src/lib/api/query.ts
 *
 * SQL execution, streaming, history, and saved queries.
 *
 * ── Execute vs Stream ─────────────────────────────────────────────────────────
 * executeQuery()  → standard JSON response, best for queries ≤ tier row limit.
 *                   If result.data.error is set, the SQL failed (still HTTP 200).
 *                   If result.data.truncated is true, more rows exist.
 *
 * streamQuery()   → Server-Sent Events for large result sets.
 *                   First event: { type: "meta", pid: 12345 }  ← save the pid
 *                   On user cancel or tab close: call cancelQuery(pid).
 *
 * ── Rate limits ───────────────────────────────────────────────────────────────
 * requested_limit is clamped to the user's tier streaming_rows limit.
 * The server enforces lock acquisition (2s) and statement timeout (30s).
 *
 * ── IMPORTANT: URL construction ───────────────────────────────────────────────
 * streamQuery() bypasses apiCall() to accept text/event-stream.
 * It MUST NOT hardcode /api/v1 as a relative path — that breaks when
 * PUBLIC_API_BASE_URL is set to an absolute origin (e.g. https://api.calyphant.com).
 * Use SSE_BASE, derived from PUBLIC_API_BASE_URL exactly as ai.ts does.
 */

import { apiCall } from "./transport.js";
import type { ApiResult, RequestOptions } from "./transport.js";
import type {
  QueryExecuteParams,
  QueryExecuteResponse,
  QueryExplainParams,
  QueryExplainResponse,
  QueryDescribeParams,
  QueryDescribeResponse,
  QueryHistoryResponse,
  SaveQueryParams,
  SavedQuery,
  StreamQueryParams,
} from "./types.js";

type AuthOpts = Pick<RequestOptions, "token" | "fetchImpl">;

// ── SSE base — used ONLY by streamQuery() ─────────────────────────────────────
// Mirrors the SSE_BASE constant in ai.ts. Both derive from PUBLIC_API_BASE_URL
// so the /api/v1 prefix is appended exactly once and the URL is always absolute
// when an origin is configured.
const SSE_BASE =
  (import.meta.env.PUBLIC_API_BASE_URL ?? "").replace(/\/$/, "") + "/api/v1";

export function executeQuery(
  connectionId: string,
  params: QueryExecuteParams,
  opts: AuthOpts
): Promise<ApiResult<QueryExecuteResponse>> {
  return apiCall(`/query/${connectionId}/execute`, { method: "POST", body: params, ...opts });
}

/**
 * Cancel a running query by its PostgreSQL backend PID.
 * Get the PID from the `meta` event in a streamQuery() SSE stream.
 * `cancelled: false` means the query already finished — not an error.
 */
export function cancelQuery(
  connectionId: string,
  pid: number,
  opts: AuthOpts
): Promise<ApiResult<{ cancelled: boolean; pid: number; message: string }>> {
  return apiCall(`/query/${connectionId}/cancel`, { method: "POST", body: { pid }, ...opts });
}

export function explainQuery(
  connectionId: string,
  params: QueryExplainParams,
  opts: AuthOpts
): Promise<ApiResult<QueryExplainResponse>> {
  return apiCall(`/query/${connectionId}/explain`, { method: "POST", body: params, ...opts });
}

/**
 * Get column type metadata for a SELECT without executing it.
 * Useful for building typed result previews.
 */
export function describeQuery(
  connectionId: string,
  params: QueryDescribeParams,
  opts: AuthOpts
): Promise<ApiResult<QueryDescribeResponse>> {
  return apiCall(`/query/${connectionId}/describe`, { method: "POST", body: params, ...opts });
}

// ─── History ──────────────────────────────────────────────────────────────────

export function getQueryHistory(
  connectionId: string,
  opts: AuthOpts,
  paginationParams?: { limit?: number; offset?: number }
): Promise<ApiResult<QueryHistoryResponse>> {
  const qs = paginationParams
    ? `?${new URLSearchParams(
        Object.entries(paginationParams)
          .filter(([, v]) => v !== undefined)
          .map(([k, v]) => [k, String(v)])
      ).toString()}`
    : "";
  return apiCall(`/query/${connectionId}/history${qs}`, opts);
}

export function clearQueryHistory(
  connectionId: string,
  opts: AuthOpts
): Promise<ApiResult<undefined>> {
  return apiCall(`/query/${connectionId}/history`, { method: "DELETE", ...opts });
}

// ─── Saved Queries ────────────────────────────────────────────────────────────

export function listSavedQueries(
  connectionId: string,
  opts: AuthOpts,
  paginationParams?: { limit?: number; offset?: number }
): Promise<ApiResult<{ saved_queries: SavedQuery[] }>> {
  const qs = paginationParams
    ? `?${new URLSearchParams(
        Object.entries(paginationParams)
          .filter(([, v]) => v !== undefined)
          .map(([k, v]) => [k, String(v)])
      ).toString()}`
    : "";
  return apiCall(`/query/${connectionId}/saved${qs}`, opts);
}

export function saveQuery(
  connectionId: string,
  params: SaveQueryParams,
  opts: AuthOpts
): Promise<ApiResult<SavedQuery>> {
  return apiCall(`/query/${connectionId}/saved`, { method: "POST", body: params, ...opts });
}

export function deleteSavedQuery(
  connectionId: string,
  queryId: string,
  opts: AuthOpts
): Promise<ApiResult<undefined>> {
  return apiCall(`/query/${connectionId}/saved/${queryId}`, { method: "DELETE", ...opts });
}

// ─── SSE Stream (returns raw Response, not ApiResult) ────────────────────────
// We return the raw fetch Response here because SSE must be consumed
// progressively via a ReadableStream. The caller owns the stream lifecycle.
//
// Usage:
//   const response = await streamQuery(connectionId, { sql, chunk_size: 500 }, { token });
//   if (!response.ok) { ... handle HTTP error ... }
//   const reader = response.body!.getReader();
//   // parse SSE frames: data: {"type":"meta","pid":...}
//   //                   data: {"type":"chunk","columns":[...],"rows":[...]}
//   //                   data: {"type":"done"}

export async function streamQuery(
  connectionId: string,
  params: StreamQueryParams,
  opts: AuthOpts
): Promise<Response> {
  const { token, fetchImpl = fetch } = opts;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "text/event-stream",
  };
  if (token) headers["Authorization"] = `Bearer ${token}`;

  // NOTE: SSE_BASE already contains /api/v1 — do NOT add it again here.
  return fetchImpl(`${SSE_BASE}/query/${connectionId}/stream`, {
    method: "POST",
    headers,
    body: JSON.stringify(params),
  });
}