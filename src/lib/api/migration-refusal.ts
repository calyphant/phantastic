import { isApiError } from "./errors";
import type { MigrationErrorResponse, MigrationGovernanceErrorCode } from "./generated/types.gen";

// The refusals of the migrations routes outside the apply family (Phase 6 task 16, D31): the
// governance envelope (`MigrationGovernanceErrorCode`) and the plain one (`MigrationErrorResponse`).
// Each map is typed over its enum, so a code the backend adds fails `pnpm check` until it is
// placed. A code from a newer server than this build still shows the body's `error` text by
// status, never "Something went wrong".

export type MigrationErrorCode = MigrationErrorResponse["code"];

/** Where the UI puts a refusal. */
export type RefusalKind =
  | "not_found"
  | "role"
  | "stale"
  | "conflict"
  | "gate"
  | "invalid"
  | "busy"
  | "quota"
  | "unavailable";

const GOVERNANCE = {
  MIGRATION_NOT_FOUND: "not_found",
  CONNECTION_NOT_FOUND: "not_found",
  APPROVAL_REQUEST_NOT_FOUND: "not_found",
  APPLY_WINDOW_NOT_FOUND: "not_found",
  GOVERNANCE_POLICY_NOT_FOUND: "not_found",
  NOTIFICATION_NOT_FOUND: "not_found",
  FORCE_AUDIT_NOT_FOUND: "not_found",
  MIGRATION_EVENT_NOT_FOUND: "not_found",
  MIGRATION_SERIES_NOT_FOUND: "not_found",
  PROMOTION_RUN_NOT_FOUND: "not_found",
  PROMOTION_BUNDLE_NOT_FOUND: "not_found",
  PROMOTION_ENVIRONMENT_NOT_FOUND: "not_found",
  TARGET_MIGRATION_NOT_FOUND: "not_found",
  INSUFFICIENT_ROLE: "role",
  SELF_APPROVAL_FORBIDDEN: "role",
  REVIEWER_REQUIRED: "role",
  STALE_IDEMPOTENCY_KEY: "stale",
  IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST_HASH: "stale",
  CONCURRENT_STATE_TRANSITION_CONFLICT: "stale",
  OPTIMISTIC_CONCURRENCY_VERSION_MISMATCH: "stale",
  IDEMPOTENCY_REPLAY_UNAVAILABLE: "stale",
  PROMOTION_DRIFT_STALE: "stale",
  APPROVAL_ALREADY_RESOLVED: "conflict",
  DUPLICATE_REVIEWER_DECISION: "conflict",
  EXPIRED_APPROVAL_REQUEST: "conflict",
  APPROVAL_NOT_REQUIRED: "conflict",
  ACTIVE_MIGRATION_SERIES_ARCHIVE_BLOCKED: "conflict",
  ACTIVE_MIGRATION_SERIES_NOT_WRITABLE: "conflict",
  ACTIVE_SERIES_CANNOT_BE_DELETED: "conflict",
  SERIES_HAS_APPLIED_MIGRATIONS: "conflict",
  SERIES_HAS_CHILD_BRANCHES: "conflict",
  SERIES_NAME_NOT_UNIQUE: "conflict",
  MIGRATION_SERIES_NOT_ACTIVATABLE: "conflict",
  MIGRATION_SERIES_MERGE_HARD_BLOCKED: "conflict",
  MIGRATION_SERIES_REBASE_STATUS_BLOCKED: "conflict",
  MIGRATION_SERIES_SQUASH_SOURCE_NOT_PENDING: "conflict",
  UNRESOLVED_CONFLICTS: "conflict",
  PROMOTION_CANCELLED: "conflict",
  PROMOTION_TERMINAL: "conflict",
  PROMOTION_NOT_READY: "conflict",
  PROMOTION_EMPTY: "conflict",
  PROMOTION_INACTIVE_SERIES: "conflict",
  PROMOTION_SERIES_MISMATCH: "conflict",
  PROMOTION_TARGET_MISMATCH: "conflict",
  PROMOTION_ENVIRONMENT_CONFLICT: "conflict",
  PROMOTION_PARENT_NOT_APPLIED: "conflict",
  PROMOTION_PARENT_ORDER_INVALID: "conflict",
  PROMOTION_BUNDLE_EXPIRED: "conflict",
  PROMOTION_BUNDLE_INVALID: "invalid",
  PROMOTION_BUNDLE_SIGNATURE_REQUIRED: "invalid",
  PROMOTION_IMPORT_INVALID: "invalid",
  LINEAGE_BASELINE_INVARIANT_VIOLATION: "conflict",
  OUTSIDE_APPLY_WINDOW: "gate",
  BACKUP_REQUIRED: "gate",
  BACKUP_TOO_OLD: "gate",
  CONFIRMATION_REQUIRED: "gate",
  FORCE_REASON_MISSING: "gate",
  FORCE_APPLY_DISABLED: "gate",
  INSUFFICIENT_APPROVAL_COUNT: "gate",
  MIGRATION_SERIES_MERGE_APPROVAL_REQUIRED: "gate",
  BATCH_GOVERNANCE_INPUT_REQUIRED: "gate",
  CONNECTION_BASELINE_REQUIRED: "gate",
  PARENT_NOT_APPLIED: "gate",
  PENDING_PREDECESSORS: "gate",
  ROLLBACK_ORDER_VIOLATION: "gate",
  BASELINE_ROLLBACK_FORBIDDEN: "gate",
  IRREVERSIBLE_CHAIN_MIGRATION: "gate",
  DOWN_SQL_MISSING: "gate",
  PROMOTION_ENVIRONMENT_APPROVAL_REQUIRED: "gate",
  PROMOTION_ENVIRONMENT_BACKUP_REQUIRED: "gate",
  PROMOTION_ENVIRONMENT_POLICY_APPLY_WINDOW_REQUIRED: "gate",
  PROMOTION_ENVIRONMENT_POLICY_APPROVAL_REQUIRED: "gate",
  PROMOTION_ENVIRONMENT_POLICY_BACKUP_REQUIRED: "gate",
  PROMOTION_ENVIRONMENT_POLICY_BLOCKED: "gate",
  PROMOTION_ENVIRONMENT_POLICY_CONFIRMATION_REQUIRED: "gate",
  PROMOTION_ENVIRONMENT_POLICY_FORCE_BLOCKED: "gate",
  REJECTION_COMMENT_REQUIRED: "invalid",
  GOVERNANCE_POLICY_MALFORMED: "invalid",
  INVALID_MIGRATION_SERIES_REQUEST: "invalid",
  INVALID_MIGRATION_SQL: "invalid",
  SYNTAX_VALIDATION_FAILED: "invalid",
  PROJECTED_CHAIN_VALIDATION_FAILED: "invalid",
  REDACTED_FIELD_OMITTED: "invalid",
  APPLY_LOCK_CONTENTION: "busy",
  SERIES_OPERATION_LOCK_CONTENTION: "busy",
  ENTITLEMENT_EXCEEDED: "quota",
  NOTIFICATION_DISPATCH_PERMANENTLY_FAILED: "unavailable",
} as const satisfies Record<MigrationGovernanceErrorCode, RefusalKind>;

const PLAIN = {
  MIGRATION_REQUEST_INVALID: "invalid",
  MIGRATION_ALREADY_HEAD: "conflict",
  ROLLED_BACK_HISTORY_IMMUTABLE: "conflict",
  UNSUPPORTED_GENERATED_BY: "invalid",
  MIGRATION_SAFETY_CHECKS_REQUIRED: "invalid",
  CONNECTION_NOT_FOUND: "not_found",
  MIGRATION_NOT_FOUND: "not_found",
  TARGET_MIGRATION_NOT_FOUND: "not_found",
  SERIES_NOT_FOUND: "not_found",
  REWIND_PLAN_BLOCKED: "gate",
  AI_CONTEXT_TOO_LARGE: "invalid",
  AI_QUOTA_EXHAUSTED: "quota",
  MIGRATION_APPLY_FAILED: "invalid",
  ROLLBACK_FAILED: "invalid",
  APPLY_RECORD_MISSING: "not_found",
  AI_PROVIDER_FAILED: "unavailable",
  AI_QUOTA_UNAVAILABLE: "unavailable",
  AI_DISABLED: "unavailable",
  DATABASE_CONNECTION_FAILED: "unavailable",
  HTTP_ERROR: "invalid",
} as const satisfies Record<MigrationErrorCode, RefusalKind>;

export interface MigrationRefusal {
  /** `null` for a code this build does not know: the message still comes from the server. */
  kind: RefusalKind | null;
  code: string;
  status: number;
  /** The server's words: `detail.message`, else `error`, else the error's message. */
  message: string;
  retryAfter: number | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;

/** Narrow a thrown migrations refusal; `null` when `error` is not an API error. */
export function migrationRefusal(error: unknown): MigrationRefusal | null {
  if (!isApiError(error)) return null;
  const body = isRecord(error.body) ? error.body : {};
  const detail = isRecord(error.detail) ? error.detail : {};
  const message = text(detail.message) ?? text(body.error) ?? error.message;
  const code = error.code;
  const kind: RefusalKind | null = Object.hasOwn(GOVERNANCE, code)
    ? GOVERNANCE[code as MigrationGovernanceErrorCode]
    : Object.hasOwn(PLAIN, code)
      ? PLAIN[code as MigrationErrorCode]
      : null;
  return { kind, code, status: error.status, message, retryAfter: error.retryAfter };
}
