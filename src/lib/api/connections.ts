/**
 * src/lib/api/connections.ts
 *
 * PostgreSQL connection management.
 *
 * Key rules:
 *
 * 1. testConnection() does NOT save. Use createConnection() to persist.
 *    `success: false` in TestResponse is NOT an HTTP error — always check
 *    the `error` string even when the call succeeds (result.ok === true).
 *
 * 2. keep_alive_enabled is a paid feature. Free-tier connections will get 403
 *    with code READ_ONLY_CONNECTION / TIER_LIMIT_EXCEEDED if you try to set it.
 *
 * 3. Deleting a connection scrubs the encrypted URL from storage immediately.
 *
 * 4. Call heartbeat() every ~4 minutes while the tab is visible to prevent
 *    cloud databases (Neon, Supabase) from sleeping. This is fire-and-forget —
 *    it returns 202 immediately and pings in the background via Redis cache
 *    (no Fernet decryption overhead).
 *
 * 5. `status` field values: active | sleeping | unreachable | degraded
 *    Show status-pill UI component accordingly.
 */

import { apiCall } from "./transport.js";
import type { ApiResult, RequestOptions } from "./transport.js";
import type {
  ConnectionTestResponse,
  ConnectionTestParams,
  ConnectionResponse,
  ConnectionsListResponse,
  CreateConnectionParams,
  UpdateConnectionParams,
} from "./types.js";

type AuthOpts = Pick<RequestOptions, "token" | "fetchImpl">;

// ─── Test ─────────────────────────────────────────────────────────────────────

/**
 * Test a PostgreSQL URL without persisting it.
 * IMPORTANT: result.ok === true does NOT mean the DB is reachable.
 * Always check result.data.success and result.data.error separately.
 */
export function testConnection(
  params: ConnectionTestParams,
  opts: AuthOpts
): Promise<ApiResult<ConnectionTestResponse>> {
  return apiCall("/connections/test", { method: "POST", body: params, ...opts });
}

// ─── CRUD ─────────────────────────────────────────────────────────────────────

/** Test and persist a named connection in one step. Returns 422 if test fails. */
export function createConnection(
  params: CreateConnectionParams,
  opts: AuthOpts
): Promise<ApiResult<ConnectionResponse>> {
  return apiCall("/connections", { method: "POST", body: params, ...opts });
}

export function listConnections(
  opts: AuthOpts,
  paginationParams?: { limit?: number; offset?: number }
): Promise<ApiResult<ConnectionsListResponse>> {
  const qs = paginationParams
    ? `?${new URLSearchParams(
        Object.entries(paginationParams)
          .filter(([, v]) => v !== undefined)
          .map(([k, v]) => [k, String(v)])
      ).toString()}`
    : "";
  return apiCall(`/connections${qs}`, opts);
}

export function getConnection(
  connectionId: string,
  opts: AuthOpts
): Promise<ApiResult<ConnectionResponse>> {
  return apiCall(`/connections/${connectionId}`, opts);
}

export function updateConnection(
  connectionId: string,
  params: UpdateConnectionParams,
  opts: AuthOpts
): Promise<ApiResult<ConnectionResponse>> {
  return apiCall(`/connections/${connectionId}`, { method: "PATCH", body: params, ...opts });
}

/** Soft-delete. Scrubs the encrypted URL from storage. */
export function deleteConnection(
  connectionId: string,
  opts: AuthOpts
): Promise<ApiResult<undefined>> {
  return apiCall(`/connections/${connectionId}`, { method: "DELETE", ...opts });
}

// ─── Keep-Alive / Health ──────────────────────────────────────────────────────

/** Manual keep-alive ping. Updates `status` field. */
export function pingConnection(
  connectionId: string,
  opts: AuthOpts
): Promise<ApiResult<{ success: boolean; message: string }>> {
  return apiCall(`/connections/${connectionId}/ping`, { method: "POST", ...opts });
}

/**
 * Fire-and-forget heartbeat — returns 202 immediately, pings in background.
 * Call every ~4 minutes while the user's tab is visible to keep cloud DBs awake.
 */
export function heartbeatConnection(
  connectionId: string,
  opts: AuthOpts
): Promise<ApiResult<{ status: "acknowledged" }>> {
  return apiCall(`/connections/${connectionId}/heartbeat`, { method: "POST", ...opts });
}

/** Re-test and update stored metadata (version, capabilities, provider). */
export function refreshConnection(
  connectionId: string,
  opts: AuthOpts
): Promise<ApiResult<ConnectionResponse>> {
  return apiCall(`/connections/${connectionId}/refresh`, { method: "POST", ...opts });
}
