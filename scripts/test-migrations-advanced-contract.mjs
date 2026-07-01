import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const doc = readFileSync("src/docs/api/migrations.md", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");

// ─── Series Tree ─────────────────────────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/series\/tree/);
assert.match(doc, /migration_series_tree\.v1/);
assert.match(types, /export interface MigrationSeriesTreeResponse/);
console.log("✓ Series tree contract verified");

// ─── Series Simulation ────────────────────────────────────────────────────

assert.match(doc, /## POST \/\{connection_id\}\/series\/\{series_id\}\/simulate/);
assert.match(doc, /migration_series_simulation\.v1/);
assert.match(types, /export interface MigrationSeriesSimulationDetail/);
console.log("✓ Series simulation contract verified");

// ─── Series Compare ──────────────────────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/series\/\{source_series_id\}\/compare\/\{target_series_id\}/);
console.log("✓ Series compare contract verified");

// ─── Diagnostics ─────────────────────────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/admin\/diagnostics/);
assert.match(doc, /migration_rollout_diagnostics\.v1/);
assert.match(types, /export interface MigrationDiagnosticsDetail/);
console.log("✓ Diagnostics contract verified");

// ─── Conflict Diff ──────────────────────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/\{migration_id\}\/conflict-diff/);
assert.match(doc, /migration_conflict_diff\.v1/);
assert.match(types, /export interface MigrationConflictDiffDetail/);
console.log("✓ Conflict diff contract verified");

// ─── Explain Conflicts ───────────────────────────────────────────────────

assert.match(doc, /## POST \/\{connection_id\}\/\{migration_id\}\/explain-conflicts/);
assert.match(doc, /migration_conflict_ai_explanation\.v1/);
assert.match(types, /export interface MigrationExplainConflictsDetail/);
console.log("✓ Explain conflicts contract verified");

// ─── Split ───────────────────────────────────────────────────────────────

assert.match(doc, /## POST \/\{connection_id\}\/\{migration_id\}\/split/);
assert.match(doc, /migration_split\.v1/);
assert.match(types, /export interface MigrationSplitRequest/);
assert.match(types, /export interface MigrationSplitDetail/);
console.log("✓ Split contract verified");

// ─── Suggest Rename Resolution ──────────────────────────────────────────

assert.match(doc, /## POST \/\{connection_id\}\/\{migration_id\}\/suggest-rename-resolution/);
assert.match(doc, /migration_rename_resolution_suggestion\.v1/);
assert.match(types, /export interface MigrationSuggestRenameResolutionRequest/);
assert.match(types, /export interface MigrationSuggestRenameResolutionDetail/);
console.log("✓ Suggest rename resolution contract verified");

// ─── Split Response Type ─────────────────────────────────────────────────

assert.match(types, /export interface SplitMigrationResponse/);
assert.match(types, /contract: "migration_split.v1"/);
console.log("✓ SplitMigrationResponse type verified");

// ─── Notification Dispatch ───────────────────────────────────────────────

assert.match(doc, /## POST \/\{connection_id\}\/notifications\/dispatch/);
assert.match(types, /export interface MigrationNotificationDispatchRequest/);
console.log("✓ Notification dispatch contract verified");

// ─── Notification Failed ─────────────────────────────────────────────────

assert.match(doc, /## POST \/\{connection_id\}\/notifications\/\{notification_id\}\/failed/);
assert.match(types, /export interface MigrationNotificationFailedRequest/);
console.log("✓ Notification failed contract verified");

// ─── Apply Windows Governance Error ─────────────────────────────────────

assert.match(doc, /## POST \/\{connection_id\}\/apply-windows/);
assert.match(doc, /GOVERNANCE_POLICY_MALFORMED/);
assert.match(doc, /## PATCH \/\{connection_id\}\/apply-windows\/\{window_id\}/);
console.log("✓ Apply windows governance error codes verified");

// ─── Promotion Action Request ────────────────────────────────────────────

assert.match(doc, /## POST \/promotion-runs\/\{promotion_run_id\}\/apply/);
assert.match(types, /export interface MigrationPromotionActionRequest/);
console.log("✓ Promotion action request verified");

// ─── Rename Suggestion Interface ─────────────────────────────────────────

assert.match(types, /export interface MigrationRenameSuggestion/);
assert.match(types, /old_name: string/);
assert.match(types, /new_name: string/);
console.log("✓ MigrationRenameSuggestion interface verified");

// ─── Series Tree Fields ──────────────────────────────────────────────────

assert.match(types, /items: MigrationApiObject/);
assert.match(types, /total: number/);
assert.match(types, /active_series_id: string/);
console.log("✓ Series tree response fields verified");

// ─── Diagnostics Fields ──────────────────────────────────────────────────

assert.match(types, /workspace_id: string/);
assert.match(types, /status: "pass"/);
console.log("✓ Diagnostics response fields verified");

// ─── Conflict Diff Fields ───────────────────────────────────────────────

assert.match(types, /migration_id: string/);
assert.match(types, /recommended_actions: Array/);
console.log("✓ Conflict diff response fields verified");

// ─── Rename Resolution Fields ───────────────────────────────────────────

assert.match(types, /suggestions: MigrationRenameSuggestion/);
assert.match(types, /risks: string/);
assert.match(types, /required_approval: boolean/);
assert.match(types, /auto_applied: boolean/);
console.log("✓ Rename resolution response fields verified");

console.log("\n✅ Advanced route contracts passed!");
console.log("   Verified: series tree/simulation, diagnostics, conflict-diff, explain-conflicts, split, suggest-rename");