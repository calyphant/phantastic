import type { MigrationRolloutDiagnosticsResponse } from "#lib/api/index.ts";
import { m } from "#paraglide/messages.js";

// Rollout diagnostics (Phase 6 task 55). The report is a closed object of twelve checks, each a
// `{count, items}` bucket; every finding carries its own id plus the fields of its kind, so the
// view lists a finding by id and the fields that say what it is about, never a guessed summary.

export type DiagnosticCheckKey = keyof MigrationRolloutDiagnosticsResponse["checks"];

export const DIAGNOSTIC_CHECKS: { key: DiagnosticCheckKey; label: () => string }[] = [
  { key: "orphaned_series_ids", label: m.governance_diag_orphaned_series_ids },
  {
    key: "expired_approvals_not_marked_expired",
    label: m.governance_diag_expired_approvals_not_marked_expired,
  },
  {
    key: "malformed_schema_change_metadata",
    label: m.governance_diag_malformed_schema_change_metadata,
  },
  {
    key: "missing_approval_records_for_review_required_migrations",
    label: m.governance_diag_missing_approval_records_for_review_required_migrations,
  },
  { key: "invalid_parent_chains", label: m.governance_diag_invalid_parent_chains },
  { key: "stale_apply_leases", label: m.governance_diag_stale_apply_leases },
  {
    key: "promotion_runs_stuck_non_terminal",
    label: m.governance_diag_promotion_runs_stuck_non_terminal,
  },
  { key: "governance_policies_invalid", label: m.governance_diag_governance_policies_invalid },
  {
    key: "migration_event_backfill_boundaries",
    label: m.governance_diag_migration_event_backfill_boundaries,
  },
  {
    key: "notification_outbox_failures_phase7_events",
    label: m.governance_diag_notification_outbox_failures_phase7_events,
  },
  { key: "projection_cache_stale", label: m.governance_diag_projection_cache_stale },
  { key: "retention_exceeded", label: m.governance_diag_retention_exceeded },
];

/**
 * A finding's fields as shown, in the server's order: its id first, then every set scalar that
 * says what it is about. The workspace and connection ids are the report's scope, not the
 * finding, so they are left out; objects (a lease body) are left out too, since they have no
 * one-line reading.
 */
export function findingDetails(item: Record<string, unknown>): [string, string][] {
  const shown: [string, string][] = [];
  for (const [key, value] of Object.entries(item)) {
    if (key === "workspace_id" || key === "connection_id") continue;
    if (value === null || value === undefined) continue;
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      shown.push([key, String(value)]);
    }
  }
  const id = shown.findIndex(([key]) => key === "id");
  if (id > 0) {
    const [row] = shown.splice(id, 1);
    shown.unshift(row);
  }
  return shown;
}
