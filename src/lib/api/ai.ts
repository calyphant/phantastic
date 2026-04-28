/**
 * src/lib/api/ai.ts
 *
 * AI-powered features: NL→SQL, explain, optimize, and index recommendations.
 *
 * ── Quota ─────────────────────────────────────────────────────────────────────
 * Each call consumes quota: 1 standard / 3 thinking.
 * 429 = daily quota exhausted → show upgrade prompt.
 * Check getQuota() before rendering the AI panel.
 *
 * ── Schema cache prerequisite ────────────────────────────────────────────────
 * generateSql() and explainSql() require the schema cache to be synced first.
 * 400 "schema cache not ready" → prompt user to sync.
 *
 * ── Streaming (generateSql, explainSql) ──────────────────────────────────────
 * These return raw fetch Responses (SSE streams), not ApiResult.
 * Event types: chunk | done | error
 * Parse: data: {"type":"chunk","text":"..."} lines.
 */

import { apiCall } from "./transport.js";
import type { ApiResult, RequestOptions } from "./transport.js";
import type {
  AiStatus,
  AiQuota,
  AiSqlParams,
  AiExplainParams,
  AiOptimizeParams,
  AiOptimizeResponse,
} from "./types.js";

type AuthOpts = Pick<RequestOptions, "token" | "fetchImpl">;

export function getAiStatus(opts: AuthOpts): Promise<ApiResult<AiStatus>> {
  return apiCall("/ai/status", opts);
}

export function getAiQuota(opts: AuthOpts): Promise<ApiResult<AiQuota>> {
  return apiCall("/ai/quota", opts);
}

/** Streams SQL generation. Returns raw fetch Response. Parse SSE frames. */
export async function generateSql(
  connectionId: string,
  params: AiSqlParams,
  opts: AuthOpts
): Promise<Response> {
  const { token, fetchImpl = fetch } = opts;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "text/event-stream",
  };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  return fetchImpl(`/api/v1/ai/${connectionId}/sql`, {
    method: "POST",
    headers,
    body: JSON.stringify(params),
  });
}

/** Streams SQL explanation. Returns raw fetch Response. Parse SSE frames. */
export async function explainSql(
  connectionId: string,
  params: AiExplainParams,
  opts: AuthOpts
): Promise<Response> {
  const { token, fetchImpl = fetch } = opts;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "text/event-stream",
  };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  return fetchImpl(`/api/v1/ai/${connectionId}/explain`, {
    method: "POST",
    headers,
    body: JSON.stringify(params),
  });
}

/** Returns structured suggestions — NOT streaming. */
export function optimizeSql(
  connectionId: string,
  params: AiOptimizeParams,
  opts: AuthOpts
): Promise<ApiResult<AiOptimizeResponse>> {
  return apiCall(`/ai/${connectionId}/optimize`, { method: "POST", body: params, ...opts });
}