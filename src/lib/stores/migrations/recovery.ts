import type { MigrationsApi } from "$lib/api/engine/migrations";
import type { ApiFailure, MigrationFailureType } from "$lib/api/types";

export type MigrationRecoverySeverity = "error" | "warning" | "blocked" | "info";
export type MigrationRecoveryAction =
  | "retry"
  | "refresh"
  | "reauthenticate"
  | "request_role"
  | "fix_privileges"
  | "wait_for_lock"
  | "choose_new_attempt"
  | "resolve_conflicts"
  | "apply_predecessors"
  | "fix_sql"
  | "open_apply_window"
  | "confirm"
  | "select_backup"
  | "request_approval"
  | "add_review"
  | "add_comment"
  | "edit_policy"
  | "inspect_audit"
  | "inspect_notification"
  | "fix_environment"
  | "upload_bundle"
  | "rerun_drift_check"
  | "edit_series";

export interface MigrationRecoveryMetadata {
  readonly type: MigrationFailureType;
  readonly severity: MigrationRecoverySeverity;
  readonly title: string;
  readonly message: string;
  readonly primaryAction: MigrationRecoveryAction;
  readonly secondaryActions: readonly MigrationRecoveryAction[];
  readonly routeTarget:
    | "timeline"
    | "detail"
    | "settings"
    | "approvals"
    | "series"
    | "audit"
    | "notifications"
    | "promotion"
    | "diagnostics";
}

export function classifyMigrationFailure(
  api: MigrationsApi,
  failure: ApiFailure
): MigrationRecoveryMetadata {
  return MIGRATION_RECOVERY[api.classifyFailure(failure)];
}

export const MIGRATION_RECOVERY = {
  validation: meta(
    "validation",
    "error",
    "Request validation failed",
    "Review the highlighted fields and try again.",
    "retry",
    "detail"
  ),
  token_expired: meta(
    "token_expired",
    "warning",
    "Session expired",
    "Sign in again before retrying this migration action.",
    "reauthenticate",
    "timeline"
  ),
  insufficient_role: meta(
    "insufficient_role",
    "blocked",
    "Higher workspace role required",
    "Ask a workspace admin for the role required to continue.",
    "request_role",
    "timeline"
  ),
  insufficient_privileges: meta(
    "insufficient_privileges",
    "blocked",
    "Database privileges required",
    "Reconnect with a database role that can perform the requested DDL operation.",
    "fix_privileges",
    "settings"
  ),
  connection_not_found: meta(
    "connection_not_found",
    "error",
    "Connection not found",
    "Refresh the workspace and choose an available connection.",
    "refresh",
    "timeline"
  ),
  not_found: meta(
    "not_found",
    "error",
    "Migration resource not found",
    "Refresh the migration data before continuing.",
    "refresh",
    "timeline"
  ),
  apply_lock_contention: meta(
    "apply_lock_contention",
    "blocked",
    "Migration operation in progress",
    "Wait for the active apply lock to finish, then refresh.",
    "wait_for_lock",
    "timeline"
  ),
  series_operation_lock_contention: meta(
    "series_operation_lock_contention",
    "blocked",
    "Series operation in progress",
    "Wait for the active series operation to finish, then refresh.",
    "wait_for_lock",
    "series"
  ),
  stale_idempotency_key: meta(
    "stale_idempotency_key",
    "warning",
    "Retry window expired",
    "Start a new attempt so the backend receives a fresh idempotency key.",
    "choose_new_attempt",
    "detail"
  ),
  concurrent_state_transition_conflict: meta(
    "concurrent_state_transition_conflict",
    "warning",
    "State changed",
    "Refresh this migration before trying another operation.",
    "refresh",
    "detail"
  ),
  unresolved_conflicts: meta(
    "unresolved_conflicts",
    "blocked",
    "Resolve conflicts first",
    "Open the conflict panel and resolve every backend-reported conflict.",
    "resolve_conflicts",
    "detail"
  ),
  pending_predecessors: meta(
    "pending_predecessors",
    "blocked",
    "Earlier migrations are pending",
    "Apply the predecessor migrations before this one.",
    "apply_predecessors",
    "timeline"
  ),
  parent_not_applied: meta(
    "parent_not_applied",
    "blocked",
    "Parent migration not applied",
    "Apply the parent migration first, then refresh.",
    "apply_predecessors",
    "timeline"
  ),
  syntax_validation_failed: meta(
    "syntax_validation_failed",
    "error",
    "SQL validation failed",
    "Fix the SQL reported by validation before continuing.",
    "fix_sql",
    "detail"
  ),
  outside_apply_window: meta(
    "outside_apply_window",
    "blocked",
    "Outside apply window",
    "Wait for an allowed window or ask an admin to update migration settings.",
    "open_apply_window",
    "settings"
  ),
  confirmation_required: meta(
    "confirmation_required",
    "blocked",
    "Confirmation required",
    "Review the backend warning and submit the required confirmation token.",
    "confirm",
    "detail"
  ),
  backup_required: meta(
    "backup_required",
    "blocked",
    "Backup required",
    "Select or create a backup before applying this migration.",
    "select_backup",
    "detail"
  ),
  projected_chain_validation_failed: meta(
    "projected_chain_validation_failed",
    "blocked",
    "Projected chain validation failed",
    "Review the projected chain warnings and fix the pending migrations.",
    "fix_sql",
    "detail"
  ),
  batch_governance_input_required: meta(
    "batch_governance_input_required",
    "blocked",
    "Governance input required",
    "Provide the confirmation or backup input required for the batch.",
    "confirm",
    "timeline"
  ),
  baseline_rollback_forbidden: meta(
    "baseline_rollback_forbidden",
    "blocked",
    "Baseline cannot be rolled back",
    "Choose a non-baseline migration or inspect the audit trail.",
    "inspect_audit",
    "audit"
  ),
  unsupported_generated_by: meta(
    "unsupported_generated_by",
    "error",
    "Unsupported migration source",
    "Refresh and recreate the migration from a supported source.",
    "refresh",
    "detail"
  ),
  migration_safety_checks_required: meta(
    "migration_safety_checks_required",
    "blocked",
    "Safety checks required",
    "Run validation and review the required safety checks before applying.",
    "fix_sql",
    "detail"
  ),
  migration_not_found: meta(
    "migration_not_found",
    "error",
    "Migration not found",
    "Refresh the timeline and select an existing migration.",
    "refresh",
    "timeline"
  ),
  approval_not_required: meta(
    "approval_not_required",
    "info",
    "Approval is not required",
    "Refresh approval status before requesting another review.",
    "refresh",
    "approvals"
  ),
  approval_already_resolved: meta(
    "approval_already_resolved",
    "warning",
    "Approval already resolved",
    "Refresh the approval queue before taking another review action.",
    "refresh",
    "approvals"
  ),
  approval_request_not_found: meta(
    "approval_request_not_found",
    "error",
    "Approval request not found",
    "Reload approval status and request approval again if needed.",
    "request_approval",
    "approvals"
  ),
  self_approval_forbidden: meta(
    "self_approval_forbidden",
    "blocked",
    "Self-approval is not allowed",
    "Ask another eligible reviewer to review this migration.",
    "add_review",
    "approvals"
  ),
  duplicate_reviewer_decision: meta(
    "duplicate_reviewer_decision",
    "warning",
    "Review already submitted",
    "Refresh approval status before taking another action.",
    "refresh",
    "approvals"
  ),
  expired_approval_request: meta(
    "expired_approval_request",
    "blocked",
    "Approval request expired",
    "Create a new approval request before applying.",
    "request_approval",
    "approvals"
  ),
  reviewer_required: meta(
    "reviewer_required",
    "blocked",
    "Reviewer required",
    "Choose an eligible reviewer before submitting the approval request.",
    "add_review",
    "approvals"
  ),
  rejection_comment_required: meta(
    "rejection_comment_required",
    "blocked",
    "Rejection comment required",
    "Add a rejection comment before submitting the review.",
    "add_comment",
    "approvals"
  ),
  apply_window_not_found: meta(
    "apply_window_not_found",
    "error",
    "Apply window not found",
    "Refresh migration settings and choose an existing apply window.",
    "refresh",
    "settings"
  ),
  governance_policy_malformed: meta(
    "governance_policy_malformed",
    "error",
    "Governance policy is invalid",
    "Edit the policy and save a valid configuration.",
    "edit_policy",
    "settings"
  ),
  force_audit_not_found: meta(
    "force_audit_not_found",
    "error",
    "Force-apply audit not found",
    "Refresh the audit list before changing retention.",
    "refresh",
    "audit"
  ),
  migration_event_not_found: meta(
    "migration_event_not_found",
    "error",
    "Migration event not found",
    "Refresh the event list before changing retention.",
    "refresh",
    "audit"
  ),
  optimistic_concurrency_version_mismatch: meta(
    "optimistic_concurrency_version_mismatch",
    "warning",
    "Version changed",
    "Refresh the latest backend version before saving again.",
    "refresh",
    "settings"
  ),
  notification_not_found: meta(
    "notification_not_found",
    "error",
    "Notification not found",
    "Refresh the notification outbox before retrying.",
    "inspect_notification",
    "notifications"
  ),
  notification_dispatch_permanently_failed: meta(
    "notification_dispatch_permanently_failed",
    "blocked",
    "Notification permanently failed",
    "Inspect the outbox item and choose retry or dead-letter.",
    "inspect_notification",
    "notifications"
  ),
  promotion_environment_conflict: meta(
    "promotion_environment_conflict",
    "blocked",
    "Promotion environment conflict",
    "Fix the environment ordering or target selection before continuing.",
    "fix_environment",
    "promotion"
  ),
  promotion_environment_not_found: meta(
    "promotion_environment_not_found",
    "error",
    "Promotion environment not found",
    "Refresh environments and choose an existing target.",
    "refresh",
    "promotion"
  ),
  promotion_bundle_invalid: meta(
    "promotion_bundle_invalid",
    "error",
    "Promotion bundle invalid",
    "Upload a valid promotion bundle before importing.",
    "upload_bundle",
    "promotion"
  ),
  promotion_bundle_not_found: meta(
    "promotion_bundle_not_found",
    "error",
    "Promotion bundle not found",
    "Reload the promotion run or regenerate the bundle.",
    "refresh",
    "promotion"
  ),
  promotion_import_invalid: meta(
    "promotion_import_invalid",
    "error",
    "Promotion import invalid",
    "Fix the import inputs and retry the promotion import.",
    "upload_bundle",
    "promotion"
  ),
  promotion_drift_stale: meta(
    "promotion_drift_stale",
    "blocked",
    "Drift check is stale",
    "Run a fresh drift check before applying the promotion.",
    "rerun_drift_check",
    "promotion"
  ),
  invalid_migration_series_request: meta(
    "invalid_migration_series_request",
    "error",
    "Invalid series request",
    "Fix the series operation inputs and retry.",
    "edit_series",
    "series"
  ),
  series_limit_reached: meta(
    "series_limit_reached",
    "blocked",
    "Series limit reached",
    "Archive unused series before creating another branch.",
    "edit_series",
    "series"
  ),
  unknown: meta(
    "unknown",
    "error",
    "Migration action failed",
    "Refresh migration state and retry. If it continues, inspect diagnostics.",
    "refresh",
    "diagnostics"
  ),
} satisfies Record<MigrationFailureType, MigrationRecoveryMetadata>;

function meta(
  type: MigrationFailureType,
  severity: MigrationRecoverySeverity,
  title: string,
  message: string,
  primaryAction: MigrationRecoveryAction,
  routeTarget: MigrationRecoveryMetadata["routeTarget"],
  secondaryActions: readonly MigrationRecoveryAction[] = ["refresh"]
): MigrationRecoveryMetadata {
  return { type, severity, title, message, primaryAction, secondaryActions, routeTarget };
}
