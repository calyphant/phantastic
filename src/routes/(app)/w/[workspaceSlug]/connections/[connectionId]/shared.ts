// Shared helpers for the connection detail route family.

import type {
  ApiFailure,
  ConnectionBaselineState,
  ConnectionReonboardBaselineFailureType,
  ConnectionRetryBaselineFailureType,
  ConnectionStatus,
} from "#lib/api/index.ts";

// ─── Cross-component context ───────────────────────────────────────────────
// The layout fetches the workspace security policy once (best-effort — GET is
// owner-only, so non-owners simply never populate this) and shares it via
// context so the overview page can render the combined trust-chain display
// without a second fetch.

export const WORKSPACE_SECURITY_POLICY_CONTEXT_KEY = "connection:workspace-security-policy";

// ─── Status display ────────────────────────────────────────────────────────

export function connectionStatusColor(s: ConnectionStatus | string | undefined): string {
  if (s === "active") return "var(--success)";
  if (s === "sleeping") return "var(--warning)";
  if (s === "degraded") return "var(--warning)";
  if (s === "unreachable") return "var(--error)";
  return "var(--text-muted)";
}

export function connectionStatusLabel(s: ConnectionStatus | string | undefined): string {
  if (s === "active") return "Active";
  if (s === "sleeping") return "Sleeping";
  if (s === "degraded") return "Degraded";
  if (s === "unreachable") return "Unreachable";
  return "Unknown";
}

// ─── Baseline lifecycle ────────────────────────────────────────────────────

export function canManageBaseline(role: string | undefined | null): boolean {
  return role === "owner" || role === "admin";
}

const BASELINE_ERROR_MESSAGES: Record<
  NonNullable<ConnectionBaselineState["last_error_code"]>,
  string
> = {
  INTROSPECTION_TIMEOUT:
    "Baseline introspection timed out. The database may be slow to respond or waking up — try retrying.",
  INTROSPECTION_UNAVAILABLE:
    "Baseline introspection couldn't run — the database was unreachable at the time.",
  TARGET_SCHEMA_MISSING:
    "The target schema no longer exists on this database. Verify the connection and retry.",
  INTROSPECTION_INCOMPLETE:
    "Baseline introspection didn't finish capturing the full schema. Retry to try again.",
  INTROSPECTION_INCONSISTENT:
    "Baseline introspection produced inconsistent results, likely due to concurrent schema changes. Retry once the database is stable.",
  MISSING_EXPLICIT_BASELINE_MARKER:
    "No explicit baseline marker was found for this connection's migration lineage.",
  LINEAGE_BASELINE_INVARIANT_VIOLATION:
    "The migration lineage violates a baseline invariant. This usually requires an operator re-onboard.",
  CONNECTION_NOT_FOUND: "The connection could not be found.",
  CONNECTION_BASELINE_REQUIRED:
    "This connection requires a baseline before migrations or schema edits are available.",
};

/** Human-readable message for a baseline_state, preferring the coded message over free text. */
export function baselineErrorMessage(state: ConnectionBaselineState | null | undefined): string {
  if (!state) return "Baseline status unavailable.";
  if (state.last_error_code) return BASELINE_ERROR_MESSAGES[state.last_error_code];
  if (state.last_error) return state.last_error;
  return "Baseline initialization hasn't completed yet.";
}

// ─── Failure classification ────────────────────────────────────────────────
// Mirrors the connection API client's classify*Failure conventions.

function detailObject(failure: ApiFailure): Record<string, unknown> | null {
  const d = failure.error.detail;
  return d && typeof d === "object" && !Array.isArray(d)
    ? (d as unknown as Record<string, unknown>)
    : null;
}

/** Human-readable message from the failure, preferring the domain detail. */
export function failureMessage(failure: ApiFailure): string {
  const d = detailObject(failure);
  if (d && typeof d.message === "string" && d.message) return d.message;
  if (typeof failure.error.detail === "string" && failure.error.detail) return failure.error.detail;
  return failure.error.error || "Request failed.";
}

export interface BaselineActionOutcome {
  title: string;
  message: string;
}

const RETRY_BASELINE_MESSAGES: Record<ConnectionRetryBaselineFailureType, string> = {
  auth_missing: "You need to sign in again to do this.",
  token_expired: "Your session expired. Sign in again to continue.",
  auth_invalid: "Your session is invalid. Sign in again to continue.",
  share_guest_forbidden: "Guests on a shared link can't manage baseline initialization.",
  insufficient_role: "You need an owner or admin role to retry baseline initialization.",
  connection_not_found: "This connection no longer exists.",
  unknown: "Something went wrong retrying the baseline.",
};

export function classifyRetryBaselineOutcome(
  kind: ConnectionRetryBaselineFailureType,
  failure: ApiFailure,
): BaselineActionOutcome {
  return { title: "Retry failed", message: RETRY_BASELINE_MESSAGES[kind] ?? failureMessage(failure) };
}

const REONBOARD_BASELINE_MESSAGES: Record<ConnectionReonboardBaselineFailureType, string> = {
  auth_missing: "You need to sign in again to do this.",
  token_expired: "Your session expired. Sign in again to continue.",
  auth_invalid: "Your session is invalid. Sign in again to continue.",
  share_guest_forbidden: "Guests on a shared link can't re-onboard a connection's baseline.",
  insufficient_role: "You need an owner or admin role to re-onboard a baseline.",
  connection_not_found: "This connection no longer exists.",
  validation: "Reason must be between 8 and 2000 characters.",
  unknown: "Something went wrong re-onboarding the baseline.",
};

export function classifyReonboardBaselineOutcome(
  kind: ConnectionReonboardBaselineFailureType,
  failure: ApiFailure,
): BaselineActionOutcome {
  return { title: "Re-onboard failed", message: REONBOARD_BASELINE_MESSAGES[kind] ?? failureMessage(failure) };
}

export function validateReonboardReason(reason: string): string | null {
  const trimmed = reason.trim();
  if (trimmed.length < 8 || reason.length > 2000) return "Reason must be 8-2000 characters.";
  return null;
}
