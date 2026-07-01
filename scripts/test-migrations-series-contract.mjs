import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const doc = readFileSync("src/docs/api/migrations.md", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const api = readFileSync("src/lib/api/engine/migrations.ts", "utf8");

// ─── Series Routes ──────────────────────────────────────────────────────

const listSeriesSection = doc.match(/## GET \/\{connection_id\}\/series.*?(?=---)/s)?.[0] ?? "";
assert.match(listSeriesSection, /List all migration series/);
assert.match(listSeriesSection, /Minimum workspace role: \*\*viewer\*\*/);
assert.match(listSeriesSection, /limit.*integer.*No.*1–100.*default 50/s);
assert.match(listSeriesSection, /offset.*integer.*No.*default 0/s);
assert.match(listSeriesSection, /status.*string.*No.*active.*archived.*merged.*abandoned/s);
assert.match(listSeriesSection, /include_migrations.*boolean.*No.*Include migrations/);

const seriesTreeSection = doc.match(/## GET \/\{connection_id\}\/series\/tree.*?(?=---)/s)?.[0] ?? "";
assert.match(seriesTreeSection, /Get the full series tree/);
assert.match(seriesTreeSection, /active_series_id.*UUID or null.*The ID of the currently active/);
assert.match(seriesTreeSection, /contract.*migration_series_tree\.v1/);
assert.match(seriesTreeSection, /Use `contract` for type-safe response/);

assert.match(types, /export interface MigrationSeriesTreeResponse/);
assert.match(types, /items: MigrationApiObject\[\]/);
assert.match(types, /total: number/);
assert.match(types, /limit: number/);
assert.match(types, /offset: number/);
assert.match(types, /active_series_id: string \| null/);
assert.match(types, /contract: "migration_series_tree.v1"/);

const createSeriesSection = doc.match(/## POST \/\{connection_id\}\/series.*?(?=---)/s)?.[0] ?? "";
assert.match(createSeriesSection, /Create a new migration series/);
assert.match(createSeriesSection, /Minimum workspace role: \*\*editor\*\*/);
assert.match(createSeriesSection, /name.*string.*Yes.*1–255 chars/);
assert.match(createSeriesSection, /description.*string or null.*No.*Series description/);
assert.match(createSeriesSection, /parent_series_id.*UUID or null.*No.*Parent series for branching/);

assert.match(types, /export interface MigrationSeriesRequest/);
assert.match(types, /name: string/);
assert.match(types, /description\?: string \| null/);
assert.match(types, /parent_series_id\?: string \| null/);

const getSeriesSection = doc.match(/## GET \/\{connection_id\}\/series\/\{series_id\}.*?(?=---)/s)?.[0] ?? "";
assert.match(getSeriesSection, /Get a specific series/);

const patchSeriesSection = doc.match(/## PATCH \/\{connection_id\}\/series\/\{series_id\}.*?(?=---)/s)?.[0] ?? "";
assert.match(patchSeriesSection, /Update a series/);

assert.match(types, /export type MigrationSeriesPatchRequest/);
assert.match(types, /Partial<MigrationSeriesRequest>/);

const activateSection = doc.match(/## POST \/\{connection_id\}\/series\/\{series_id\}\/activate.*?(?=---)/s)?.[0] ?? "";
assert.match(activateSection, /Activate a series/);
assert.match(activateSection, /Minimum workspace role: \*\*admin\*\*/);
assert.match(activateSection, /idempotency_key.*string or null.*No.*Prevent duplicate activation/);

const archiveSection = doc.match(/## POST \/\{connection_id\}\/series\/\{series_id\}\/archive.*?(?=---)/s)?.[0] ?? "";
assert.match(archiveSection, /Archive a series/);
assert.match(archiveSection, /series_operation_lock_contention.*409.*Another series operation/);

const restoreSection = doc.match(/## POST \/\{connection_id\}\/series\/\{series_id\}\/restore.*?(?=---)/s)?.[0] ?? "";
assert.match(restoreSection, /Restore an archived series/);

const compareSection = doc.match(/## GET \/\{connection_id\}\/series\/\{source_series_id\}\/compare\/\{target_series_id\}.*?(?=---)/s)?.[0] ?? "";
assert.match(compareSection, /Compare two series/);

const rebaseSection = doc.match(/## POST \/\{connection_id\}\/series\/\{source_series_id\}\/rebase.*?(?=---)/s)?.[0] ?? "";
assert.match(rebaseSection, /Rebase a series/);
assert.match(rebaseSection, /target_series_id.*string or null.*Target series to rebase onto/);
assert.match(rebaseSection, /reason.*string or null.*No.*Reason for rebase/);
assert.match(rebaseSection, /idempotency_key.*string or null.*No.*Prevent duplicate/);

assert.match(types, /export interface MigrationSeriesOperationRequest/);
assert.match(types, /target_series_id\?: string \| null/);
assert.match(types, /reason\?: string \| null/);
assert.match(types, /idempotency_key\?: string \| null/);

const mergeSection = doc.match(/## POST \/\{connection_id\}\/series\/\{source_series_id\}\/merge.*?(?=---)/s)?.[0] ?? "";
assert.match(mergeSection, /Merge one series into another/);

const simulateSection = doc.match(/## POST \/\{connection_id\}\/series\/\{series_id\}\/simulate.*?(?=---)/s)?.[0] ?? "";
assert.match(simulateSection, /Simulate series application/);
assert.match(simulateSection, /target_series_id.*string or null.*No.*Target series for diff simulation/);
assert.match(simulateSection, /include_sql.*boolean.*No.*Include SQL statements/);
assert.match(simulateSection, /contract.*migration_series_simulation\.v1/);
assert.match(simulateSection, /projection_complete.*boolean.*Whether all SQL was fully projected/);
assert.match(simulateSection, /projection_confidence.*full.*partial.*low/s);

assert.match(types, /export interface MigrationSimulationRequest/);
assert.match(types, /target_series_id\?: string \| null/);
assert.match(types, /include_sql\?: boolean/);

assert.match(types, /export interface MigrationSeriesSimulationDetail/);
assert.match(types, /contract: "migration_series_simulation.v1"/);
assert.match(types, /projection_complete: boolean/);
assert.match(types, /projection_confidence: "full" | "partial" | "low"/);

console.log("✓ Series route contracts verified");

// ─── Promotion Runs (Detailed) ─────────────────────────────────────────

const driftCheckSection = doc.match(/## POST \/promotion-runs\/\{promotion_run_id\}\/drift-check.*?(?=---)/s)?.[0] ?? "";
assert.match(driftCheckSection, /Run drift detection/);

const getPromoSection = doc.match(/## GET \/promotion-runs\/\{promotion_run_id\}.*?(?=---)/s)?.[0] ?? "";
assert.match(getPromoSection, /Get promotion run status/);

const importSection = doc.match(/## POST \/promotion-runs\/\{promotion_run_id\}\/import.*?(?=---)/s)?.[0] ?? "";
assert.match(importSection, /Import promotion run schema/);

const applyPromoSection = doc.match(/## POST \/promotion-runs\/\{promotion_run_id\}\/apply.*?(?=---)/s)?.[0] ?? "";
assert.match(applyPromoSection, /Apply the promotion run/);
assert.match(applyPromoSection, /force_apply.*boolean.*No.*Default.*false/);
assert.match(applyPromoSection, /confirmed.*boolean.*No.*Default.*false/);
assert.match(applyPromoSection, /confirm_token.*string or null.*No.*Required when confirmed/);
assert.match(applyPromoSection, /backup_id.*UUID or null.*No/);

assert.match(types, /export interface MigrationPromotionActionRequest/);
assert.match(types, /idempotency_key\?: string \| null/);
assert.match(types, /force_apply\?: boolean/);
assert.match(types, /confirmed\?: boolean/);
assert.match(types, /confirm_token\?: string \| null/);
assert.match(types, /backup_id\?: string \| null/);

const cancelPromoSection = doc.match(/## POST \/promotion-runs\/\{promotion_run_id\}\/cancel.*?(?=---)/s)?.[0] ?? "";
assert.match(cancelPromoSection, /Cancel a promotion run/);

const bundleSection = doc.match(/## GET \/promotion-runs\/\{promotion_run_id\}\/bundle.*?(?=---)/s)?.[0] ?? "";
assert.match(bundleSection, /Get the promotion bundle/);
assert.match(bundleSection, /contract.*migration_promotion_bundle\.v1/);

console.log("✓ Promotion Runs detailed contracts verified");

// ─── Diagnostics / Advanced Routes ─────────────────────────────────────

const diagSection = doc.match(/## GET \/\{connection_id\}\/admin\/diagnostics.*?(?=---)/s)?.[0] ?? "";
assert.match(diagSection, /Collect migration rollout diagnostics/);
assert.match(diagSection, /Minimum workspace role: \*\*admin\*\*/);
assert.match(diagSection, /contract.*migration_rollout_diagnostics\.v1/);
assert.match(diagSection, /workspace_id.*UUID.*Workspace scoping/);
assert.match(diagSection, /generated_at.*string.*ISO timestamp/);
assert.match(diagSection, /status.*pass.*warning/);
assert.match(diagSection, /total_findings.*integer.*Total number of findings/);
assert.match(diagSection, /checks.*object.*Per-check diagnostic results/);
assert.match(diagSection, /backfill_safety.*object.*Backfill safety analysis/);

assert.match(types, /export interface MigrationDiagnosticsDetail/);
assert.match(types, /contract: "migration_rollout_diagnostics.v1"/);
assert.match(types, /workspace_id: string/);
assert.match(types, /connection_id: string \| null/);
assert.match(types, /generated_at: string/);
assert.match(types, /status: "pass" | "warning"/);
assert.match(types, /total_findings: number/);
assert.match(types, /checks: Record<string, unknown>/);
assert.match(types, /backfill_safety: Record<string, unknown>/);

const conflictDiffSection = doc.match(/## GET \/\{connection_id\}\/\{migration_id\}\/conflict-diff.*?(?=---)/s)?.[0] ?? "";
assert.match(conflictDiffSection, /Get a detailed conflict diff/);
assert.match(conflictDiffSection, /Minimum workspace role: \*\*viewer\*\*/);
assert.match(conflictDiffSection, /schema_name.*string.*No.*1-63 characters.*public/s);
assert.match(conflictDiffSection, /contract.*migration_conflict_diff\.v1/);
assert.match(conflictDiffSection, /projection_complete.*boolean.*Whether all SQL was fully projected/);
assert.match(conflictDiffSection, /conflicts_by_object.*array.*Per-object conflict details/);
assert.match(conflictDiffSection, /recommended_actions.*array.*code.*label/s);

assert.match(types, /export interface MigrationConflictDiffDetail/);
assert.match(types, /contract: "migration_conflict_diff.v1"/);
assert.match(types, /migration_id: string/);
assert.match(types, /connection_id: string/);
assert.match(types, /series_id: string/);
assert.match(types, /projection_complete: boolean/);
assert.match(types, /recommended_actions: Array<{ code: string; label: string }>/);

const explainSection = doc.match(/## POST \/\{connection_id\}\/\{migration_id\}\/explain-conflicts.*?(?=---)/s)?.[0] ?? "";
assert.match(explainSection, /Explain conflicts using AI/);
assert.match(explainSection, /Minimum workspace role: \*\*editor\*\*/);
assert.match(explainSection, /prompt.*string or null.*No.*Custom prompt/);
assert.match(explainSection, /include_sql.*boolean.*No.*Default.*false/);
assert.match(explainSection, /use_thinking_model.*boolean.*No.*Default.*false/);
assert.match(explainSection, /contract.*migration_conflict_ai_explanation\.v1/);
assert.match(explainSection, /advisory.*summary.*explanation.*recommended_resolution/s);
assert.match(explainSection, /safety.*risk_level.*concerns/s);
assert.match(explainSection, /AI quota exhaustion.*429/);
assert.match(explainSection, /AI service unavailability.*503/);
assert.match(explainSection, /AI context too large.*413/);
assert.match(explainSection, /AI provider error.*502/);

assert.match(types, /export interface MigrationExplainConflictsRequest/);
assert.match(types, /prompt\?: string \| null/);
assert.match(types, /include_sql\?: boolean/);

assert.match(types, /export interface MigrationExplainConflictsDetail/);
assert.match(types, /contract: "migration_conflict_ai_explanation.v1"/);
assert.match(types, /advisory: \{/);
assert.match(types, /summary: string/);
assert.match(types, /explanation: string/);
assert.match(types, /recommended_resolution: string/);
assert.match(types, /safety: \{/);
assert.match(types, /risk_level: string/);
assert.match(types, /concerns: unknown\[\]/);

const splitSection = doc.match(/## POST \/\{connection_id\}\/\{migration_id\}\/split.*?(?=---)/s)?.[0] ?? "";
assert.match(splitSection, /Split a migration into multiple smaller migrations/);
assert.match(splitSection, /Minimum workspace role: \*\*editor\*\*/);
assert.match(splitSection, /split_groups.*number.*Yes.*2D array of statement indexes/);
assert.match(splitSection, /labels.*array of strings.*No.*Labels for new migrations/);
assert.match(splitSection, /idempotency_key.*string or null.*No.*Prevent duplicate/);
assert.match(splitSection, /contract.*migration_split\.v1/);
assert.match(splitSection, /original_migration_id.*UUID.*migration that was split/);
assert.match(splitSection, /superseded_by_migration_ids.*array of UUIDs.*IDs of the new migrations/);
assert.match(splitSection, /idempotent_replay.*boolean.*True if this was a replay/);

assert.match(types, /export interface MigrationSplitRequest/);
assert.match(types, /split_groups: number\[\]\[\]/);
assert.match(types, /labels\?: string\[\]/);
assert.match(types, /idempotency_key\?: string \| null/);

assert.match(types, /export interface MigrationSplitDetail/);
assert.match(types, /contract: "migration_split.v1"/);
assert.match(types, /original_migration_id: string/);
assert.match(types, /superseded_by_migration_ids: string\[\]/);
assert.match(types, /migrations: MigrationResponse\[\]/);
assert.match(types, /idempotent_replay: boolean/);

const suggestRenameSection = doc.match(/## POST \/\{connection_id\}\/\{migration_id\}\/suggest-rename-resolution.*?(?=---)/s)?.[0] ?? "";
assert.match(suggestRenameSection, /Generate deterministic rename resolution suggestions/);
assert.match(suggestRenameSection, /Minimum workspace role: \*\*viewer\*\*/);
assert.match(suggestRenameSection, /object_name.*string or null.*No.*Specific object to analyze/);
assert.match(suggestRenameSection, /include_alternatives.*boolean.*No.*Include alternative suggestions/);
assert.match(suggestRenameSection, /contract.*migration_rename_resolution_suggestion\.v1/);
assert.match(suggestRenameSection, /old_name.*new_name.*object_type.*sql/s);
assert.match(suggestRenameSection, /risks.*Human-readable risks/);
assert.match(suggestRenameSection, /required_approval.*Whether governance approval will be needed/);
assert.match(suggestRenameSection, /auto_applied.*Always.*false/);

assert.match(types, /export interface MigrationSuggestRenameResolutionRequest/);
assert.match(types, /object_name\?: string \| null/);
assert.match(types, /include_alternatives\?: boolean/);

assert.match(types, /export interface MigrationRenameSuggestion/);
assert.match(types, /old_name: string/);
assert.match(types, /new_name: string/);
assert.match(types, /object_type: string/);
assert.match(types, /sql: string/);

assert.match(types, /export interface MigrationSuggestRenameResolutionDetail/);
assert.match(types, /contract: "migration_rename_resolution_suggestion.v1"/);
assert.match(types, /suggestions: MigrationRenameSuggestion\[\]/);
assert.match(types, /risks: string\[\]/);
assert.match(types, /required_approval: boolean/);
assert.match(types, /required_confirmation: boolean/);
assert.match(types, /auto_applied: boolean/);

console.log("✓ Advanced routes contracts verified");

// ─── Force Audits / Events ───────────────────────────────────────────────

const forceAuditSection = doc.match(/## GET \/\{connection_id\}\/force-audits.*?(?=---)/s)?.[0] ?? "";
assert.match(forceAuditSection, /List force-apply audit history/);
assert.match(forceAuditSection, /retain_until.*string or null.*Timestamp until which to retain/);
assert.match(forceAuditSection, /legal_hold.*boolean.*Whether the audit is under legal hold/);

assert.match(types, /export interface MigrationRetentionRequest/);
assert.match(types, /retain_until\?: string \| null/);
assert.match(types, /legal_hold\?: boolean/);
assert.match(types, /reason\?: string \| null/);

const eventsSection = doc.match(/## GET \/\{connection_id\}\/events.*?(?=---)/s)?.[0] ?? "";
assert.match(eventsSection, /List migration events/);
assert.match(eventsSection, /event_type.*string.*No.*Filter by event type/);
assert.match(eventsSection, /migration_id.*string.*No.*Filter by migration/);
assert.match(eventsSection, /limit.*integer.*No.*1–100.*default 50/s);

console.log("✓ Force Audits / Events route contracts verified");

// ─── API Methods Verification ──────────────────────────────────────────

const seriesMethods = [
  "listSeries(", "getSeriesTree(", "createSeries(", "getSeries(", "updateSeries(",
  "activateSeries(", "archiveSeries(", "restoreSeries(", "compareSeries(",
  "rebaseSeries(", "mergeSeries(", "simulateSeries(",
];

for (const method of seriesMethods) {
  assert.match(api, new RegExp(method));
}

const promoMethods = [
  "createPromotionRun(", "runDriftCheck(", "getPromotionRun(",
  "importPromotionRun(", "applyPromotionRun(", "cancelPromotionRun(", "getPromotionBundle(",
];

for (const method of promoMethods) {
  assert.match(api, new RegExp(method));
}

const advancedMethods = [
  "diagnostics(", "conflictDiff(", "explainConflicts(", "split(", "suggestRenameResolution(",
];

for (const method of advancedMethods) {
  assert.match(api, new RegExp(method));
}

console.log("✓ All series, promotion, and advanced API methods verified");

// ─── Enums Verification ─────────────────────────────────────────────────

assert.match(types, /export type MigrationLifecycleState/);
assert.match(types, /export type MigrationExecutionStatus/);
assert.match(types, /export type MigrationGeneratedBy/);
assert.match(types, /export type MigrationRiskLevel/);
assert.match(types, /export type MigrationConflictStrategy/);
assert.match(types, /export type MigrationSeriesStatus/);

assert.match(types, /MigrationConflictStrategy.*"convert_to_rename"/);

console.log("✓ All migration enums defined");

console.log("\n✅ Advanced route contract tests passed!");
console.log("   Verified: series, promotions, diagnostics, conflict-diff, explain-conflicts, split, suggest-rename");