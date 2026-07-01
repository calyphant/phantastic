import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const doc = readFileSync("src/docs/api/migrations.md", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");

// ─── POST /{connection_id}/apply-all ─────────────────────────────────────

const applyAllSection = doc.match(/## POST \/\{connection_id\}\/apply-all.*?(?=---)/s)?.[0] ?? "";
assert.match(applyAllSection, /Apply all pending migrations/);
assert.match(applyAllSection, /Bearer token required/);
assert.match(applyAllSection, /Minimum workspace role: \*\*admin\*\*/);
assert.match(applyAllSection, /idempotency_key.*string or null.*No.*8–160 chars/);
assert.match(applyAllSection, /BATCH_GOVERNANCE_INPUT_REQUIRED.*409.*All migrations require/);
assert.match(applyAllSection, /OUTSIDE_APPLY_WINDOW.*409.*Some migrations/);
assert.match(applyAllSection, /CONFIRMATION_REQUIRED.*409.*Batch requires/);
assert.match(applyAllSection, /BACKUP_REQUIRED.*409.*Some migrations/);

console.log("✓ POST /{connection_id}/apply-all route contract verified");

// ─── GET /{connection_id}/{migration_id}/export ───────────────────────

const exportSection = doc.match(/## GET \/\{connection_id\}\/\{migration_id\}\/export.*?(?=---)/s)?.[0] ?? "";
assert.match(exportSection, /Export a migration as a standalone SQL file/);
assert.match(exportSection, /Bearer token required/);
assert.match(exportSection, /Minimum workspace role: \*\*viewer\*\*/);
assert.match(exportSection, /filename.*string.*Name of the file/);
assert.match(exportSection, /content.*string.*The SQL file content/);
assert.match(exportSection, /content_type.*string.*No.*MIME type/);

assert.match(types, /export interface ExportMigrationResponse/);
assert.match(types, /filename: string/);
assert.match(types, /content: string/);
assert.match(types, /content_type\?: string/);

console.log("✓ GET /{connection_id}/{migration_id}/export route contract verified");

// ─── Approval Routes ─────────────────────────────────────────────────────

// approval-requests
const approvalReqSection = doc.match(/## POST \/\{connection_id\}\/\{migration_id\}\/approval-requests.*?(?=---)/s)?.[0] ?? "";
assert.match(approvalReqSection, /Create a governance approval request/);
assert.match(approvalReqSection, /Bearer token required/);
assert.match(approvalReqSection, /Minimum workspace role: \*\*editor\*\*/);
assert.match(approvalReqSection, /requested_by.*string.*Yes/);
assert.match(approvalReqSection, /reason.*string.*Yes/);
assert.match(approvalReqSection, /risk_level.*string or null.*No.*normal.*elevated.*high.*critical/s);
assert.match(approvalReqSection, /idempotency_key.*string or null.*No.*Prevents duplicate/);
assert.match(approvalReqSection, /APPROVAL_NOT_REQUIRED.*409.*governance policy does not require/);

assert.match(types, /export interface MigrationApprovalRequest/);
assert.match(types, /requested_by: string/);
assert.match(types, /reason: string/);
assert.match(types, /risk_level\?: MigrationRiskLevel \| null/);
assert.match(types, /idempotency_key\?: string \| null/);

// approval-status
const approvalStatusSection = doc.match(/## GET \/\{connection_id\}\/\{migration_id\}\/approval-status.*?(?=---)/s)?.[0] ?? "";
assert.match(approvalStatusSection, /Get the current approval status/);
assert.match(approvalStatusSection, /Minimum workspace role: \*\*viewer\*\*/);

// approval-reviews
const approvalReviewSection = doc.match(/## POST \/\{connection_id\}\/\{migration_id\}\/approval-reviews.*?(?=---)/s)?.[0] ?? "";
assert.match(approvalReviewSection, /Submit an approval review/);
assert.match(approvalReviewSection, /decision.*string.*Yes.*approved.*rejected/s);
assert.match(approvalReviewSection, /comment.*string or null.*No.*Required when rejected/);
assert.match(approvalReviewSection, /idempotency_key.*string or null.*No/);
assert.match(approvalReviewSection, /REVIEWER_REQUIRED.*409.*No other reviewer/);
assert.match(approvalReviewSection, /REJECTION_COMMENT_REQUIRED.*409.*Comment required/);

assert.match(types, /export interface MigrationApprovalReviewRequest/);
assert.match(types, /decision: "approved" | "rejected"/);
assert.match(types, /comment\?: string \| null/);
assert.match(types, /idempotency_key\?: string \| null/);

// approval-cancel
const approvalCancelSection = doc.match(/## POST \/\{connection_id\}\/\{migration_id\}\/approval-cancel.*?(?=---)/s)?.[0] ?? "";
assert.match(approvalCancelSection, /Cancel an active approval request/);
assert.match(approvalCancelSection, /reason.*string or null.*No.*Reason for cancellation/);
assert.match(approvalCancelSection, /idempotency_key.*string or null.*No/);

assert.match(types, /export interface MigrationApprovalCancelRequest/);
assert.match(types, /reason\?: string \| null/);
assert.match(types, /idempotency_key\?: string \| null/);

// approval-comments
const approvalCommentsSection = doc.match(/## GET \/\{connection_id\}\/\{migration_id\}\/approval-comments.*?(?=---)/s)?.[0] ?? "";
assert.match(approvalCommentsSection, /List comments on an approval request/);

const postCommentsSection = doc.match(/## POST \/\{connection_id\}\/\{migration_id\}\/approval-comments.*?(?=---)/s)?.[0] ?? "";
assert.match(postCommentsSection, /Add a comment to an approval request/);
assert.match(postCommentsSection, /comment.*string.*Yes.*The comment text/);

assert.match(types, /export interface MigrationApprovalCommentRequest/);
assert.match(types, /comment: string/);

// connection-level approval-requests
const connApprovalSection = doc.match(/## GET \/\{connection_id\}\/approval-requests.*?(?=---)/s)?.[0] ?? "";
assert.match(connApprovalSection, /List all approval requests/);
assert.match(connApprovalSection, /limit.*integer.*No.*1–100.*default 20/s);
assert.match(connApprovalSection, /offset.*integer.*No.*default 0/s);
assert.match(connApprovalSection, /status.*string.*No.*pending.*approved.*rejected.*cancelled/s);
assert.match(connApprovalSection, /migration_id.*string.*No.*Filter by migration/);

console.log("✓ Approval route contracts verified");

// ─── Apply Windows Routes ────────────────────────────────────────────────

const listWindowsSection = doc.match(/## GET \/\{connection_id\}\/apply-windows.*?(?=---)/s)?.[0] ?? "";
assert.match(listWindowsSection, /List all apply windows/);
assert.match(listWindowsSection, /Minimum workspace role: \*\*admin\*\*/);
assert.match(listWindowsSection, /name.*string.*The window name/);
assert.match(listWindowsSection, /starts_at.*ISO 8601.*Window start/);
assert.match(listWindowsSection, /ends_at.*ISO 8601.*Window end/);
assert.match(listWindowsSection, /timezone.*string or null.*No.*IANA timezone/);
assert.match(listWindowsSection, /recurrence.*string.*No.*RRULE string/);
assert.match(listWindowsSection, /enabled.*boolean.*No.*Default.*true/);

const createWindowSection = doc.match(/## POST \/\{connection_id\}\/apply-windows.*?(?=---)/s)?.[0] ?? "";
assert.match(createWindowSection, /Create an apply window/);
assert.match(createWindowSection, /GOVERNANCE_POLICY_MALFORMED.*400.*invalid timezone/);

const patchWindowSection = doc.match(/## PATCH \/\{connection_id\}\/apply-windows\/\{window_id\}.*?(?=---)/s)?.[0] ?? "";
assert.match(patchWindowSection, /Update an apply window/);
assert.match(patchWindowSection, /GOVERNANCE_POLICY_MALFORMED.*400.*invalid timezone.*overnight window/);

const deleteWindowSection = doc.match(/## DELETE \/\{connection_id\}\/apply-windows\/\{window_id\}.*?(?=---)/s)?.[0] ?? "";
assert.match(deleteWindowSection, /Delete an apply window/);
assert.match(deleteWindowSection, /204.*No Content/);

assert.match(types, /export interface MigrationApplyWindowRequest/);
assert.match(types, /name: string/);
assert.match(types, /starts_at: string/);
assert.match(types, /ends_at: string/);
assert.match(types, /timezone\?: string \| null/);
assert.match(types, /recurrence\?: string \| null/);
assert.match(types, /enabled\?: boolean/);

assert.match(types, /export type MigrationApplyWindowPatchRequest/);
assert.match(types, /Partial<MigrationApplyWindowRequest>/);

console.log("✓ Apply Windows route contracts verified");

// ─── Governance Policy Routes ───────────────────────────────────────────

const getPolicySection = doc.match(/## GET \/\{connection_id\}\/governance-policy.*?(?=---)/s)?.[0] ?? "";
assert.match(getPolicySection, /Get the migration governance policy/);
assert.match(getPolicySection, /require_approval.*boolean.*Whether approval is required/);
assert.match(getPolicySection, /require_backup.*boolean.*Whether backup is required/);
assert.match(getPolicySection, /require_confirmation.*boolean.*Whether confirmation is required/);
assert.match(getPolicySection, /apply_window_enforced.*boolean.*Whether apply windows are enforced/);
assert.match(getPolicySection, /force_apply_enabled.*boolean.*Whether force-apply is allowed/);

const putPolicySection = doc.match(/## PUT \/\{connection_id\}\/governance-policy.*?(?=---)/s)?.[0] ?? "";
assert.match(putPolicySection, /Update the migration governance policy/);
assert.match(putPolicySection, /Minimum workspace role: \*\*owner\*\*/);

assert.match(types, /export interface MigrationGovernancePolicyRequest/);
assert.match(types, /require_approval\?: boolean/);
assert.match(types, /require_backup\?: boolean/);
assert.match(types, /require_confirmation\?: boolean/);
assert.match(types, /apply_window_enforced\?: boolean/);
assert.match(types, /force_apply_enabled\?: boolean/);

console.log("✓ Governance Policy route contracts verified");

// ─── Notifications Routes ────────────────────────────────────────────────

const listNotifSection = doc.match(/## GET \/\{connection_id\}\/notifications.*?(?=---)/s)?.[0] ?? "";
assert.match(listNotifSection, /List all migration notifications/);

const dispatchSection = doc.match(/## POST \/\{connection_id\}\/notifications\/dispatch.*?(?=---)/s)?.[0] ?? "";
assert.match(dispatchSection, /Dispatch pending notifications/);
assert.match(dispatchSection, /notification_ids.*array of UUID.*No.*Specific notifications/);
assert.match(dispatchSection, /limit.*integer.*No.*default 100.*Max notifications/);

assert.match(types, /export interface MigrationNotificationDispatchRequest/);
assert.match(types, /notification_ids\?: string\[\]/);
assert.match(types, /limit\?: number/);

const claimSection = doc.match(/## POST \/\{connection_id\}\/notifications\/claim.*?(?=---)/s)?.[0] ?? "";
assert.match(claimSection, /Claim notifications for processing/);
assert.match(claimSection, /worker_id.*string.*Yes.*Unique worker identifier/);
assert.match(claimSection, /limit.*integer.*No.*Max notifications to claim/);

assert.match(types, /export interface MigrationNotificationClaimRequest/);
assert.match(types, /worker_id: string/);
assert.match(types, /limit\?: number/);

const sentSection = doc.match(/## POST \/\{connection_id\}\/notifications\/\{notification_id\}\/sent.*?(?=---)/s)?.[0] ?? "";
assert.match(sentSection, /Mark notification as sent/);
assert.match(sentSection, /CONCURRENT_STATE_TRANSITION_CONFLICT.*409.*dispatch token mismatch/);

const failedSection = doc.match(/## POST \/\{connection_id\}\/notifications\/\{notification_id\}\/failed.*?(?=---)/s)?.[0] ?? "";
assert.match(failedSection, /Mark notification as failed/);
assert.match(failedSection, /error.*string.*Yes.*Error message/);
assert.match(failedSection, /retry_after.*string or null.*No.*ISO 8601 duration/);

assert.match(types, /export interface MigrationNotificationFailedRequest/);
assert.match(types, /error: string/);
assert.match(types, /retry_after\?: string \| null/);

const retrySection = doc.match(/## POST \/\{connection_id\}\/notifications\/\{notification_id\}\/retry.*?(?=---)/s)?.[0] ?? "";
assert.match(retrySection, /Retry a failed notification/);
assert.match(retrySection, /CONCURRENT_STATE_TRANSITION_CONFLICT.*sent or cancelled/);

const cancelSection = doc.match(/## POST \/\{connection_id\}\/notifications\/\{notification_id\}\/cancel.*?(?=---)/s)?.[0] ?? "";
assert.match(cancelSection, /Cancel a notification/);
assert.match(cancelSection, /sent notifications cannot be cancelled/);

console.log("✓ Notifications route contracts verified");

// ─── Environments Routes ─────────────────────────────────────────────────

const listEnvSection = doc.match(/## GET \/environments.*?(?=---)/s)?.[0] ?? "";
assert.match(listEnvSection, /List all environments/);
assert.match(listEnvSection, /Minimum workspace role: \*\*admin\*\*/);

const createEnvSection = doc.match(/## POST \/environments.*?(?=---)/s)?.[0] ?? "";
assert.match(createEnvSection, /Create a new environment/);
assert.match(createEnvSection, /name.*string.*Yes.*Unique environment name/);
assert.match(createEnvSection, /connection_id.*UUID or null.*No.*Primary connection/);
assert.match(createEnvSection, /rank.*integer.*No.*Ordering rank/);

assert.match(types, /export interface MigrationEnvironmentRequest/);
assert.match(types, /name: string/);
assert.match(types, /connection_id\?: string \| null/);
assert.match(types, /rank\?: number/);

const patchEnvSection = doc.match(/## PATCH \/environments\/\{environment_id\}.*?(?=---)/s)?.[0] ?? "";
assert.match(patchEnvSection, /Update an environment/);

assert.match(types, /export type MigrationEnvironmentPatchRequest/);
assert.match(types, /Partial<MigrationEnvironmentRequest>/);

console.log("✓ Environments route contracts verified");

// ─── Promotion Runs Routes ──────────────────────────────────────────────

const createPromoSection = doc.match(/## POST \/\{source_connection_id\}\/series\/\{series_id\}\/promotion-runs.*?(?=---)/s)?.[0] ?? "";
assert.match(createPromoSection, /Create a promotion run/);
assert.match(createPromoSection, /target_connection_id.*UUID.*Yes.*Target environment/);
assert.match(createPromoSection, /idempotency_key.*string or null.*No.*Prevent duplicate/);

assert.match(types, /export interface MigrationPromotionRunRequest/);
assert.match(types, /target_connection_id: string/);
assert.match(types, /idempotency_key\?: string \| null/);

console.log("✓ Promotion Runs route contracts verified");

console.log("\n✅ Secondary route contract tests passed!");
console.log("   Verified: apply-all, export, approvals, apply-windows, governance, notifications, environments, promotions");