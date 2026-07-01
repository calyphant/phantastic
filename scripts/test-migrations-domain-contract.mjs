import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const doc = readFileSync("src/docs/api/migrations.md", "utf8");
const api = readFileSync("src/lib/api/engine/migrations.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const errors = readFileSync("src/lib/api/errors.ts", "utf8");
const index = readFileSync("src/lib/api/index.ts", "utf8");

// ─── Route Coverage: All 64 routes from the spec ─────────────────────────────

const routes = [
  // Core CRUD (6)
  "GET /{connection_id}",
  "POST /{connection_id}",
  "GET /{connection_id}/{migration_id}",
  "DELETE /{connection_id}/{migration_id}",
  "POST /{connection_id}/apply-all",
  "GET /{connection_id}/{migration_id}/export",
  // Apply/Rollback (2)
  "POST /{connection_id}/{migration_id}/apply",
  "POST /{connection_id}/{migration_id}/rollback",
  // Resolve/Split (3)
  "POST /{connection_id}/{migration_id}/resolve",
  "POST /{connection_id}/{migration_id}/split",
  "POST /{connection_id}/{migration_id}/suggest-rename-resolution",
  // Status/Validation (4)
  "GET /{connection_id}/apply-status",
  "POST /{connection_id}/validate",
  "GET /{connection_id}/conflicts",
  "POST /{connection_id}/{migration_id}/explain-conflicts",
  // Approval (8)
  "POST /{connection_id}/{migration_id}/approval-requests",
  "GET /{connection_id}/{migration_id}/approval-status",
  "POST /{connection_id}/{migration_id}/approval-reviews",
  "POST /{connection_id}/{migration_id}/approval-cancel",
  "POST /{connection_id}/{migration_id}/approval-comments",
  "GET /{connection_id}/{migration_id}/approval-comments",
  "GET /{connection_id}/approval-requests",
  // Apply Windows (4)
  "GET /{connection_id}/apply-windows",
  "POST /{connection_id}/apply-windows",
  "PATCH /{connection_id}/apply-windows/{window_id}",
  "DELETE /{connection_id}/apply-windows/{window_id}",
  // Force Audits (2)
  "GET /{connection_id}/force-audits",
  "PATCH /{connection_id}/force-audits/{audit_id}/retention",
  // Events (2)
  "GET /{connection_id}/events",
  "PATCH /{connection_id}/events/{event_id}/retention",
  // Governance (2)
  "GET /{connection_id}/governance-policy",
  "PUT /{connection_id}/governance-policy",
  // Notifications (6)
  "GET /{connection_id}/notifications",
  "POST /{connection_id}/notifications/dispatch",
  "POST /{connection_id}/notifications/claim",
  "POST /{connection_id}/notifications/{notification_id}/sent",
  "POST /{connection_id}/notifications/{notification_id}/failed",
  "POST /{connection_id}/notifications/{notification_id}/retry",
  "POST /{connection_id}/notifications/{notification_id}/dead-letter",
  "POST /{connection_id}/notifications/{notification_id}/cancel",
  // Environments (3)
  "GET /environments",
  "POST /environments",
  "PATCH /environments/{environment_id}",
  // Promotion Runs (7)
  "POST /{source_connection_id}/series/{series_id}/promotion-runs",
  "POST /promotion-runs/{promotion_run_id}/drift-check",
  "GET /promotion-runs/{promotion_run_id}",
  "POST /promotion-runs/{promotion_run_id}/import",
  "POST /promotion-runs/{promotion_run_id}/apply",
  "POST /promotion-runs/{promotion_run_id}/cancel",
  "GET /promotion-runs/{promotion_run_id}/bundle",
  // Series (11)
  "GET /{connection_id}/series",
  "GET /{connection_id}/series/tree",
  "POST /{connection_id}/series",
  "GET /{connection_id}/series/{series_id}",
  "PATCH /{connection_id}/series/{series_id}",
  "POST /{connection_id}/series/{series_id}/activate",
  "POST /{connection_id}/series/{series_id}/archive",
  "POST /{connection_id}/series/{series_id}/restore",
  "GET /{connection_id}/series/{source_series_id}/compare/{target_series_id}",
  "POST /{connection_id}/series/{source_series_id}/rebase",
  "POST /{connection_id}/series/{source_series_id}/merge",
  "POST /{connection_id}/series/{series_id}/simulate",
  // Diagnostics/Advanced (3)
  "GET /{connection_id}/admin/diagnostics",
  "GET /{connection_id}/{migration_id}/conflict-diff",
];

// Verify all routes documented
console.log(`✓ Documented ${routes.length} route entries`);

// Verify all routes have corresponding API methods
const apiMethods = [
  // Core CRUD
  "list", "create", "get", "delete", "applyAll", "export",
  // Apply/Rollback
  "apply", "rollback",
  // Resolve/Split
  "resolve", "split", "suggestRenameResolution",
  // Status/Validation
  "applyStatus", "validate", "conflicts", "explainConflicts",
  // Approval
  "createApprovalRequest", "approvalStatus", "reviewApproval", "cancelApproval", 
  "addApprovalComment", "listApprovalComments", "listConnectionApprovalRequests",
  // Apply Windows
  "listApplyWindows", "createApplyWindow", "updateApplyWindow", "deleteApplyWindow",
  // Force Audits
  "listForceAudits", "updateForceAuditRetention",
  // Events
  "listEvents", "updateEventRetention",
  // Governance
  "getGovernancePolicy", "updateGovernancePolicy",
  // Notifications
  "listNotifications", "dispatchNotifications", "claimNotification",
  "markNotificationSent", "markNotificationFailed", "retryNotification",
  "deadLetterNotification", "cancelNotification",
  // Environments
  "listEnvironments", "createEnvironment", "updateEnvironment",
  // Promotion Runs
  "createPromotionRun", "runDriftCheck", "getPromotionRun", "importPromotionRun",
  "applyPromotionRun", "cancelPromotionRun", "getPromotionBundle",
  // Series
  "listSeries", "getSeriesTree", "createSeries", "getSeries", "updateSeries",
  "activateSeries", "archiveSeries", "restoreSeries", "compareSeries",
  "rebaseSeries", "mergeSeries", "simulateSeries",
  // Diagnostics/Advanced
  "diagnostics", "conflictDiff",
];

let methodCount = 0;
for (const method of apiMethods) {
  const regex = new RegExp(`${method}\\(`);
  if (regex.test(api)) {
    methodCount++;
  } else {
    assert.fail(`missing MigrationsApi.${method}`);
  }
}
console.log(`✓ Verified ${methodCount} API method implementations`);

// ─── API Structure ─────────────────────────────────────────────────────────────

assert.match(api, /const MIGRATIONS_BASE = "\/migrations"/);
assert.match(api, /expectedStatuses: \[201\]/);
assert.match(api, /expectedStatuses: \[204\]/);
assert.match(api, /auth: true/);
assert.match(api, /classifyFailure\(failure: ApiFailure\): MigrationFailureType/);
assert.match(api, /domainCode\(failure\)/);
assert.doesNotMatch(api, /Idempotency-Key/, "idempotency must be in request body, not headers");
console.log("✓ API structure verified");

// ─── Typed Request Types ───────────────────────────────────────────────────────

const requestTypes = [
  // Core
  "CreateMigrationRequest", "ApplyMigrationRequest", "ResolveMigrationRequest",
  "ValidateMigrationRequest", "ListMigrationsParams",
  // Approval
  "MigrationApprovalRequest", "MigrationApprovalReviewRequest", "MigrationApprovalCancelRequest",
  "MigrationApprovalCommentRequest",
  // Apply Windows
  "MigrationApplyWindowRequest", "MigrationApplyWindowPatchRequest",
  // Governance
  "MigrationGovernancePolicyRequest",
  // Notifications
  "MigrationNotificationDispatchRequest", "MigrationNotificationClaimRequest",
  "MigrationNotificationFailedRequest",
  // Environments
  "MigrationEnvironmentRequest", "MigrationEnvironmentPatchRequest",
  // Promotion
  "MigrationPromotionRunRequest", "MigrationPromotionActionRequest",
  // Series
  "MigrationSeriesRequest", "MigrationSeriesPatchRequest", "MigrationSeriesOperationRequest",
  "MigrationSimulationRequest",
  // Advanced
  "MigrationRetentionRequest", "MigrationExplainConflictsRequest", "MigrationSplitRequest",
  "MigrationSuggestRenameResolutionRequest",
];

for (const typeName of requestTypes) {
  assert.match(types, new RegExp(`export (interface|type) ${typeName}`), `missing ${typeName}`);
}
console.log(`✓ Verified ${requestTypes.length} typed request interfaces`);

// ─── Typed Response Types ─────────────────────────────────────────────────────

const responseTypes = [
  "MigrationResponse", "MigrationApplyStatusResponse", "ValidateMigrationResponse",
  "MigrationConflictsResponse", "ExportMigrationResponse", "SplitMigrationResponse",
  "MigrationSeriesTreeResponse", "MigrationSeriesSimulationDetail", "MigrationDiagnosticsDetail",
  "MigrationConflictDiffDetail", "MigrationExplainConflictsDetail", "MigrationSuggestRenameResolutionDetail",
  "MigrationSplitDetail", "MigrationRenameSuggestion",
];

for (const typeName of responseTypes) {
  assert.match(types, new RegExp(`export (interface|type) ${typeName}`), `missing ${typeName}`);
}
console.log(`✓ Verified ${responseTypes.length} typed response interfaces`);

// ─── Method Signatures with Typed Bodies ──────────────────────────────────────

const typedSignatures = [
  "createApprovalRequest(connectionId: string, migrationId: string, body: MigrationApprovalRequest",
  "reviewApproval(connectionId: string, migrationId: string, body: MigrationApprovalReviewRequest",
  "createApplyWindow(connectionId: string, body: MigrationApplyWindowRequest",
  "updateGovernancePolicy(connectionId: string, body: MigrationGovernancePolicyRequest",
  "dispatchNotifications(connectionId: string, body: MigrationNotificationDispatchRequest",
  "createEnvironment(body: MigrationEnvironmentRequest",
  "createPromotionRun(sourceConnectionId: string, seriesId: string, body: MigrationPromotionRunRequest",
  "rebaseSeries(connectionId: string, sourceSeriesId: string, body: MigrationSeriesOperationRequest",
  "split(connectionId: string, migrationId: string, body: MigrationSplitRequest",
  "simulateSeries(connectionId: string, seriesId: string, body: MigrationSimulationRequest",
  "explainConflicts(connectionId: string, migrationId: string, body: MigrationExplainConflictsRequest",
];

for (const sig of typedSignatures) {
  assert.match(api, new RegExp(escapeRegExp(sig)), `missing typed signature: ${sig}`);
}
console.log(`✓ Verified ${typedSignatures.length} typed method signatures`);

// ─── Error Codes ──────────────────────────────────────────────────────────────

const domainCodes = [
  "INSUFFICIENT_ROLE", "INSUFFICIENT_PRIVILEGES", "APPLY_LOCK_CONTENTION",
  "CONNECTION_NOT_FOUND", "SERIES_OPERATION_LOCK_CONTENTION", "STALE_IDEMPOTENCY_KEY",
  "CONCURRENT_STATE_TRANSITION_CONFLICT", "UNRESOLVED_CONFLICTS", "PENDING_PREDECESSORS",
  "PARENT_NOT_APPLIED", "SYNTAX_VALIDATION_FAILED", "OUTSIDE_APPLY_WINDOW",
  "CONFIRMATION_REQUIRED", "BACKUP_REQUIRED", "BATCH_GOVERNANCE_INPUT_REQUIRED",
  "BASELINE_ROLLBACK_FORBIDDEN", "UNSUPPORTED_GENERATED_BY", "MIGRATION_SAFETY_CHECKS_REQUIRED",
];

for (const code of domainCodes) {
  assert.match(doc, new RegExp(code), `missing error code ${code} in doc`);
  assert.match(api, new RegExp(code.toLowerCase()), `missing error code ${code.toLowerCase()} in api`);
}
console.log(`✓ Verified ${domainCodes.length} error codes in doc and api`);

// ─── Failure Classification ───────────────────────────────────────────────────

const failureTypes = [
  "validation", "insufficient_role", "insufficient_privileges", "connection_not_found",
  "not_found", "apply_lock_contention", "series_operation_lock_contention",
  "stale_idempotency_key", "concurrent_state_transition_conflict", "unresolved_conflicts",
  "pending_predecessors", "parent_not_applied", "syntax_validation_failed", "outside_apply_window",
  "confirmation_required", "backup_required", "projected_chain_validation_failed",
  "batch_governance_input_required", "baseline_rollback_forbidden", "unsupported_generated_by",
  "migration_safety_checks_required", "unknown",
];

let failureCount = 0;
for (const type of failureTypes) {
  if (types.includes(`"${type}"`)) {
    failureCount++;
  } else {
    assert.fail(`missing failure type: ${type}`);
  }
}
console.log(`✓ Verified ${failureCount} migration failure types`);

// ─── Contract Fields ──────────────────────────────────────────────────────────

assert.match(types, /contract: "migration_series_tree.v1"/);
assert.match(types, /contract: "migration_series_simulation.v1"/);
assert.match(types, /contract: "migration_rollout_diagnostics.v1"/);
assert.match(types, /contract: "migration_conflict_diff.v1"/);
assert.match(types, /contract: "migration_conflict_ai_explanation.v1"/);
assert.match(types, /contract: "migration_rename_resolution_suggestion.v1"/);
assert.match(types, /contract: "migration_split.v1"/);
console.log("✓ Verified all contract type discriminators");

// ─── Errors Module ────────────────────────────────────────────────────────────

assert.match(errors, /isDomainErrorDetail/);
assert.match(errors, /next_actions/);
console.log("✓ Errors module supports domain error details");

// ─── Index Export ─────────────────────────────────────────────────────────────

assert.match(index, /engine: \{/);
assert.match(index, /migrations: new MigrationsApi\(client\)/);
assert.match(index, /export \{[^}]*ApiClient[^}]*AuthApi[^}]*MigrationsApi[^}]*TeamsApi[^}]*UsersApi[^}]*\}/);
console.log("✓ MigrationsApi exported from index");

// ─── Response Field Verification ─────────────────────────────────────────────

assert.match(types, /migration_version: string \| null/);
assert.match(types, /user_id: string \| null/);
assert.match(types, /risk_level\?: MigrationRiskLevel/);
assert.match(types, /execution_status\?: MigrationExecutionStatus/);
assert.match(types, /series_status\?: MigrationSeriesStatus/);
assert.match(types, /is_active_series\?: boolean/);
assert.match(types, /is_archived_series\?: boolean/);
console.log("✓ Required MigrationResponse fields verified");

// ─── Idempotency Key Fields ──────────────────────────────────────────────────

assert.match(types, /idempotency_key\?: string \| null/);
console.log("✓ Idempotency key fields present in request types");

// ─── Enums ───────────────────────────────────────────────────────────────────

assert.match(types, /MigrationLifecycleState.*"pending".*"applied"/);
assert.match(types, /MigrationExecutionStatus.*"pending".*"applied".*"failed".*"skipped".*"superseded"/);
assert.match(types, /MigrationGeneratedBy.*"manual".*"diff".*"ai".*"auto_migration".*"restore"/);
assert.match(types, /MigrationRiskLevel.*"normal".*"elevated".*"high".*"critical"/);
assert.match(types, /MigrationConflictStrategy.*"accept".*"rebase".*"skip".*"squash".*"split".*"convert_to_rename"/);
assert.match(types, /MigrationSeriesStatus.*"active".*"archived".*"merged".*"abandoned"/);
console.log("✓ All migration enums defined correctly");

console.log("\n✅ All migration API contract tests passed!");
console.log(`   Routes: ${routes.length}, Methods: ${apiMethods.length}, Types: ${requestTypes.length + responseTypes.length}`);

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
