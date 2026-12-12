import type { MigrationRolloutDiagnosticsResponse } from "#lib/api/index.ts";
import { riskEntry } from "#lib/components/badges/risk.ts";
import { formatAbsolute } from "#lib/domain/format/time.ts";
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

/** A finding's fields as shown, in the server's order: its id first, then every set scalar that
 * says what it is about. The workspace and connection ids are the report's scope, not the
 * finding, so they are left out; objects (a lease body) and arrays (a policy's errors) are left
 * out too, since they have no one-line reading. Field names are shown as human labels from the
 * contract's own wording; a key this build does not know keeps its wire name, never a guessed
 * summary. Timestamps are formatted (C26), never a raw ISO string; risk and severity values
 * are worded with the mappings the console already has.
 */
export interface FindingDetail {
  /** The field, as the contract names it. */
  key: string;
  /** The field's human label. */
  label: string;
  /** The value as shown. */
  value: string;
  /** The raw ISO string behind a formatted timestamp, for the `<time datetime>`. */
  datetime?: string;
  /** Identifiers and checksums render in the mono face. */
  mono: boolean;
}

const FIELD_LABELS: Record<string, () => string> = {
  id: m.governance_diag_field_id,
  approval_request_id: m.governance_diag_field_approval_request_id,
  expires_at: m.governance_diag_field_expires_at,
  active_series_id: m.governance_diag_field_active_series_id,
  reason: m.governance_diag_field_reason,
  series_id: m.governance_diag_field_series_id,
  policy_id: m.governance_diag_field_policy_id,
  migration_id: m.governance_diag_field_migration_id,
  parent_id: m.governance_diag_field_parent_id,
  boundary: m.governance_diag_field_boundary,
  created_at: m.governance_diag_field_created_at,
  conflict_severity: m.governance_diag_field_conflict_severity,
  risk_level: m.governance_diag_field_risk_level,
  event_id: m.governance_diag_field_event_id,
  notification_id: m.governance_diag_field_notification_id,
  status: m.governance_diag_field_status,
  actual_tail_checksum: m.governance_diag_field_actual_tail_checksum,
  actual_tail_migration_id: m.governance_diag_field_actual_tail_migration_id,
  cached_tail_checksum: m.governance_diag_field_cached_tail_checksum,
  cached_tail_migration_id: m.governance_diag_field_cached_tail_migration_id,
  error: m.governance_diag_field_error,
  promotion_run_id: m.governance_diag_field_promotion_run_id,
  updated_at: m.governance_diag_field_updated_at,
  retention_days: m.governance_diag_field_retention_days,
  type: m.governance_diag_field_type,
};

/** A notification's delivery status, worded; a value this build does not know is shown as given. */
function notificationStatusLabel(status: string): string {
  if (status === "pending") return m.governance_diag_status_pending();
  if (status === "sent") return m.governance_diag_status_sent();
  if (status === "failed") return m.governance_diag_status_failed();
  if (status === "dead_lettered") return m.governance_diag_status_dead_lettered();
  if (status === "cancelled") return m.governance_diag_status_cancelled();
  return status;
}

/** A retention finding's kind, worded; a value this build does not know is shown as given. */
function retentionTypeLabel(type: string): string {
  if (type === "migration_event") return m.governance_diag_type_migration_event();
  if (type === "bundle_export") return m.governance_diag_type_bundle_export();
  if (type === "force_apply_audit") return m.governance_diag_type_force_apply_audit();
  return type;
}

/** A conflict's severity, worded with the messages the conflicts view already uses. */
function conflictSeverityLabel(severity: string): string {
  if (severity === "info") return m.migrations_severity_info();
  if (severity === "ordering") return m.migrations_severity_ordering();
  if (severity === "review_required") return m.migrations_severity_review();
  if (severity === "hard_block") return m.migrations_severity_hard_block();
  return severity;
}

export function findingDetails(
  item: Record<string, unknown>,
  locale: string
): FindingDetail[] {
  const shown: FindingDetail[] = [];
  for (const [key, value] of Object.entries(item)) {
    if (key === "workspace_id" || key === "connection_id") continue;
    if (value === null || value === undefined) continue;
    if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
      continue;
    }
    const label = FIELD_LABELS[key]?.() ?? key;
    const mono = key === "id" || key.endsWith("_id") || key.endsWith("checksum");
    if (typeof value === "string" && key.endsWith("_at")) {
      const formatted = formatAbsolute(value, undefined, locale);
      shown.push({
        key,
        label,
        value: formatted ?? value,
        ...(formatted ? { datetime: value } : {}),
        mono: false,
      });
    } else if (key === "risk_level" && typeof value === "string") {
      shown.push({ key, label, value: riskEntry(value).entry.label(), mono: false });
    } else if (key === "conflict_severity" && typeof value === "string") {
      shown.push({ key, label, value: conflictSeverityLabel(value), mono: false });
    } else if (key === "status" && typeof value === "string") {
      shown.push({ key, label, value: notificationStatusLabel(value), mono: false });
    } else if (key === "type" && typeof value === "string") {
      shown.push({ key, label, value: retentionTypeLabel(value), mono: false });
    } else {
      shown.push({ key, label, value: String(value), mono });
    }
  }
  const id = shown.findIndex((detail) => detail.key === "id");
  if (id > 0) {
    const [row] = shown.splice(id, 1);
    shown.unshift(row);
  }
  return shown;
}
