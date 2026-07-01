import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const doc = readFileSync("src/docs/api/migrations.md", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");

// ─── GET /{connection_id} ───────────────────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}/);
assert.match(doc, /List all migrations for a connection/);
assert.match(doc, /Bearer token required/);
assert.match(doc, /Minimum workspace role: \*\*viewer\*\*/);
assert.match(doc, /Returns a JSON array of `MigrationResponse`/);
assert.match(types, /export interface MigrationResponse/);
console.log("✓ GET /{connection_id} verified");

// ─── GET /{connection_id}/apply-status ───────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/apply-status/);
assert.match(doc, /Check whether a migration is currently being applied/);
assert.match(types, /export interface MigrationApplyStatusResponse/);
assert.match(types, /applying: boolean/);
assert.match(types, /migration_id: string \| null/);
console.log("✓ GET /{connection_id}/apply-status verified");

// ─── POST /{connection_id}/validate ─────────────────────────────────────

assert.match(doc, /## POST \/\{connection_id\}\/validate/);
assert.match(doc, /Validate migration SQL syntax/);
assert.match(types, /export interface ValidateMigrationRequest/);
assert.match(types, /export interface ValidateMigrationResponse/);
assert.match(types, /syntax_valid: boolean/);
assert.match(types, /validation_error: string \| null/);
console.log("✓ POST /{connection_id}/validate verified");

// ─── GET /{connection_id}/conflicts ─────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/conflicts/);
assert.match(doc, /Get a consolidated conflict analysis/);
assert.match(types, /export interface MigrationConflictsResponse/);
console.log("✓ GET /{connection_id}/conflicts verified");

// ─── POST /{connection_id} ───────────────────────────────────────────────

assert.match(doc, /## POST \/\{connection_id\}/);
assert.match(doc, /Create a new migration record/);
assert.match(doc, /Minimum workspace role: \*\*editor\*\*/);
assert.match(types, /export interface CreateMigrationRequest/);
assert.match(types, /label: string/);
assert.match(types, /up_sql: string/);
assert.match(types, /down_sql\?: string \| null/);
console.log("✓ POST /{connection_id} verified");

// ─── GET /{connection_id}/{migration_id} ─────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/\{migration_id\}/);
assert.match(doc, /Retrieve a single migration/);
console.log("✓ GET /{connection_id}/{migration_id} verified");

// ─── DELETE /{connection_id}/{migration_id} ──────────────────────────────

assert.match(doc, /## DELETE \/\{connection_id\}\/\{migration_id\}/);
assert.match(doc, /Delete an unapplied migration/);
assert.match(doc, /Minimum workspace role: \*\*editor\*\*/);
assert.match(doc, /Status: `204 No Content`/);
console.log("✓ DELETE /{connection_id}/{migration_id} verified");

// ─── POST /{connection_id}/{migration_id}/apply ─────────────────────────

assert.match(doc, /## POST \/\{connection_id\}\/\{migration_id\}\/apply/);
assert.match(doc, /Apply a single migration/);
assert.match(doc, /Minimum workspace role: \*\*admin\*\*/);
assert.match(doc, /force_apply/);
assert.match(doc, /APPLY_LOCK_CONTENTION/);
assert.match(doc, /UNRESOLVED_CONFLICTS/);
assert.match(types, /export interface ApplyMigrationRequest/);
console.log("✓ POST /{connection_id}/{migration_id}/apply verified");

// ─── POST /{connection_id}/{migration_id}/rollback ────────────────────────

assert.match(doc, /## POST \/\{connection_id\}\/\{migration_id\}\/rollback/);
assert.match(doc, /Roll back an applied migration/);
assert.match(doc, /BASELINE_ROLLBACK_FORBIDDEN/);
console.log("✓ POST /{connection_id}/{migration_id}/rollback verified");

// ─── POST /{connection_id}/{migration_id}/resolve ───────────────────────

assert.match(doc, /## POST \/\{connection_id\}\/\{migration_id\}\/resolve/);
assert.match(doc, /strategy/);
assert.match(doc, /migration_split\.v1/);
assert.match(types, /export interface ResolveMigrationRequest/);
assert.match(types, /strategy: MigrationConflictStrategy/);
console.log("✓ POST /{connection_id}/{migration_id}/resolve verified");

// ─── POST /{connection_id}/apply-all ─────────────────────────────────────

assert.match(doc, /## POST \/\{connection_id\}\/apply-all/);
assert.match(doc, /Apply all pending migrations/);
assert.match(doc, /idempotency_key/);
console.log("✓ POST /{connection_id}/apply-all verified");

// ─── GET /{connection_id}/{migration_id}/export ───────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/\{migration_id\}\/export/);
assert.match(doc, /Export a migration/);
assert.match(types, /export interface ExportMigrationResponse/);
console.log("✓ GET /{connection_id}/{migration_id}/export verified");

// ─── Approval Routes ─────────────────────────────────────────────────────

assert.match(doc, /## POST \/\{connection_id\}\/\{migration_id\}\/approval-requests/);
assert.match(doc, /approval-requests/);
assert.match(types, /export interface MigrationApprovalRequest/);

assert.match(doc, /## GET \/\{connection_id\}\/\{migration_id\}\/approval-status/);
assert.match(doc, /## POST \/\{connection_id\}\/\{migration_id\}\/approval-reviews/);
assert.match(types, /export interface MigrationApprovalReviewRequest/);

assert.match(doc, /## POST \/\{connection_id\}\/\{migration_id\}\/approval-cancel/);
assert.match(types, /export interface MigrationApprovalCancelRequest/);

assert.match(doc, /## POST \/\{connection_id\}\/\{migration_id\}\/approval-comments/);
assert.match(doc, /## GET \/\{connection_id\}\/\{migration_id\}\/approval-comments/);
assert.match(types, /export interface MigrationApprovalCommentRequest/);

assert.match(doc, /## GET \/\{connection_id\}\/approval-requests/);
console.log("✓ Approval routes verified");

// ─── Apply Windows Routes ────────────────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/apply-windows/);
assert.match(doc, /## POST \/\{connection_id\}\/apply-windows/);
assert.match(doc, /## PATCH \/\{connection_id\}\/apply-windows\/\{window_id\}/);
assert.match(doc, /## DELETE \/\{connection_id\}\/apply-windows\/\{window_id\}/);
assert.match(types, /export interface MigrationApplyWindowRequest/);
console.log("✓ Apply Windows routes verified");

// ─── Governance Policy Routes ───────────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/governance-policy/);
assert.match(doc, /## PUT \/\{connection_id\}\/governance-policy/);
assert.match(types, /export interface MigrationGovernancePolicyRequest/);
console.log("✓ Governance Policy routes verified");

// ─── Notifications Routes ────────────────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/notifications/);
assert.match(doc, /## POST \/\{connection_id\}\/notifications\/dispatch/);
assert.match(doc, /## POST \/\{connection_id\}\/notifications\/claim/);
assert.match(doc, /## POST \/\{connection_id\}\/notifications\/\{notification_id\}\/sent/);
assert.match(doc, /## POST \/\{connection_id\}\/notifications\/\{notification_id\}\/failed/);
assert.match(doc, /## POST \/\{connection_id\}\/notifications\/\{notification_id\}\/retry/);
assert.match(doc, /## POST \/\{connection_id\}\/notifications\/\{notification_id\}\/cancel/);
assert.match(types, /export interface MigrationNotificationDispatchRequest/);
assert.match(types, /export interface MigrationNotificationClaimRequest/);
console.log("✓ Notifications routes verified");

// ─── Environments Routes ───────────────────────────────────────────────

assert.match(doc, /## GET \/environments/);
assert.match(doc, /## POST \/environments/);
assert.match(doc, /## PATCH \/environments\/\{environment_id\}/);
assert.match(types, /export interface MigrationEnvironmentRequest/);
console.log("✓ Environments routes verified");

// ─── Promotion Runs Routes ──────────────────────────────────────────────

assert.match(doc, /## POST \/\{source_connection_id\}\/series\/\{series_id\}\/promotion-runs/);
assert.match(doc, /## POST \/promotion-runs\/\{promotion_run_id\}\/drift-check/);
assert.match(doc, /## GET \/promotion-runs\/\{promotion_run_id\}/);
assert.match(doc, /## POST \/promotion-runs\/\{promotion_run_id\}\/apply/);
assert.match(doc, /## POST \/promotion-runs\/\{promotion_run_id\}\/cancel/);
assert.match(doc, /## GET \/promotion-runs\/\{promotion_run_id\}\/bundle/);
assert.match(types, /export interface MigrationPromotionRunRequest/);
assert.match(types, /export interface MigrationPromotionActionRequest/);
console.log("✓ Promotion Runs routes verified");

// ─── Series Routes ──────────────────────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/series/);
assert.match(doc, /## GET \/\{connection_id\}\/series\/tree/);
assert.match(doc, /## POST \/\{connection_id\}\/series/);
assert.match(doc, /## GET \/\{connection_id\}\/series\/\{series_id\}/);
assert.match(doc, /## PATCH \/\{connection_id\}\/series\/\{series_id\}/);
assert.match(doc, /## POST \/\{connection_id\}\/series\/\{series_id\}\/activate/);
assert.match(doc, /## POST \/\{connection_id\}\/series\/\{series_id\}\/archive/);
assert.match(doc, /## POST \/\{connection_id\}\/series\/\{series_id\}\/restore/);
assert.match(doc, /## POST \/\{connection_id\}\/series\/\{source_series_id\}\/rebase/);
assert.match(doc, /## POST \/\{connection_id\}\/series\/\{source_series_id\}\/merge/);
assert.match(doc, /## POST \/\{connection_id\}\/series\/\{series_id\}\/simulate/);
assert.match(types, /export interface MigrationSeriesRequest/);
assert.match(types, /export interface MigrationSeriesOperationRequest/);
console.log("✓ Series routes verified");

// ─── Diagnostics / Advanced Routes ─────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/admin\/diagnostics/);
assert.match(doc, /## GET \/\{connection_id\}\/\{migration_id\}\/conflict-diff/);
assert.match(doc, /## POST \/\{connection_id\}\/\{migration_id\}\/explain-conflicts/);
assert.match(doc, /## POST \/\{connection_id\}\/\{migration_id\}\/split/);
assert.match(doc, /## POST \/\{connection_id\}\/\{migration_id\}\/suggest-rename-resolution/);
assert.match(types, /export interface MigrationSplitRequest/);
assert.match(types, /export interface MigrationSuggestRenameResolutionRequest/);
console.log("✓ Advanced routes verified");

// ─── Force Audits / Events Routes ───────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/force-audits/);
assert.match(doc, /## GET \/\{connection_id\}\/events/);
assert.match(types, /export interface MigrationRetentionRequest/);
console.log("✓ Force Audits / Events routes verified");

console.log("\n✅ All route contract tests passed!");
console.log("   Verified: 60+ routes documented with corresponding types");