import { isApiError, roleRefusalOf } from "./errors";
import type { BackupErrorResponse } from "./generated/types.gen";

// Exhaustive classifier for backup, drill, schedule, restore-session and BYO-S3 storage failures
// (Phase 8 D3, D6, D18, Q102). Every literal in `BackupErrorCode` is mapped at compile time so a
// backend enum addition fails `pnpm check` until placed; unknown runtime codes fall through to
// `other` preserving the server message (C43).

export type BackupErrorCode = BackupErrorResponse["code"];

export interface BackupSuggestedDeletion {
  backupId: string;
  label: string;
  sizeBytes: number | null;
  createdAt: string | null;
}

export interface BackupRecoveryWindow {
  oldest: string | null;
  newest: string | null;
}

export interface BackupAdmissionDetail {
  estimatedSizeBytes: number | null;
  maxObjectSizeBytes: number | null;
  estimatedParts: number | null;
  maxParts: number | null;
  currentUsageBytes: number | null;
  limitBytes: number | null;
  suggestedDeletions: BackupSuggestedDeletion[];
  recoveryWindowAfter: BackupRecoveryWindow | null;
}

export type BackupFailure =
  | {
      kind: "admission";
      code: BackupErrorCode;
      message: string;
      status: number;
      admission: BackupAdmissionDetail;
    }
  | {
      kind: "delete_partial";
      code: "STORAGE_DELETE_FAILED";
      message: string;
      failedParts: number | null;
    }
  | {
      kind: "lease_unavailable";
      code: "RESTORE_LEASE_UNAVAILABLE";
      message: string;
    }
  | {
      kind: "proposal_stale";
      code: "RESTORE_PROPOSAL_STALE";
      message: string;
    }
  | {
      kind: "lock_contention";
      code: "RESTORE_LOCK_CONTENTION" | "DATABASE_LOCKED" | "BACKUP_IN_PROGRESS";
      message: string;
    }
  | {
      kind: "table_missing_live";
      code: "RESTORE_TABLE_MISSING_LIVE";
      message: string;
      missingTables: string[];
    }
  | {
      kind: "entitlement";
      code: "ENTITLEMENT_EXCEEDED";
      message: string;
      status: number;
    }
  | {
      kind: "role";
      code: "INSUFFICIENT_ROLE";
      message: string;
      allowedRoles: string[];
    }
  | {
      kind: "access";
      code:
        | "READ_ONLY_CONNECTION"
        | "ACCESS_UNVERIFIED"
        | "API_KEY_SCOPE_INSUFFICIENT"
        | "SHARE_GUEST_FORBIDDEN"
        | "WORKSPACE_CONTEXT_REQUIRED";
      message: string;
      hint: string | null;
    }
  | {
      kind: "rate_limited";
      code: string;
      message: string;
      retryAfter: number | null;
    }
  | {
      kind: "backup_error";
      code: BackupErrorCode;
      message: string;
      status: number;
    }
  | {
      kind: "other";
      code: string;
      message: string;
      status: number;
    };

const BACKUP_ERROR_CODES = {
  NO_WORKSPACE: true,
  BACKUP_FORMAT_INVALID: true,
  BACKUP_FORMAT_UNSUPPORTED: true,
  BACKUP_FILE_MISSING: true,
  BACKUP_PART_INVALID: true,
  BACKUP_REQUEST_INVALID: true,
  SCHEDULE_INTERVAL_TOO_SHORT: true,
  CRON_INVALID: true,
  STORAGE_LIMIT_REACHED: true,
  BACKUP_COUNT_LIMIT_REACHED: true,
  BANDWIDTH_LIMIT_REACHED: true,
  ENTITLEMENT_EXCEEDED: true,
  CONNECTION_NOT_FOUND: true,
  BACKUP_NOT_FOUND: true,
  RESTORE_SESSION_NOT_FOUND: true,
  RESTORE_JOB_NOT_FOUND: true,
  SCHEDULE_NOT_FOUND: true,
  STORAGE_NOT_CONFIGURED: true,
  BACKUP_IN_PROGRESS: true,
  BACKUP_EXCEEDS_OBJECT_SIZE: true,
  BACKUP_EXCEEDS_PART_CEILING: true,
  EXTERNAL_STORAGE_LIMIT_EXCEEDED: true,
  BACKUP_NOT_COMPLETED: true,
  DATABASE_LOCKED: true,
  RESTORE_INITIALIZING: true,
  RESTORE_SESSION_STATE_INVALID: true,
  RESTORE_PROPOSAL_STALE: true,
  IDEMPOTENCY_KEY_REUSED: true,
  RESTORE_SESSION_TRANSITION_INVALID: true,
  RESTORE_LOCK_CONTENTION: true,
  PRE_REWIND_SNAPSHOT_REQUIRED: true,
  REWIND_SIMULATION_UNAVAILABLE: true,
  SCHEMA_RECONCILIATION_REQUIRED: true,
  RESTORE_TABLE_MISSING_LIVE: true,
  BACKUP_IMPORT_TOO_LARGE: true,
  BACKUP_IMPORT_INVALID: true,
  RESTORE_PROPOSAL_INVALID: true,
  RESTORE_DRILL_UNSUPPORTED: true,
  SNAPSHOT_ACK_MISMATCH: true,
  STORAGE_CONFIG_INVALID: true,
  REWIND_ANCHOR_REQUIRED: true,
  CONFLICT_STRATEGY_REQUIRED: true,
  TABLE_FILTER_NOT_ALLOWED: true,
  TABLE_SELECTION_REQUIRED: true,
  RECONCILIATION_INPUT_REQUIRED: true,
  INVALID_CAST_TYPE: true,
  RECREATE_NOT_POSSIBLE: true,
  WORKSPACE_BACKUP_LIMIT_REACHED: true,
  RESTORE_DRILL_RATE_LIMITED: true,
  STORAGE_DELETE_FAILED: true,
  DATABASE_UNREACHABLE: true,
  LIVE_SCHEMA_UNAVAILABLE: true,
  PRE_RESTORE_SNAPSHOT_FAILED: true,
  RESTORE_LEASE_UNAVAILABLE: true,
  HTTP_ERROR: true,
} as const satisfies Record<BackupErrorCode, true>;

const ADMISSION_CODES = new Set<BackupErrorCode>([
  "BACKUP_EXCEEDS_OBJECT_SIZE",
  "BACKUP_EXCEEDS_PART_CEILING",
  "EXTERNAL_STORAGE_LIMIT_EXCEEDED",
  "WORKSPACE_BACKUP_LIMIT_REACHED",
  "STORAGE_LIMIT_REACHED",
  "BACKUP_COUNT_LIMIT_REACHED",
]);

const ACCESS_CODES = new Set([
  "READ_ONLY_CONNECTION",
  "ACCESS_UNVERIFIED",
  "API_KEY_SCOPE_INSUFFICIENT",
  "SHARE_GUEST_FORBIDDEN",
  "WORKSPACE_CONTEXT_REQUIRED",
]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;
const numOrNull = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
const isBackupErrorCode = (code: string): code is BackupErrorCode =>
  Object.hasOwn(BACKUP_ERROR_CODES, code);

function messageOf(body: unknown, detail: Record<string, unknown>, fallback: string): string {
  const b = isRecord(body) ? body : null;
  return text(detail.message) ?? text(b?.error) ?? fallback;
}

function admissionOf(detail: Record<string, unknown>): BackupAdmissionDetail {
  const rawSuggestions = Array.isArray(detail.suggested_deletions)
    ? detail.suggested_deletions
    : [];
  const suggestedDeletions: BackupSuggestedDeletion[] = rawSuggestions.flatMap((item) => {
    if (!isRecord(item)) return [];
    const backupId = text(item.backup_id) ?? text(item.id);
    if (!backupId) return [];
    return [
      {
        backupId,
        label: text(item.label) ?? backupId,
        sizeBytes: numOrNull(item.size_bytes),
        createdAt: text(item.created_at),
      },
    ];
  });

  const rawWindow = isRecord(detail.recovery_window_after) ? detail.recovery_window_after : null;
  const recoveryWindowAfter = rawWindow
    ? { oldest: text(rawWindow.oldest), newest: text(rawWindow.newest) }
    : null;

  return {
    estimatedSizeBytes: numOrNull(detail.estimated_size_bytes),
    maxObjectSizeBytes: numOrNull(detail.max_object_size_bytes),
    estimatedParts: numOrNull(detail.estimated_parts),
    maxParts: numOrNull(detail.max_parts),
    currentUsageBytes: numOrNull(detail.current_usage_bytes),
    limitBytes: numOrNull(detail.limit_bytes),
    suggestedDeletions,
    recoveryWindowAfter,
  };
}

/** Narrow a thrown backup, restore, or storage `ApiError` into a discriminated `BackupFailure`. */
export function classifyBackupFailure(error: unknown): BackupFailure {
  if (!isApiError(error)) {
    const message = error instanceof Error ? error.message : "Unknown backup error";
    return { kind: "other", code: "unknown", message, status: 0 };
  }

  const detail = isRecord(error.detail) ? error.detail : {};
  const message = messageOf(error.body, detail, error.message);

  if (error.status === 429) {
    return {
      kind: "rate_limited",
      code: error.code,
      message,
      retryAfter: error.retryAfter,
    };
  }

  if (error.status === 403 && error.code === "INSUFFICIENT_ROLE") {
    const refusal = roleRefusalOf(error);
    return {
      kind: "role",
      code: "INSUFFICIENT_ROLE",
      message,
      allowedRoles: refusal?.allowed_roles ?? [],
    };
  }

  if (error.status === 403 && ACCESS_CODES.has(error.code)) {
    return {
      kind: "access",
      code: error.code as Extract<BackupFailure, { kind: "access" }>["code"],
      message,
      hint: text(detail.hint),
    };
  }

  if (error.code === "ENTITLEMENT_EXCEEDED") {
    return {
      kind: "entitlement",
      code: "ENTITLEMENT_EXCEEDED",
      message,
      status: error.status,
    };
  }

  if (error.code === "STORAGE_DELETE_FAILED") {
    return {
      kind: "delete_partial",
      code: "STORAGE_DELETE_FAILED",
      message,
      failedParts: numOrNull(detail.failed_parts) ?? numOrNull(detail.failed_part_count),
    };
  }

  if (error.code === "RESTORE_LEASE_UNAVAILABLE") {
    return {
      kind: "lease_unavailable",
      code: "RESTORE_LEASE_UNAVAILABLE",
      message,
    };
  }

  if (error.code === "RESTORE_PROPOSAL_STALE") {
    return {
      kind: "proposal_stale",
      code: "RESTORE_PROPOSAL_STALE",
      message,
    };
  }

  if (
    error.code === "RESTORE_LOCK_CONTENTION" ||
    error.code === "DATABASE_LOCKED" ||
    error.code === "BACKUP_IN_PROGRESS"
  ) {
    return {
      kind: "lock_contention",
      code: error.code,
      message,
    };
  }

  if (error.code === "RESTORE_TABLE_MISSING_LIVE") {
    const rawTables = Array.isArray(detail.missing_tables)
      ? detail.missing_tables
      : Array.isArray(detail.tables)
        ? detail.tables
        : [];
    const missingTables = rawTables.filter(
      (t): t is string => typeof t === "string" && t.length > 0
    );
    return {
      kind: "table_missing_live",
      code: "RESTORE_TABLE_MISSING_LIVE",
      message,
      missingTables,
    };
  }

  if (isBackupErrorCode(error.code) && (ADMISSION_CODES.has(error.code) || error.status === 402)) {
    return {
      kind: "admission",
      code: error.code,
      message,
      status: error.status,
      admission: admissionOf(detail),
    };
  }

  if (isBackupErrorCode(error.code)) {
    return {
      kind: "backup_error",
      code: error.code,
      message,
      status: error.status,
    };
  }

  return {
    kind: "other",
    code: error.code,
    message,
    status: error.status,
  };
}
