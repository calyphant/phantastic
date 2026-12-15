import type { SqlPreviewResponse } from "#lib/api/index.ts";

// The registry refusal codes (Phase 5 task 6, D13): a `200` answer whose `code` is the closed enum
// on `SqlPreviewResponse`. Each code belongs to one group, as schema-editor.md's "Registry
// refusals" table groups them, and each group has one "what to do" message. The map is typed over
// the generated enum, so a code the backend adds fails `pnpm check` until it is placed.

export type RegistryCode = NonNullable<SqlPreviewResponse["code"]>;

export type CodeGroup =
  | "stale"
  | "confirmation"
  | "confirmation_unavailable"
  | "review"
  | "conflict"
  | "ordering"
  | "busy"
  | "extension"
  | "request"
  | "rows"
  | "access"
  | "plan"
  | "not_found"
  | "failed"
  | "enum_value_drop"
  | "apply_window"
  | "backup"
  | "baseline"
  | "drift"
  | "series"
  | "promotion"
  | "idempotency"
  | "registration"
  | "policy";

const GROUPS = {
  STALE_SCHEMA: "stale",
  OPTIMISTIC_CONCURRENCY_VERSION_MISMATCH: "stale",
  CONCURRENT_STATE_TRANSITION_CONFLICT: "stale",
  CONFIRMATION_REQUIRED: "confirmation",
  CONFIRMATION_INVALID: "confirmation",
  CONFIRMATION_UNAVAILABLE: "confirmation_unavailable",
  REVIEW_REQUIRED: "review",
  INSUFFICIENT_APPROVAL_COUNT: "review",
  // No reviewer pool can meet the policy's count (2026-12-13): the count has to change.
  APPROVALS_UNSATISFIABLE: "review",
  REVIEWER_REQUIRED: "review",
  SELF_APPROVAL_FORBIDDEN: "review",
  MIGRATION_SERIES_MERGE_APPROVAL_REQUIRED: "review",
  APPROVAL_ALREADY_RESOLVED: "review",
  APPROVAL_NOT_REQUIRED: "review",
  APPROVAL_REQUEST_NOT_FOUND: "review",
  DUPLICATE_REVIEWER_DECISION: "review",
  EXPIRED_APPROVAL_REQUEST: "review",
  REJECTION_COMMENT_REQUIRED: "review",
  SCHEMA_CONFLICT_HARD_BLOCK: "conflict",
  SCHEMA_CONFLICT_REVIEW_REQUIRED: "conflict",
  CONFLICT_BLOCKED: "conflict",
  UNRESOLVED_CONFLICTS: "conflict",
  // Dependents block the plain DROP TABLE undo (2026-12-13): drop them first, then retry.
  ROLLBACK_BLOCKED_BY_DEPENDENTS: "conflict",
  MIGRATION_SERIES_MERGE_HARD_BLOCKED: "conflict",
  PENDING_PREDECESSORS: "ordering",
  PARENT_NOT_APPLIED: "ordering",
  ROLLBACK_ORDER_VIOLATION: "ordering",
  APPLY_LOCK_CONTENTION: "busy",
  SERIES_OPERATION_LOCK_CONTENTION: "busy",
  BACKGROUND_APPLY_DEFERRED: "busy",
  EXTENSION_PREREQUISITE_MISSING: "extension",
  EXTENSION_DEPENDENCY_MISSING: "extension",
  VALIDATION_BLOCKED: "request",
  EMPTY_SQL: "request",
  AFFECTED_OBJECTS_REQUIRED: "request",
  INVALID_EXTENSION_NAME: "request",
  INVALID_MIGRATION_SQL: "request",
  SYNTAX_VALIDATION_FAILED: "request",
  PROJECTED_CHAIN_VALIDATION_FAILED: "request",
  DOWN_SQL_MISSING: "request",
  // Rollback SQL that could never run (2026-12-13): a 400 on create and query-execute, a 200
  // blocked preview here — switch on the code, not the status.
  INVALID_ROLLBACK_SQL: "request",
  FORCE_REASON_MISSING: "request",
  BATCH_GOVERNANCE_INPUT_REQUIRED: "request",
  ROW_PRESENCE_REVIEW_REQUIRED: "rows",
  ROW_PRESENCE_UNSAFE_APPLY: "rows",
  USER_PERMISSION_DENIED: "access",
  INSUFFICIENT_PRIVILEGES: "access",
  INSUFFICIENT_ROLE: "access",
  READ_ONLY_CONNECTION: "access",
  ACCESS_UNVERIFIED: "access",
  FORCE_APPLY_DISABLED: "access",
  ENTITLEMENT_EXCEEDED: "plan",
  CONNECTION_NOT_FOUND: "not_found",
  MIGRATION_NOT_FOUND: "not_found",
  TARGET_MIGRATION_NOT_FOUND: "not_found",
  APPLY_WINDOW_NOT_FOUND: "not_found",
  FORCE_AUDIT_NOT_FOUND: "not_found",
  MIGRATION_EVENT_NOT_FOUND: "not_found",
  NOTIFICATION_NOT_FOUND: "not_found",
  APPLY_FAILED: "failed",
  MIGRATION_CREATE_FAILED: "failed",
  // A step failed after earlier steps already rolled back (2026-12-13): the chain is part-way.
  ROLLBACK_TO_PARTIAL_FAILURE: "failed",
  BACKGROUND_APPLY_ENQUEUE_FAILED: "failed",
  ENUM_VALUE_DROP_UNSUPPORTED: "enum_value_drop",
  OUTSIDE_APPLY_WINDOW: "apply_window",
  BACKUP_REQUIRED: "backup",
  BACKUP_TOO_OLD: "backup",
  CONNECTION_BASELINE_REQUIRED: "baseline",
  BASELINE_ROLLBACK_FORBIDDEN: "baseline",
  // A rollback the lineage refuses (2026-12-13): a later baseline freezes the history, a
  // restore record has nothing to undo.
  ROLLBACK_BLOCKED_BY_BASELINE: "baseline",
  RESTORE_RECORD: "baseline",
  LINEAGE_BASELINE_INVARIANT_VIOLATION: "baseline",
  EXTERNAL_DRIFT_CONFLICT: "drift",
  EXTERNAL_DRIFT_INTROSPECTION_INCOMPLETE: "drift",
  EXTERNAL_DRIFT_INTROSPECTION_INCONSISTENT: "drift",
  EXTERNAL_DRIFT_INTROSPECTION_TIMEOUT: "drift",
  EXTERNAL_DRIFT_INTROSPECTION_UNAVAILABLE: "drift",
  EXTERNAL_DRIFT_INTROSPECTION_UNSUPPORTED: "drift",
  EXTERNAL_DRIFT_LOCAL_APPLY_FAILED_AFTER_CAPTURE: "drift",
  EXTERNAL_DRIFT_POST_APPLY_STATE_MISMATCH: "drift",
  // A drift capture sits in the way of a rollback (2026-12-13): restore a backup instead.
  DRIFT_CAPTURE_ROLLBACK_BARRIER: "drift",
  ACTIVE_MIGRATION_SERIES_ARCHIVE_BLOCKED: "series",
  ACTIVE_MIGRATION_SERIES_NOT_WRITABLE: "series",
  ACTIVE_SERIES_CANNOT_BE_DELETED: "series",
  MIGRATION_SERIES_NOT_ACTIVATABLE: "series",
  MIGRATION_SERIES_NOT_FOUND: "series",
  MIGRATION_SERIES_REBASE_STATUS_BLOCKED: "series",
  MIGRATION_SERIES_SQUASH_SOURCE_NOT_PENDING: "series",
  SERIES_HAS_APPLIED_MIGRATIONS: "series",
  SERIES_HAS_CHILD_BRANCHES: "series",
  SERIES_NAME_NOT_UNIQUE: "series",
  IRREVERSIBLE_CHAIN_MIGRATION: "series",
  PROMOTION_BUNDLE_EXPIRED: "promotion",
  PROMOTION_BUNDLE_SIGNATURE_REQUIRED: "promotion",
  PROMOTION_CANCELLED: "promotion",
  PROMOTION_EMPTY: "promotion",
  PROMOTION_ENVIRONMENT_APPROVAL_REQUIRED: "promotion",
  PROMOTION_ENVIRONMENT_BACKUP_REQUIRED: "promotion",
  PROMOTION_ENVIRONMENT_CONFLICT: "promotion",
  PROMOTION_ENVIRONMENT_NOT_FOUND: "promotion",
  PROMOTION_ENVIRONMENT_POLICY_APPLY_WINDOW_REQUIRED: "promotion",
  PROMOTION_ENVIRONMENT_POLICY_APPROVAL_REQUIRED: "promotion",
  PROMOTION_ENVIRONMENT_POLICY_BACKUP_REQUIRED: "promotion",
  PROMOTION_ENVIRONMENT_POLICY_BLOCKED: "promotion",
  PROMOTION_ENVIRONMENT_POLICY_CONFIRMATION_REQUIRED: "promotion",
  PROMOTION_ENVIRONMENT_POLICY_FORCE_BLOCKED: "promotion",
  PROMOTION_INACTIVE_SERIES: "promotion",
  PROMOTION_NOT_READY: "promotion",
  PROMOTION_PARENT_NOT_APPLIED: "promotion",
  PROMOTION_PARENT_ORDER_INVALID: "promotion",
  PROMOTION_RUN_NOT_FOUND: "promotion",
  PROMOTION_SERIES_MISMATCH: "promotion",
  PROMOTION_TARGET_MISMATCH: "promotion",
  PROMOTION_TERMINAL: "promotion",
  IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST_HASH: "idempotency",
  IDEMPOTENCY_REPLAY_UNAVAILABLE: "idempotency",
  IDEMPOTENT_REPLAY: "idempotency",
  STALE_IDEMPOTENCY_KEY: "idempotency",
  MIGRATION_REGISTRATION_REQUIRED: "registration",
  GOVERNANCE_POLICY_MALFORMED: "policy",
} as const satisfies Record<RegistryCode, CodeGroup>;

/** The group of a registry code, or `null` for a code this build does not know (never guessed). */
export function codeGroup(code: string | null | undefined): CodeGroup | null {
  if (!code || !Object.hasOwn(GROUPS, code)) return null;
  return GROUPS[code as RegistryCode];
}
