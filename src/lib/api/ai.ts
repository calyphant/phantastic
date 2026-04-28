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
 *
 * ── IMPORTANT: URL construction ───────────────────────────────────────────────
 * generateSql() and explainSql() bypass apiCall() to accept text/event-stream.
 * They MUST NOT hardcode /api/v1 — that prefix is already in the BASE constant
 * from transport.ts. Use the PUBLIC_API_BASE_URL env var directly and append
 * /api/v1 exactly once via the shared SSE_BASE constant below.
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

// ── SSE base — used ONLY by the two streaming functions below ──────────────────
// transport.ts's BASE already appends /api/v1, but the streaming functions
// call fetch() directly, so they construct the URL themselves from scratch.
// Always derive from the same PUBLIC_API_BASE_URL to stay consistent.
const SSE_BASE =
  (import.meta.env.PUBLIC_API_BASE_URL ?? "").replace(/\/$/, "") + "/api/v1";

export function getAiStatus(opts: AuthOpts): Promise<ApiResult<AiStatus>> {
  return apiCall("/ai/status", opts);
}

export function getAiQuota(opts: AuthOpts): Promise<ApiResult<AiQuota>> {
  return apiCall("/ai/quota", opts);
}

/**
 * Streams SQL generation. Returns raw fetch Response — caller parses SSE frames.
 *
 * Frame shape: data: {"type":"chunk","text":"..."} | {"type":"done"} | {"type":"error","error":"..."}
 *
 * Prerequisites:
 *   1. Check getAiQuota() — show upgrade prompt if remaining === 0.
 *   2. Schema cache must be synced (400 "schema cache not ready" if not).
 */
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
  // NOTE: SSE_BASE already contains /api/v1 — do NOT add it again here.
  return fetchImpl(`${SSE_BASE}/ai/${connectionId}/sql`, {
    method: "POST",
    headers,
    body: JSON.stringify(params),
  });
}

/**
 * Streams SQL explanation. Returns raw fetch Response — caller parses SSE frames.
 *
 * Same frame shape and prerequisites as generateSql().
 */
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
  // NOTE: SSE_BASE already contains /api/v1 — do NOT add it again here.
  return fetchImpl(`${SSE_BASE}/ai/${connectionId}/explain`, {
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