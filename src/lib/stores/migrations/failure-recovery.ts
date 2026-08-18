import type { MigrationFailureType } from "$lib/api/types";

/**
 * Recovery-map keys for the migrations domain.
 *
 * `MigrationFailureType` carries a generic `"not_found"` that surface map § 3 does
 * not list a recovery row for — the domain uses the specific `*_not_found` codes
 * instead — so it is excluded here. `"token_expired"` is added because auth-layer
 * expiry is not part of the domain enum but every migrations surface must handle it
 * (§ 3, "token_expired | Every route").
 */
export type MigrationRecoveryKey = Exclude<MigrationFailureType, "not_found"> | "token_expired";

export interface MigrationRecoveryDescriptor {
  /** Human-readable list of surfaces that must render this recovery (from surface map § 3, column 2). */
  surface: string;
  /** Primary recovery UI element (from surface map § 3, column 3). One element per failure type — never a list. */
  uiElement: string;
  /** Actionable guidance shown alongside the UI element. Also drawn from § 3. */
  hint: string;
}

/**
 * Pure map from failure type to recovery descriptor (surface map § 3).
 *
 * SoT chain: the classifier enum in `src/lib/api/engine/migrations.ts` names the
 * keys; surface map § 3 fixes the recovery text. Changing either without updating
 * the other fails the drift-guard tests co-located with this file (and the coverage
 * script from todo task 5).
 */
export const MIGRATION_FAILURE_RECOVERY: Readonly<
  Record<MigrationRecoveryKey, MigrationRecoveryDescriptor>
> = Object.freeze({
  insufficient_role: {
    surface: "Every mutation entry point",
    uiElement: "Disabled action with required-role explanation",
    hint: "Disable the action inline and explain which role is required. Do not attempt the mutation.",
  },
  insufficient_privileges: {
    surface: "Apply/rollback/apply-all modals; apply blocker; connection layout",
    uiElement: "DB privilege blocker",
    hint: "Show the missing database privilege and offer reconnect or change-DB-role guidance.",
  },
  connection_not_found: {
    surface: "Every connection-scoped surface",
    uiElement: "Route-level not-found",
    hint: "Stop all pollers, surface a route-level not-found, and link back to the connections list.",
  },
  migration_not_found: {
    surface: "Detail panel; approval queue detail; conflict panel",
    uiElement: "Not-found state",
    hint: "Refresh the timeline and close the stale panel.",
  },
  apply_lock_contention: {
    surface: "Apply confirmation modal; apply blocker; apply-all modal; rollback modal",
    uiElement: "Apply lock banner",
    hint: "Show the apply-lock banner and poll apply-status until the lock clears; do not retry blindly.",
  },
  series_operation_lock_contention: {
    surface: "Series rebase/merge/activate/archive/restore modals",
    uiElement: "Series lock banner",
    hint: "Refresh the series tree and disable retry until the lock clears.",
  },
  stale_idempotency_key: {
    surface: "Every idempotent mutation modal",
    uiElement: "Refresh-then-confirm prompt",
    hint: "Refresh the authoritative resource first, then require explicit user confirmation before minting a new key.",
  },
  concurrent_state_transition_conflict: {
    surface: "Every idempotent mutation modal; notification retry/dead-letter/cancel",
    uiElement: "Refresh-and-retry prompt",
    hint: "Refresh the resource and prompt the user to retry. Never silently retry.",
  },
  unresolved_conflicts: {
    surface: "Apply confirmation modal; apply-all modal; promotion apply modal",
    uiElement: "Conflict panel",
    hint: "Open the conflict panel and block submit until conflicts are resolved.",
  },
  pending_predecessors: {
    surface: "Apply confirmation modal; apply-all modal",
    uiElement: "Predecessor list",
    hint: "Show the predecessor count/list and offer apply-all as remediation.",
  },
  parent_not_applied: {
    surface: "Apply confirmation modal",
    uiElement: "Parent-migration link",
    hint: "Link to the parent migration and refresh timeline order.",
  },
  syntax_validation_failed: {
    surface: "Validation panel; save-change modal; manual create modal; apply confirmation modal",
    uiElement: "Field-level SQL error",
    hint: "Attach the error to the SQL field and keep submit disabled.",
  },
  outside_apply_window: {
    surface: "Apply confirmation modal; apply-all modal; promotion apply modal; apply blocker",
    uiElement: "Next-window notice with admin deep-link",
    hint: "Show the next apply window; for admins, deep-link to governance settings. Submit stays disabled.",
  },
  confirmation_required: {
    surface:
      "Apply confirmation modal; apply-all modal; promotion apply modal; destructive save-change modal",
    uiElement: "Confirmation token field",
    hint: "Reveal the confirmation token input and resubmit with `confirmed: true`.",
  },
  backup_required: {
    surface: "Apply confirmation modal; apply-all modal; promotion apply modal",
    uiElement: "Backup picker",
    hint: "Open the cross-domain backup picker and resubmit with `backup_id`.",
  },
  projected_chain_validation_failed: {
    surface:
      "Apply confirmation modal; apply-all modal; series simulate/rebase/merge modals",
    uiElement: "Projection report",
    hint: "Show the projection report inside the conflict or series panel; force stays disabled unless the backend allows it.",
  },
  batch_governance_input_required: {
    surface: "Apply-all review modal",
    uiElement: "Batch review inputs",
    hint: "Reveal the batch-level confirmation/backup/force inputs (§ 4.7.2). Never collect per-row inputs.",
  },
  baseline_rollback_forbidden: {
    surface: "Rollback confirmation modal; detail action guard",
    uiElement: "Permanently disabled rollback",
    hint: "Baseline migrations have no rollback SQL. Disable rollback permanently and explain why.",
  },
  unsupported_generated_by: {
    surface: "Save-change modal; manual create modal",
    uiElement: "Hidden affordance",
    hint: "Hide the unsupported source affordance and route the user through the supported flow.",
  },
  migration_safety_checks_required: {
    surface: "Apply confirmation modal; apply-all modal",
    uiElement: "Safety checklist",
    hint: "Render the required safety checklist inline and require all inputs before submit.",
  },
  approval_not_required: {
    surface: "Approval request modal",
    uiElement: "Close-and-refresh",
    hint: "Close the request modal, refresh status, and unblock the apply flow.",
  },
  approval_already_resolved: {
    surface: "Approval review/cancel/comment modals; approval widget",
    uiElement: "Disabled resolved controls",
    hint: "Refresh status and comments; disable the controls for the resolved decision.",
  },
  approval_request_not_found: {
    surface: "Approval widget; approval queue detail",
    uiElement: "Missing/expired state",
    hint: "Refresh status and show the missing-or-expired state.",
  },
  self_approval_forbidden: {
    surface: "Approval review modal; approval widget",
    uiElement: "Disabled self-review",
    hint: "Disable the self-review path with a reviewer-requirement hint.",
  },
  duplicate_reviewer_decision: {
    surface: "Approval review modal",
    uiElement: "Existing-decision notice",
    hint: "Refresh status and show the reviewer's existing decision.",
  },
  expired_approval_request: {
    surface: "Approval widget; approval review modal; apply blocker",
    uiElement: "Recreate-request offer",
    hint: "Offer to create a new approval request if one is still required.",
  },
  reviewer_required: {
    surface: "Approval request modal",
    uiElement: "Reviewer selector focus",
    hint: "Focus the reviewer selector and require an eligible reviewer.",
  },
  rejection_comment_required: {
    surface: "Approval review modal",
    uiElement: "Comment field focus",
    hint: "Focus the comment field and require a rejection reason.",
  },
  apply_window_not_found: {
    surface: "Apply-window edit modal; apply-window delete modal",
    uiElement: "Refresh-and-close",
    hint: "Refresh the window list, close the stale edit modal, and toast the missing state.",
  },
  governance_policy_malformed: {
    surface: "Governance settings page; apply-window create/edit modals",
    uiElement: "Field-level validation",
    hint: "Attach the error to the offending field and keep the user's edits in the form.",
  },
  optimistic_concurrency_version_mismatch: {
    surface: "Governance settings page; retention update modal",
    uiElement: "Reload-and-reapply prompt",
    hint: "Reload the row or policy and prompt the user to reapply against the fresh version.",
  },
  force_audit_not_found: {
    surface: "Audit page; retention update modal",
    uiElement: "Refresh-and-close",
    hint: "Refresh the audit list and close the stale modal.",
  },
  migration_event_not_found: {
    surface: "Audit page (events tab); retention update modal",
    uiElement: "Refresh-and-close",
    hint: "Refresh the event list and close the stale modal.",
  },
  notification_not_found: {
    surface: "Notification retry/dead-letter/cancel modals",
    uiElement: "Refresh-and-close",
    hint: "Refresh the outbox and close the stale action modal.",
  },
  notification_dispatch_permanently_failed: {
    surface: "Notification retry modal",
    uiElement: "Failure detail with dead-letter path",
    hint: "Show retry counts and failure detail; offer the dead-letter path.",
  },
  promotion_environment_conflict: {
    surface: "Environment create/edit modal",
    uiElement: "Conflicting-field focus",
    hint: "Focus the conflicting name/order field and refresh environments.",
  },
  promotion_environment_not_found: {
    surface: "Promotion run wizard; environment edit modal",
    uiElement: "Environment reselection",
    hint: "Refresh environments and require a new selection.",
  },
  promotion_bundle_invalid: {
    surface: "Promotion run wizard (create/import/apply); bundle viewer panel",
    uiElement: "Recreate-run prompt",
    hint: "Reload the promotion run and prompt the user to recreate it.",
  },
  promotion_bundle_not_found: {
    surface: "Promotion bundle viewer panel; import/apply steps",
    uiElement: "Recreate-bundle prompt",
    hint: "Reload the run; if the bundle expired, prompt to recreate it.",
  },
  promotion_import_invalid: {
    surface: "Promotion run wizard (import step)",
    uiElement: "Import issue list",
    hint: "Show import issues and require a drift-check restart.",
  },
  promotion_drift_stale: {
    surface: "Promotion run wizard (import/apply steps)",
    uiElement: "Re-run drift check",
    hint: "Re-run the drift check; disable import and apply until it is fresh.",
  },
  invalid_migration_series_request: {
    surface:
      "Series create/edit/activate/archive/restore/compare/rebase/merge/simulate/split/rename-suggestion modals",
    uiElement: "Invalid-field highlight",
    hint: "Highlight the invalid field and refresh the series if the error depends on state.",
  },
  series_limit_reached: {
    surface: "Series create modal",
    uiElement: "Disabled create with archive/merge offer",
    hint: "Disable create; explain the limit and offer archive-or-merge as remediation.",
  },
  token_expired: {
    surface: "Every route",
    uiElement: "Auth refresh handler",
    hint: "Trigger the auth refresh handler and only retry once the refresh succeeds.",
  },
  validation: {
    surface: "Every mutation modal",
    uiElement: "Field-mapped form error",
    hint: "Map the field from `detail` onto the form and keep the modal open.",
  },
  unknown: {
    surface: "Every route",
    uiElement: "Network error UI",
    hint: "Show a network error. Do not assume the mutation failed — refresh the authoritative resource before offering retry.",
  },
});

/**
 * Look up recovery metadata for a classified failure.
 *
 * `token_expired` is accepted here even though it is not part of `MigrationFailureType`
 * (see the note on `MigrationRecoveryKey` above). Callers pass the classifier output
 * for domain failures and the string `"token_expired"` for auth-layer expiry caught
 * before classification.
 */
export function migrationRecoveryFor(
  failureType: MigrationRecoveryKey
): MigrationRecoveryDescriptor {
  return MIGRATION_FAILURE_RECOVERY[failureType];
}
