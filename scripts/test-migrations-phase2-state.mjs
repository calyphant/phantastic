import assert from "node:assert/strict";
import { createMigrationAdminState } from "../src/lib/stores/migrations/admin.svelte.ts";
import { createMigrationApplyFlowState } from "../src/lib/stores/migrations/apply-flow.svelte.ts";
import { createMigrationApprovalState } from "../src/lib/stores/migrations/approval.svelte.ts";
import { createMigrationDetailState } from "../src/lib/stores/migrations/detail.svelte.ts";
import { createMigrationGovernanceState } from "../src/lib/stores/migrations/governance.svelte.ts";
import { createMigrationPromotionState } from "../src/lib/stores/migrations/promotion.svelte.ts";
import { createMigrationSeriesState } from "../src/lib/stores/migrations/series.svelte.ts";
import { createMigrationTimelineState } from "../src/lib/stores/migrations/timeline.svelte.ts";

const ok = (data) => ({
  ok: true,
  data,
  meta: { status: 200, headers: new Headers(), contentType: "application/json" },
});
const fail = (code, status = 409) => ({
  ok: false,
  error: {
    error: code,
    detail: { code: code.toUpperCase(), message: code, next_actions: ["refresh"] },
    status,
  },
  meta: { status, headers: new Headers(), contentType: "application/json" },
});

const migration = {
  id: "m1",
  version: "v1",
  label: "one",
  applied: false,
  order_index: 1,
  status: "pending",
  derived_status: "pending",
  execution_status: "pending",
  parent_id: null,
  series_id: "s1",
  series_name: "main",
  series_status: "active",
  active_series_id: "s1",
  is_active_series: true,
  is_archived_series: false,
  connection_id: "c1",
  checksum: "sha",
  up_sql: "select 1",
  down_sql: null,
  applied_at: null,
  rolled_back_at: null,
  error: null,
  generated_by: "manual",
  syntax_valid: true,
  has_conflict: false,
  pending_predecessor_count: 0,
  apply_lease_state: null,
  risk_level: null,
  requires_confirmation: false,
  approval_status: null,
  force_apply_allowed: false,
  created_at: "2026-01-01T00:00:00Z",
};
const paginated = (items = []) => ({ items, total: items.length, limit: 100, offset: 0 });
const api = {
  classifyFailure: (failure) => failure.error.detail.code.toLowerCase(),
  list: async (_c, params) => ok(params.table_name ? [] : [migration]),
  conflicts: async () => fail("unresolved_conflicts"),
  applyStatus: async () =>
    ok({
      applying: true,
      migration_id: "m1",
      migration_version: "v1",
      started_at: "now",
      user_id: "u1",
    }),
  get: async (_c, id) => (id === "missing" ? fail("migration_not_found", 404) : ok(migration)),
  export: async () => ok({ filename: "m.sql", content: "select 1", content_type: "text/sql" }),
  conflictDiff: async () =>
    ok({
      contract: "migration_conflict_diff.v1",
      migration_id: "m1",
      connection_id: "c1",
      series_id: "s1",
      projection_complete: false,
      unsupported_sql_fragments: [],
      before_live_object_summary: {},
      incoming_projected_object_summary: {},
      pending_projected_object_summary: {},
      final_projected_object_if_applied_in_current_order: {},
      conflicts_by_object: [],
      sql_preview: {},
      recommended_actions: [],
    }),
  explainConflicts: async () => fail("unresolved_conflicts"),
  suggestRenameResolution: async () =>
    ok({
      contract: "migration_rename_resolution_suggestion.v1",
      migration_id: "m1",
      connection_id: "c1",
      suggestions: [],
      risks: [],
      required_approval: false,
      required_confirmation: false,
      auto_applied: false,
    }),
  apply: async (_c, _m, body) =>
    body.idempotency_key ? ok({ ...migration, applied: true }) : fail("stale_idempotency_key"),
  applyAll: async () => ok([migration]),
  rollback: async () => ok(migration),
  delete: async () => ok(undefined),
  listSeries: async () =>
    ok(
      paginated([
        {
          id: "s1",
          status: "active",
          is_active: true,
          migrations: [],
          name: "main",
          workspace_id: "w1",
          connection_id: "c1",
          description: null,
          base_migration_id: null,
          created_by: null,
          created_at: "now",
          updated_at: "now",
          archived_at: null,
          merged_at: null,
          retention_hold: false,
          retention_policy_state: {},
          deletion_policy_state: {},
          pending_count: 0,
          applied_count: 0,
          failed_count: 0,
          head_migration: null,
          tail_migration: null,
          conflict_summary: {},
          approval_summary: {},
          last_activity_at: null,
        },
      ])
    ),
  getSeriesTree: async () =>
    ok({
      items: [],
      total: 0,
      limit: 100,
      offset: 0,
      active_series_id: null,
      contract: "migration_series_tree.v1",
    }),
  createSeries: async () => ok({ id: "s2", is_active: false }),
  updateSeries: async () => ok({ id: "s1" }),
  activateSeries: async () =>
    ok({ previous_series: null, new_series: { id: "s1" }, pending_count: 0, warnings: [] }),
  archiveSeries: async () => ok({ id: "s1" }),
  restoreSeries: async () => ok({ id: "s1" }),
  compareSeries: async () =>
    ok({
      source_series_id: "s1",
      target_series_id: "s2",
      common_ancestor: null,
      common_ancestor_status: "none",
      migrations_only_in_source: [],
      migrations_only_in_target: [],
      affected_object_overlap: [],
      sql_checksum_overlap: [],
      conflict_severity_summary: {},
      projected_validation: {},
      projection_uncertainty: {},
      merge_status: "clean",
      warnings: [],
    }),
  rebaseSeries: async () => fail("series_operation_lock_contention"),
  mergeSeries: async () => ok({}),
  simulateSeries: async () => fail("projected_chain_validation_failed"),
  listConnectionApprovalRequests: async () => ok(paginated()),
  approvalStatus: async () => ok({ status: "pending" }),
  listApprovalComments: async () => ok(paginated()),
  createApprovalRequest: async () => fail("self_approval_forbidden"),
  reviewApproval: async () => fail("duplicate_reviewer_decision"),
  cancelApproval: async () => ok({ status: "cancelled" }),
  addApprovalComment: async () => ok({ id: "comment" }),
  getGovernancePolicy: async () => ok({}),
  updateGovernancePolicy: async () => fail("optimistic_concurrency_version_mismatch"),
  listApplyWindows: async () => ok(paginated()),
  createApplyWindow: async () => ok({ id: "w1" }),
  updateApplyWindow: async () => ok({ id: "w1" }),
  deleteApplyWindow: async () => fail("apply_window_not_found", 404),
  listEnvironments: async () => ok({ items: [], total: 0 }),
  createPromotionRun: async () => ok({ id: "run1", status: "created", items: [] }),
  getPromotionRun: async () => ok({ id: "run1", status: "loaded", items: [] }),
  runDriftCheck: async () => fail("promotion_drift_stale"),
  importPromotionRun: async () => fail("promotion_import_invalid"),
  applyPromotionRun: async () => fail("backup_required"),
  cancelPromotionRun: async () => ok({ id: "run1", status: "cancelled", items: [] }),
  getPromotionBundle: async () => fail("promotion_bundle_not_found", 404),
  listForceAudits: async () => ok(paginated()),
  updateForceAuditRetention: async () => fail("optimistic_concurrency_version_mismatch"),
  listEvents: async () => ok(paginated()),
  updateEventRetention: async () => fail("migration_event_not_found", 404),
  listNotifications: async () => ok(paginated()),
  dispatchNotifications: async () => fail("notification_dispatch_permanently_failed"),
  retryNotification: async () => fail("notification_not_found", 404),
  deadLetterNotification: async () => ok({ id: "n1" }),
  cancelNotification: async () => ok({ id: "n1" }),
  diagnostics: async () =>
    ok({
      contract: "migration_rollout_diagnostics.v1",
      workspace_id: "w1",
      connection_id: "c1",
      generated_at: "now",
      status: "warning",
      total_findings: 1,
      checks: {},
      backfill_safety: {},
    }),
};
const ctx = { workspaceSlug: "w", connectionId: "c1", api, getToken: () => "token" };

const timeline = createMigrationTimelineState(ctx);
await timeline.load();
assert.equal(timeline.list.status, "success");
await timeline.load({ table_name: "orders" });
assert.equal(timeline.emptyReason, "table");
await timeline.loadConflicts();
assert.equal(timeline.blocker.type, "unresolved_conflicts");
await timeline.loadApplyStatus();
assert.equal(timeline.applyStatus.status, "blocked");
timeline.dispose();
assert.equal(timeline.disposed, true);
const detail = createMigrationDetailState(ctx);
await detail.load("m1");
assert.equal(detail.detail.status, "success");
await detail.load("missing");
assert.equal(detail.notFound, true);
await detail.loadConflictDiff();
assert.equal(detail.conflictDiff.status, "success");
await detail.explainConflicts();
assert.equal(detail.explanation.status, "error");
detail.dispose();
let refreshed = 0;
const flow = createMigrationApplyFlowState(ctx, async () => {
  refreshed += 1;
});
await flow.apply("m1");
assert.equal(refreshed, 1);
flow.forceReason = "too short";
assert.equal(flow.validateForceReason(), false);
flow.reset();
assert.equal(flow.pendingAction, null);
const series = createMigrationSeriesState(ctx);
await series.load();
assert.equal(series.activeSeriesId, "s1");
series.select("s1");
assert.equal(series.selectedReadOnly(), false);
await series.rebase("s1", { target_series_id: "s2" });
assert.equal(series.blocker.type, "series_operation_lock_contention");
await series.simulate("s1");
assert.equal(series.simulation.status, "blocked");
series.dispose();
const approval = createMigrationApprovalState(ctx);
await approval.loadQueue();
assert.equal(approval.queue.status, "empty");
await approval.request("m1", { reason: "review" });
assert.equal(approval.blocker.type, "self_approval_forbidden");
approval.dispose();
const governance = createMigrationGovernanceState(ctx);
assert.equal(governance.validateWindowTimezone("UTC"), true);
await governance.deleteWindow("w1", { reason: "old" });
assert.equal(governance.blocker.type, "apply_window_not_found");
governance.dispose();
const promotion = createMigrationPromotionState(ctx);
await promotion.loadEnvironments();
assert.equal(promotion.environments.status, "empty");
await promotion.createRun("s1", { target_connection_id: "c2" });
await promotion.driftCheck();
assert.equal(promotion.blocker.type, "promotion_drift_stale");
promotion.dispose();
const admin = createMigrationAdminState(ctx);
await admin.loadDiagnostics();
assert.equal(admin.diagnostics.data.status, "warning");
await admin.dispatchNotifications();
assert.equal(admin.blocker.type, "notification_dispatch_permanently_failed");
assert.equal(admin.validateRetention(0), false);
admin.dispose();
