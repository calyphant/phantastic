import type {
  BackupsBackupRecord,
  BackupsGetBackupResponse,
  BackupsHealthCheck,
  BackupsHealthCheckOutcome,
  BackupsHealthResponse,
  BackupsRestoreProposalAction,
  BackupsRestoreSessionState,
  BackupsStatus,
} from "$lib/api/types";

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
  /** Amber-warning display strings from the worker's privilege check. */
  privilegeWarnings: string[];
  /** ISO 8601 timestamp the last lite health check found the object missing. */
  unreachableSince: string | null;
}

/**
 * Extends BackupViewModel with fields only available on GET /{conn}/{id}:
 * pinned storage location + snapshot metadata captured on completion.
 * `storagePool` derives the two-pool disambiguation the doc calls out —
 * null storage_id means the Calyphant-managed pool; non-null means BYO-S3.
 */
export interface BackupDetailViewModel extends BackupViewModel {
  connectionId: string;
  tableCount: number | null;
  rowCountTotal: number | null;
  pgVersion: string | null;
  storagePool: "managed" | "byo_s3";
  storageId: string | null;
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

// Shared shape for anything that projects as a "backup row" — list rows and
// the detail response both satisfy this, so status/capability/blocker
// derivation runs once regardless of which endpoint fed it.
type BackupRecordProjection = Pick<
  BackupsBackupRecord,
  | "id"
  | "label"
  | "format"
  | "status"
  | "size_bytes"
  | "part_count"
  | "total_rows"
  | "schema_version"
  | "sealed_at"
  | "error"
  | "created_at"
  | "completed_at"
  | "privilege_warnings"
  | "unreachable_since"
>;

export function toBackupViewModel(record: BackupsBackupRecord): BackupViewModel {
  return buildBackupViewModel(record);
}

function buildBackupViewModel(record: BackupRecordProjection): BackupViewModel {
  const status = toBackupStatusView(record.status as BackupsStatus | string);
  const sealed = record.sealed_at !== null;
  const completed = status.kind === "completed";
  const inProgress = status.kind === "pending" || status.kind === "running";
  const privilegeWarnings = record.privilege_warnings ?? [];
  const unreachableSince = record.unreachable_since ?? null;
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
  // Two informational blockers — surfaced as amber, never as failures, per
  // doc: privilege_warnings are display strings, unreachable_since travels
  // with health lite outcomes and never turns "completed" into "failed".
  if (privilegeWarnings.length > 0) {
    blockers.push({
      code: "privilege_warnings",
      label:
        privilegeWarnings.length === 1
          ? "1 privilege warning"
          : `${privilegeWarnings.length} privilege warnings`,
      message: privilegeWarnings.join(" "),
    });
  }
  if (unreachableSince !== null) {
    blockers.push({
      code: "backup_unreachable",
      label: "Backup unreachable",
      message: `Last verified object was missing since ${unreachableSince}.`,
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
      // Never let the frontend offer restore against an object the lite check
      // already knows has drifted — the download would 404 and the restore
      // would fail loudly at the worker. Unreachable rows can still be
      // deleted (to clean up the row) or diffed against another completed
      // backup, but not restored/downloaded/drilled.
      canRestore: completed && unreachableSince === null,
      canDelete: completed || status.kind === "failed",
      canDiff: completed,
      canDrill: completed && record.format === "sql" && unreachableSince === null,
      isSealed: sealed,
      isInProgress: inProgress,
    },
    blockers,
    privilegeWarnings,
    unreachableSince,
  };
}

export function toBackupDetailViewModel(
  record: BackupsGetBackupResponse
): BackupDetailViewModel {
  const base = buildBackupViewModel(record);
  return {
    ...base,
    connectionId: record.connection_id,
    tableCount: record.table_count,
    rowCountTotal: record.row_count_total,
    pgVersion: record.pg_version,
    storagePool: record.storage_id === null ? "managed" : "byo_s3",
    storageId: record.storage_id,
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
