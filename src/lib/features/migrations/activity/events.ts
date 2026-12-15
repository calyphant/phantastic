import type { MigrationEventListResponse } from "#lib/api/index.ts";
import { statusEntry } from "#lib/components/badges/status.ts";
import { m } from "#paraglide/messages.js";

// How a governance event reads in the Activity log (Phase 6 task 76, D30). Every member of the
// `GET .../events` union is narrowed on its discriminator and worded from its payload, so no
// event renders as a raw wire value: ids stay out of the line, counts and names stay in. A
// `legacy_unclassified` row is shown as recorded, with its original type and its stored payload
// untouched (C39). The History tab keeps its own generic wording for one migration.

type GovernanceEvent = MigrationEventListResponse["items"][number];

/** One Activity line, whichever shape the log returned. */
export interface ActivityEntry {
  id: string;
  /** The type as recorded: the original type for a legacy row. */
  type: string;
  /** The type in words, for the row's heading. */
  label: string;
  at: string;
  summary: string | null;
  redacted: readonly string[];
  /** True for a legacy row, whose payload the view shows as recorded. */
  recorded: boolean;
  /** The stored payload of a legacy row, untouched. */
  payload?: unknown;
}

/** `migration_apply_failed` reads "Migration apply failed". */
export function eventTypeLabel(type: string): string {
  const words = type.replace(/_/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Every `event_type` the log can be filtered by (D30): one per distinct stored type. */
export const EVENT_TYPES: readonly string[] = [
  "migration_approval_requested",
  "migration_approval_approved",
  "migration_approval_rejected",
  "migration_approval_commented",
  "migration_approval_cancelled",
  "migration_approval_expired",
  "migration_apply_window_created",
  "migration_apply_window_updated",
  "migration_apply_window_deleted",
  "migration_force_applied",
  "migration_force_audit_retention_updated",
  "migration_governance_policy_updated",
  "migration_apply_blocked",
  "migration_apply_failed",
  "migration_promotion_status_changed",
  "migration_promotion_imported",
  "migration_promotion_apply_started",
  "migration_promotion_cancel_requested",
  "migration_promotion_cancelled",
  "migration_promotion_item_already_applied",
  "migration_promotion_item_applying",
  "migration_promotion_item_applied",
  "migration_promotion_item_failed",
  "migration_promotion_applied",
  "migration_promotion_drift_checked",
  "migration_promotion_environment_created",
  "migration_promotion_environment_updated",
  "migration_promotion_environment_deleted",
  "migration_series_created",
  "migration_series_updated",
  "migration_series_deleted",
  "migration_series_archived",
  "migration_series_restored",
  "migration_series_switched",
  "migration_series_rebased",
  "migration_series_merged",
  "migration_split",
  "migration_conflict_detected",
  "migration_conflict_resolved",
  "migration_conflict_converted_to_rename",
  "migration_conflict_ai_explained",
  "external_drift_captured",
  "external_drift_detected",
  "connection_access_changed",
  "drift_scan_failing",
  "legacy_unclassified",
];

function assertNever(value: never): never {
  throw new Error(`Unhandled governance event: ${String(value)}`);
}

/** "1 conflict", "2 conflicts": counts in a summary read in words, singular at one. */
const count = (n: number, singular: string, plural: string) =>
  `${n} ${n === 1 ? singular : plural}`;

const accessReason: Record<string, string> = {
  REPLICA: "replica",
  SESSION_DEFAULT: "session default",
  NO_WRITE_PRIVILEGES: "no write privileges",
};

/** The summary for a stored log event, from its closed payload. */
function logSummary(event: Extract<GovernanceEvent, { event_type: string }>): string | null {
  switch (event.event_type) {
    case "migration_approval_requested": {
      const reasons = event.payload.reasons.filter((reason) => reason.trim().length > 0);
      const head = `Approval requested — ${event.payload.required_approvals} approval${event.payload.required_approvals === 1 ? "" : "s"} required`;
      return reasons.length > 0 ? `${head}: ${reasons.join("; ")}` : head;
    }
    case "migration_approval_approved":
    case "migration_approval_rejected": {
      // A sole member of a one-member workspace may review their own change (2026-12-13):
      // the log says so, so nobody mistakes it for a second reviewer.
      if (event.payload.solo_self_approval) {
        return event.event_type === "migration_approval_approved"
          ? m.approval_solo_self_approved()
          : m.approval_solo_self_rejected();
      }
      return null;
    }
    case "migration_approval_commented":
    case "migration_approval_expired":
    case "migration_apply_window_updated":
    case "migration_apply_window_deleted":
    case "migration_promotion_cancelled":
    case "migration_promotion_item_already_applied":
    case "migration_promotion_item_applying":
    case "migration_promotion_item_applied":
    case "migration_promotion_environment_updated":
    case "migration_promotion_environment_deleted":
    case "migration_series_updated":
    case "migration_conflict_ai_explained":
      return null;
    case "migration_approval_cancelled":
      return event.payload.reason;
    case "migration_apply_window_created":
      return `Window created for ${event.payload.scope}`;
    case "migration_force_audit_retention_updated": {
      const hold = event.payload.retention_hold
        ? "Retention hold placed"
        : "Retention hold released";
      return event.payload.reason ? `${hold}: ${event.payload.reason}` : hold;
    }
    case "migration_force_applied":
      return `Force-applied${event.payload.force_role ? ` by ${event.payload.force_role}` : ""}: ${event.payload.reason}`;
    case "migration_governance_policy_updated":
      return `Policy updated to version ${event.payload.version}`;
    case "migration_apply_blocked":
    case "migration_apply_failed":
      return event.payload.message;
    case "migration_promotion_status_changed":
      return event.payload.message;
    case "migration_promotion_imported":
      return `${count(event.payload.target_migration_ids.length, "migration", "migrations")} imported`;
    case "migration_promotion_apply_started":
      return `${count(event.payload.item_count, "item", "items")}, apply started`;
    case "migration_promotion_item_failed":
      return event.payload.error ?? "Target migration not found";
    case "migration_promotion_applied":
      return `${count(event.payload.item_count, "item", "items")} applied`;
    case "migration_promotion_cancel_requested": {
      const remaining =
        event.payload.remaining_item_count ?? event.payload.remaining_item_ids?.length ?? null;
      return remaining === null ? null : `${count(remaining, "item", "items")} remaining`;
    }
    case "migration_promotion_drift_checked": {
      if (event.payload.status === null) return null;
      const entry = statusEntry("drift", event.payload.status);
      return `Drift check: ${entry?.label() ?? event.payload.status}`;
    }
    case "migration_promotion_environment_created":
      return `Created environment ${event.payload.name}`;
    case "migration_series_created": {
      const copied =
        event.payload.copied_migration_count > 0
          ? `, ${count(event.payload.copied_migration_count, "migration", "migrations")} copied`
          : "";
      return `Created series ${event.payload.name}${copied}`;
    }
    case "migration_series_deleted":
      return `Deleted series ${event.payload.series_name}`;
    case "migration_series_archived":
    case "migration_series_restored": {
      const previous =
        statusEntry("series", event.payload.previous_status)?.label() ??
        event.payload.previous_status;
      const next =
        statusEntry("series", event.payload.new_status)?.label() ?? event.payload.new_status;
      return `${previous} → ${next}`;
    }
    case "migration_series_switched": {
      const warnings =
        event.payload.warnings.length > 0
          ? `, ${count(event.payload.warnings.length, "warning", "warnings")}`
          : "";
      return `Switched series — ${count(event.payload.pending_count, "pending migration", "pending migrations")}${warnings}`;
    }
    case "migration_series_rebased":
      return `${count(event.payload.moved_migration_ids.length, "migration", "migrations")} moved`;
    case "migration_series_merged":
      return event.payload.mode === "squash"
        ? `${count(event.payload.moved_migration_ids.length, "migration", "migrations")} moved, squashed into one`
        : `${count(event.payload.moved_migration_ids.length, "migration", "migrations")} moved`;
    case "migration_conflict_detected":
      return `${count(event.payload.conflict_count, "conflict", "conflicts")} detected`;
    case "migration_conflict_resolved":
      return `${count(event.payload.conflict_count, "conflict", "conflicts")} resolved`;
    case "migration_conflict_converted_to_rename":
      return event.payload.comment ?? "Converted to a rename";
    case "legacy_unclassified":
      return null;
    default:
      return assertNever(event);
  }
}

/** The summary for a socket-frame event, from its data. */
function frameSummary(event: Extract<GovernanceEvent, { event: string }>): string | null {
  switch (event.event) {
    case "migration_split":
      return `${count(event.data.new_migration_ids.length, "new migration", "new migrations")}`;
    case "external_drift_captured":
      return null;
    case "external_drift_detected":
      return `Schema epoch ${event.data.schema_epoch}`;
    case "connection_access_changed": {
      // The wire says "yes" or "no" for write access; the row says it in words (C29).
      const reason = event.data.reason ? accessReason[event.data.reason] : null;
      const word = (value: "yes" | "no") => (value === "yes" ? "allowed" : "blocked");
      return `Write access ${word(event.data.previous)} → ${word(event.data.current)}${reason ? ` (${reason})` : ""}`;
    }
    case "drift_scan_failing":
      return `Drift scan failing — ${event.data.error}, ${count(event.data.consecutive_failures, "consecutive failure", "consecutive failures")}`;
    default:
      return assertNever(event);
  }
}

export function activityEntry(event: GovernanceEvent): ActivityEntry {
  if ("event_type" in event) {
    const legacy = event.event_type === "legacy_unclassified";
    const type = legacy ? event.recorded_event_type : event.event_type;
    return {
      id: event.id,
      type,
      label: eventTypeLabel(type),
      at: event.created_at,
      summary: logSummary(event),
      redacted: event.redacted_fields,
      recorded: legacy,
      ...(legacy ? { payload: event.payload } : {}),
    };
  }
  return {
    id: event.event_id,
    type: event.event,
    label: eventTypeLabel(event.event),
    at: event.emitted_at,
    summary: frameSummary(event),
    redacted: [],
    recorded: false,
  };
}
