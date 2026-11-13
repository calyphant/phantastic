import type {
  BackupsBackupRecord,
  BackupsHealthCheck,
  BackupsHealthCheckOutcome,
  BackupsHealthResponse,
  BackupsRestoreProposalAction,
  BackupsRestoreSessionState,
  BackupsStatus,
} from "#lib/api/types.ts";

/**
 * Backup-domain view models (task 4, per principles.md).
 *
 * Transport DTOs stay snake_case at the API boundary. Everything past this
 * file speaks camelCase capabilities and structured blockers:
 * `{ code, label, message? }` (code + label minimum — never bare strings).
 * Status-to-capability mappings are exhaustive: an unknown backend value
 * produces a typed fallback, never a silent omission.
 */

export interface BackupBlocker {
  code: string;
  label: string;
  message?: string;
}

export type BackupStatusKind =
  "pending" | "running" | "completed" | "failed" | "restored" | "unknown";

export interface BackupStatusView {
  kind: BackupStatusKind;
  label: string;
  /** Raw DTO status for keys/telemetry — UI branches on kind, not this. */
  raw: string;
}

export interface BackupCapabilities {
  canDownload: boolean;
  canRestore: boolean;
  canDelete: boolean;
  canDiff: boolean;
  canDrill: boolean;
  isSealed: boolean;
  isInProgress: boolean;
}

export interface BackupViewModel {
  id: string;
  label: string;
  formatLabel: string;
  sizeBytes: number | null;
  partCount: number;
  totalRows: number | null;
  schemaVersionShort: string | null;
  createdAt: string;
  completedAt: string | null;
  error: string | null;
  status: BackupStatusView;
  capabilities: BackupCapabilities;
  blockers: BackupBlocker[];
}

export function toBackupStatusView(status: string): BackupStatusView {
  switch (status) {
    case "pending":
      return { kind: "pending", label: "Pending", raw: status };
    case "running":
      return { kind: "running", label: "Running", raw: status };
    case "completed":
      return { kind: "completed", label: "Done", raw: status };
    case "failed":
      return { kind: "failed", label: "Failed", raw: status };
    case "restored":
      return { kind: "restored", label: "Restored", raw: status };
    default:
      return { kind: "unknown", label: status || "Unknown", raw: status };
  }
}

function formatLabelFor(format: BackupsBackupRecord["format"]): string {
  switch (format) {
    case "calyph":
      return "Calyphant (.calyph)";
    case "sql":
      return "Plain SQL (.sql)";
    default:
      return String(format);
  }
}

export function toBackupViewModel(record: BackupsBackupRecord): BackupViewModel {
  const status = toBackupStatusView(record.status as BackupsStatus | string);
  const sealed = record.sealed_at !== null;
  const completed = status.kind === "completed";
  const inProgress = status.kind === "pending" || status.kind === "running";
  const blockers: BackupBlocker[] = [];
  if (inProgress) {
    blockers.push({
      code: "backup_in_progress",
      label: "Backup still running",
      message: "Restore, download, and delete unlock once this backup completes.",
    });
  }
  if (status.kind === "failed") {
    blockers.push({
      code: "backup_failed",
      label: "Backup failed",
      message: record.error ?? "See the error detail on the backup.",
    });
  }
  if (status.kind === "unknown") {
    blockers.push({
      code: "unknown_backend_status",
      label: "Unknown backup status",
      message: `The backend reported "${status.raw}" which this UI does not recognize.`,
    });
  }
  return {
    id: record.id,
    label: record.label,
    formatLabel: formatLabelFor(record.format),
    sizeBytes: record.size_bytes,
    partCount: record.part_count,
    totalRows: record.total_rows,
    schemaVersionShort: record.schema_version ? record.schema_version.slice(0, 8) : null,
    createdAt: record.created_at,
    completedAt: record.completed_at,
    error: record.error,
    status,
    capabilities: {
      canDownload: completed,
      canRestore: completed,
      canDelete: completed || status.kind === "failed",
      canDiff: completed,
      canDrill: completed && record.format === "sql",
      isSealed: sealed,
      isInProgress: inProgress,
    },
    blockers,
  };
}

// ── Restore proposal actions ────────────────────────────────────────────────

export type RestoreActionKind = "handpick" | "diff_and_reconcile" | "rewind_then_restore";

export interface RestoreActionView {
  action: RestoreActionKind;
  enabled: boolean;
  title: string;
  reason: string | null;
  maxSeverity: string | null;
}

const RESTORE_ACTION_TITLES: Record<RestoreActionKind, string> = {
  handpick: "Handpick tables",
  diff_and_reconcile: "Reconcile differences",
  rewind_then_restore: "Rewind then restore",
};

export function toRestoreActionViews(actions: BackupsRestoreProposalAction[]): RestoreActionView[] {
  return actions.map((a) => {
    const action = (
      a.action === "handpick" ||
      a.action === "diff_and_reconcile" ||
      a.action === "rewind_then_restore"
        ? a.action
        : "handpick"
    ) as RestoreActionKind;
    return {
      action,
      enabled: a.status === "ready",
      title: RESTORE_ACTION_TITLES[action] ?? String(a.action),
      reason: a.reason,
      maxSeverity: a.max_severity,
    };
  });
}

// ── Health badge ────────────────────────────────────────────────────────────
// Only a full_drill row proves a backup restores; a lite row proves presence
// plus header authenticity and must travel with its caveat.

export type HealthBadgeKind =
  "restores_cleanly" | "present_verified" | "unreachable" | "none" | "unknown";

export interface HealthBadge {
  kind: HealthBadgeKind;
  label: string;
  caveat: string | null;
}

function liteOutcomeToBadge(
  outcome: BackupsHealthCheckOutcome,
  caveat: string | null
): HealthBadge {
  switch (outcome) {
    case "present_verified":
    case "healthy":
      return { kind: "present_verified", label: "Present & verified", caveat };
    case "unreachable":
    case "size_mismatch":
    case "header_invalid":
      return { kind: "unreachable", label: "Unreachable", caveat };
    default:
      return {
        kind: "unknown",
        label: String(outcome),
        caveat,
      };
  }
}

export function toHealthBadge(health: BackupsHealthResponse): HealthBadge {
  const checks: BackupsHealthCheck[] = health.checks ?? [];
  const drill = checks.find((c) => c.kind === "full_drill");
  if (drill) {
    if (drill.outcome === "restore_succeeded") {
      return { kind: "restores_cleanly", label: "Restores cleanly", caveat: null };
    }
    if (drill.outcome === "restore_failed") {
      return { kind: "unreachable", label: "Drill failed", caveat: null };
    }
    return { kind: "unknown", label: String(drill.outcome), caveat: null };
  }
  const lite = checks.find((c) => c.kind === "lite");
  if (lite) return liteOutcomeToBadge(lite.outcome, lite.caveat);
  if (health.unreachable_since !== null && health.unreachable_since !== undefined) {
    return { kind: "unreachable", label: "Unreachable", caveat: null };
  }
  return { kind: "none", label: "Not checked yet", caveat: null };
}

// ── Session states ──────────────────────────────────────────────────────────

export type SessionStateKind = BackupsRestoreSessionState | "unknown";

export function toSessionStateKind(state: string): SessionStateKind {
  switch (state) {
    case "proposed":
    case "preflighted":
    case "snapshot_staged":
    case "snapshot_downloaded":
    case "applying":
    case "applied":
    case "needs_decision":
    case "committed":
    case "aborted":
    case "aborted_snapshot_expired":
    case "recovery_required":
      return state;
    default:
      return "unknown";
  }
}

/** Terminal states: the wizard must not offer further transitions. */
export function isSessionTerminal(state: SessionStateKind): boolean {
  return (
    state === "committed" ||
    state === "aborted" ||
    state === "aborted_snapshot_expired" ||
    state === "recovery_required"
  );
}
