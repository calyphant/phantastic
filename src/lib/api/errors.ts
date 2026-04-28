/**
 * src/lib/api/errors.ts
 *
 * Utilities for turning ApiError into actionable UI state.
 *
 * The backend always returns a machine-readable `code` alongside a
 * human-readable `error` string. Use `code` to drive UI logic (redirect,
 * show upgrade modal, disable button) and `error` or `toUserMessage()`
 * for display copy.
 *
 * Usage:
 *
 *   const result = await connections.createConnection(params, { token });
 *   if (!result.ok) {
 *     const action = getErrorAction(result.error);
 *     if (action === 'upgrade') showUpgradeModal();
 *     pushToast({ level: 'error', title: toUserMessage(result.error) });
 *     return;
 *   }
 */

import type { ApiError, ApiErrorCode, ApiResult } from "./transport.js";
import type { ConnectionTestResponse } from "./types.js";

// ─── User-facing message copy ─────────────────────────────────────────────────

const CODE_MESSAGES: Partial<Record<ApiErrorCode, string>> = {
  NOT_FOUND: "That resource no longer exists.",
  CONFLICT: "A conflict occurred — the resource may already exist or be in use.",
  SCHEMA_CONFLICT: "A schema conflict was detected. Another user may have edited this schema.",
  FORBIDDEN: "You don't have permission to do that.",
  UNAUTHENTICATED: "Your session has expired. Please sign in again.",
  VALIDATION_ERROR: "Some fields have errors. Please review and try again.",
  DATABASE_UNREACHABLE: "The database connection failed. Please check the connection settings.",
  MIGRATION_FAILED: "The migration failed to execute. Check the SQL for errors.",
  TIER_LIMIT_EXCEEDED: "This feature requires a plan upgrade.",
  BACKUP_FAILED: "The backup operation failed. Please try again.",
  AI_PROVIDER_ERROR: "The AI service is temporarily unavailable. Please try again.",
  RATE_LIMITED: "Too many requests. Please wait a moment before trying again.",
  INSUFFICIENT_PRIVILEGES: "Your database role doesn't have the required privileges.",
  READ_ONLY_CONNECTION: "This connection is read-only. Write operations are disabled.",
  INTERNAL_ERROR: "An unexpected server error occurred. Please try again.",
  // FIX: was missing — NETWORK_ERROR is set client-side in transport.ts catch block
  NETWORK_ERROR: "Network request failed. Please check your internet connection.",
};

/**
 * Returns a user-friendly error message.
 * Prefers the server's `error` string but falls back to a code-based copy.
 */
export function toUserMessage(err: ApiError): string {
  // The server's own `error` string is human-readable — use it when available
  if (err.error && err.code !== "HTTP_ERROR" && err.code !== "INTERNAL_ERROR") {
    return err.error;
  }
  return CODE_MESSAGES[err.code] ?? err.error ?? "An unexpected error occurred.";
}

/**
 * Returns the first field-level validation error message, if any.
 * Useful for displaying inline field errors in forms.
 */
export function getFieldError(err: ApiError, fieldPath: string): string | null {
  if (!err.detail) return null;
  const match = err.detail.find(
    (d) => d.field.toLowerCase().includes(fieldPath.toLowerCase())
  );
  return match?.message ?? null;
}

/**
 * Returns all field-level validation errors as a flat map.
 * Keys are normalized field names (last segment after →).
 *
 * Example:
 *   { "name": "field required", "url": "invalid URL format" }
 */
export function getFieldErrors(err: ApiError): Record<string, string> {
  if (!err.detail) return {};
  return Object.fromEntries(
    err.detail.map((d) => {
      const parts = d.field.split("→").map((s) => s.trim());
      const key = parts[parts.length - 1] ?? d.field;
      return [key, d.message];
    })
  );
}

// ─── Derived UI actions ───────────────────────────────────────────────────────

export type ErrorAction =
  | "reauth"    // 401 — session expired → redirect to login
  | "upgrade"   // 402 — tier limit → show upgrade modal
  | "forbidden" // 403 — show permission error
  | "conflict"  // 409 — optimistic update collision → show diff UI
  | "retry"     // 503/network — transient, worth retrying
  | "report"    // 500 — unhandled server error, show request_id
  | "none";     // handled, no special action needed

/** Derive the UI action from an error. Drive modal/redirect logic from this. */
export function getErrorAction(err: ApiError): ErrorAction {
  if (err.code === "UNAUTHENTICATED" || err.status === 401) return "reauth";
  if (err.code === "TIER_LIMIT_EXCEEDED" || err.status === 402) return "upgrade";
  if (err.code === "FORBIDDEN" || err.code === "INSUFFICIENT_PRIVILEGES" || err.code === "READ_ONLY_CONNECTION") return "forbidden";
  if (err.code === "CONFLICT" || err.code === "SCHEMA_CONFLICT" || err.status === 409) return "conflict";
  if (err.code === "DATABASE_UNREACHABLE" || err.code === "NETWORK_ERROR" || err.status === 503) return "retry";
  if (err.code === "INTERNAL_ERROR" || err.status === 500) return "report";
  return "none";
}

/** Maps an ApiError to the toast level for pushToast(). */
export function toToastLevel(err: ApiError): "error" | "warning" {
  if (err.status === 409 || err.code === "SCHEMA_CONFLICT") return "warning";
  if (err.code === "RATE_LIMITED") return "warning";
  return "error";
}

/** Returns true if the error is a network-level failure (offline, DNS). */
export function isNetworkError(err: ApiError): boolean {
  return err.code === "NETWORK_ERROR" || err.status === 0;
}

/** Returns the request ID for inclusion in bug reports. */
export function getRequestId(err: ApiError): string | null {
  return err.requestId;
}

// ─── Connection test helper ───────────────────────────────────────────────────

/**
 * Safe guard for testConnection() callers.
 *
 * IMPORTANT: result.ok === true does NOT mean the DB is reachable.
 * The transport layer returns ok:true for any 2xx response, but the connection
 * test endpoint can return HTTP 200 with success:false when the DB is unreachable.
 *
 * This helper enforces both checks in one place so future callers can't
 * accidentally only guard on result.ok:
 *
 *   const result = await connections.testConnection({ url }, { token });
 *   if (!isConnectionReachable(result)) {
 *     const errMsg = result.ok ? result.data.error : toUserMessage(result.error);
 *     showError(errMsg ?? "Connection failed");
 *     return;
 *   }
 *   // result.data.success is guaranteed true here
 */
export function isConnectionReachable(
  result: ApiResult<ConnectionTestResponse>
): result is { ok: true; data: ConnectionTestResponse & { success: true } } & typeof result {
  return result.ok && result.data.success === true;
}