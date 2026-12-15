import type { DriftStatusResponse } from "#lib/api/index.ts";
import { m } from "#paraglide/messages.js";

// Drift (Phase 6 tasks 53 and 54, D22). The banner reads the policy's `drift` block: a scan that
// never ran is unknown, not clean; a failing scan is not being checked; drift found and not yet
// adopted is the actionable state. Detected drift wins over a failing scan, because there is
// something to adopt.

export type DriftState = "detected" | "failing" | "never-scanned" | "clean" | "unknown";

/** The banner's state for a drift block, or "unknown" when the server sent none. */
export function driftState(drift: DriftStatusResponse | null | undefined): DriftState {
  if (!drift) return "unknown";
  // Every field is optional on the wire; a missing one is the same as null — unknown, not clean.
  if (drift.detected_at ?? null) return "detected";
  if ((drift.consecutive_failures ?? 0) > 0 && (drift.last_error ?? null) !== null)
    return "failing";
  if ((drift.last_scan_at ?? null) === null) return "never-scanned";
  return "clean";
}

/** The words for a scan failure, typed over the closed `last_error` enum (D22). */
export function driftErrorLabel(error: NonNullable<DriftStatusResponse["last_error"]>): string {
  const labels: Record<NonNullable<DriftStatusResponse["last_error"]>, () => string> = {
    TIMEOUT: m.governance_drift_error_timeout,
    UNREACHABLE: m.governance_drift_error_unreachable,
    TLS_FAILED: m.governance_drift_error_tls_failed,
    AUTH_FAILED: m.governance_drift_error_auth_failed,
    BLOCKED_HOST: m.governance_drift_error_blocked_host,
    NO_URL: m.governance_drift_error_no_url,
    SCAN_FAILED: m.governance_drift_error_scan_failed,
  };
  return labels[error]();
}
