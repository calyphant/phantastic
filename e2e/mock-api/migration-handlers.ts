import { http, HttpResponse, type HttpHandler } from "msw";
import type {
  ApplyStatusResponse,
  ApplyWindowResponse,
  GovernancePolicyResponse,
  MigrationResponse,
  MigrationSeriesResponse,
} from "#lib/api/index.ts";
import {
  activityEvents,
  applyWindows,
  backupList,
  conflictDiff,
  conflictedDetail,
  conflictReport,
  deliveries,
  diagnosticsReport,
  driftClean,
  driftDetected,
  driftFailing,
  driftNeverScanned,
  forceAudits,
  mergeConflictsBlocked,
  mergeConflictsReady,
  renameSuggestions,
  eventsOf,
  leaseFree,
  leaseHeld,
  migrationRow,
  SERIES,
  seriesCompare,
  seriesSimulation,
  seriesTree,
  timeline,
} from "#lib/testing/api/fixtures/migrations.ts";
import { handle, op, type ResolverInfo } from "#lib/testing/api/handlers.ts";
import { approvalHandlers, resetApprovals } from "./approval-handlers.ts";
import {
  adoptOutcome,
  explicitPolicy,
  resetGovernancePolicy,
  setAdoptOutcome,
  storeDrift,
  storeExplicitPolicy,
} from "./governance-policy.ts";
import { emit } from "./socket-hub.ts";
import { state } from "./state.ts";

// Phase 6 task 19: the migrations routes the Timeline reads and writes, over the 230-row fixture
// timeline on every connection the caller's workspace holds. Deletes stay until the next reset.

interface Helpers {
  claimsOf(request: { headers: Headers }): { sub?: string; workspace_id?: string | null } | null;
  unauthorized(): Response;
}

const coded = (status: number, code: string, message = code) =>
  HttpResponse.json(
    { code, error: message, detail: { code, message }, request_id: "mock" } as never,
    { status }
  );

let rows: MigrationResponse[] = structuredClone(timeline);
let lease: ApplyStatusResponse = leaseFree;
let serial = 0;
/** The queued job's timer, cleared on reset so a finished test cannot apply into the next. */
let running: ReturnType<typeof setTimeout> | null = null;
/** The apply windows, as created, updated and deleted (Phase 6 tasks 51 and 52). */
let windows: ApplyWindowResponse[] = structuredClone(applyWindows);
/** The series, as activated (Phase 6 tasks 56 and 57): activation flips `is_active` and the id. */
let series: MigrationSeriesResponse[] = structuredClone(seriesTree.items);
let activeSeriesId: string | null = seriesTree.active_series_id ?? null;
/** The activity events, newest first in the fixture order (Phase 6 task 76, D30). */
let activity: typeof activityEvents = structuredClone(activityEvents);
/** The notification outbox, as retried, cancelled and dead-lettered (Phase 6 task 78, D30). */
let outbox: typeof deliveries = structuredClone(deliveries);
/** The verify chain answers broken while a test set it (Phase 6 task 77, D30). */
let verifyBroken = false;
/** The merge-conflicts read answers mergeable while a test set it (Phase 6 task 86). */
let mergeReady = false;
/** The next single apply answers this refusal once, then clears (Phase 6 task 83, D14). */
let applyRefusal: string | null = null;
/** Rows a test armed with dependents, so their plain DROP TABLE undo is refused (2026-12-13). */
let dependentsOf: Set<string> = new Set();
/** Rows a test turned into a CREATE INDEX CONCURRENTLY rebuild (2026-12-13). */
let concurrentlyOf: Set<string> = new Set();

export function resetMigrations(): void {
  rows = structuredClone(timeline);
  lease = leaseFree;
  if (running) clearTimeout(running);
  running = null;
  windows = structuredClone(applyWindows);
  series = structuredClone(seriesTree.items);
  activeSeriesId = seriesTree.active_series_id ?? null;
  activity = structuredClone(activityEvents);
  outbox = structuredClone(deliveries);
  verifyBroken = false;
  mergeReady = false;
  applyRefusal = null;
  dependentsOf = new Set();
  concurrentlyOf = new Set();
  resetApprovals();
  resetGovernancePolicy();
}

/** A gate's refusal, in the server's `MigrationApplyBlockedDetail` shape. */
function blocked(code: string, message: string, extra: Record<string, unknown> = {}) {
  return HttpResponse.json(
    {
      code,
      error: message,
      detail: {
        status: "blocked",
        code,
        message,
        pending_predecessor_count: 0,
        sql: [],
        conflicts: [],
        next_actions: [],
        warnings: [],
        ...extra,
      },
      request_id: "mock",
    } as never,
    { status: 409 }
  );
}

const frameOf = (event: string, row: MigrationResponse, workspaceId: string) => ({
  event,
  workspace_id: workspaceId,
  connection_id: row.connection_id,
  entity_id: row.id,
  migration_id: row.id,
  migration_label: row.label ?? row.version,
  migration_version: row.version,
  object_schema_epochs: [],
  schema_epoch: null,
  emitted_at: new Date().toISOString(),
});

const startedFrame = (row: MigrationResponse, workspaceId: string) => ({
  ...frameOf("migration_apply_started", row, workspaceId),
  affected_objects: row.affected_objects ?? [],
  migration_status: "applying",
  risk_level: row.risk_level ?? null,
  source_action: "apply_registered",
  source_domain: "migrations",
  refresh_targets: { extensions: [], policies: [], schemas: [], screens: [], tables: [] },
});

function markApplied(row: MigrationResponse): void {
  Object.assign(row, {
    applied: true,
    applied_at: new Date().toISOString(),
    error: null,
    execution_status: "applied",
    status: "applied",
    status_label: "Applied",
    derived_status: "applied",
    pending_predecessor_count: 0,
    apply_lease_state: null,
  });
}

function markRolledBack(row: MigrationResponse): void {
  Object.assign(row, {
    applied: false,
    rolled_back_at: new Date().toISOString(),
    error: null,
  });
}

/**
 * Every row a rollback (single or to) would undo: later in the same series, applied, not yet
 * rolled back. A baseline in the chain freezes the history (2026-12-13, backend question 92):
 * it counts here even though it can never roll back itself, so the old filter — rollback-able
 * rows only — stranded every earlier row behind it.
 */
const laterChain = (target: MigrationResponse): MigrationResponse[] =>
  rows.filter(
    (candidate) =>
      candidate.series_id === target.series_id &&
      candidate.order_index > target.order_index &&
      candidate.applied &&
      !candidate.rolled_back_at
  );

/** The chain rows that could roll back themselves, newest first: the head-first check. */
const laterRollbackable = (target: MigrationResponse): MigrationResponse[] =>
  laterChain(target)
    .filter((candidate) => !candidate.is_baseline && candidate.down_sql != null)
    .sort((a, b) => b.order_index - a.order_index);

/** The chain rows no rollback can undo, newest first, with the code each refuses with. */
const chainBlockers = (target: MigrationResponse) =>
  laterChain(target)
    // Judged from the record alone, as the server judges it: a row whose own reversibility
    // refuses, or which carries a blocker, cannot be undone.
    .filter(
      (candidate) => candidate.reversibility !== "reversible" || candidate.rollback_blocker != null
    )
    .sort((a, b) => b.order_index - a.order_index)
    .map((candidate) => ({
      code:
        candidate.rollback_blocker ??
        (candidate.is_baseline ? "BASELINE_ROLLBACK_FORBIDDEN" : "DOWN_SQL_MISSING"),
      migration_id: candidate.id,
      reversibility: candidate.reversibility ?? "snapshot_required",
      reversibility_justification: candidate.reversibility_justification ?? null,
      version: candidate.version,
    }));

/** Whether the row's down SQL is a lone CREATE INDEX CONCURRENTLY rebuild. */
const isConcurrentRebuild = (row: MigrationResponse): boolean =>
  concurrentlyOf.has(row.id) ||
  /^CREATE\s+INDEX\s+CONCURRENTLY\b/i.test((row.down_sql ?? "").trim().replace(/;$/, ""));

/** The simulation body for rolling back to a target: its hops, dropped objects and estimate. */
const simulationFor = (target: MigrationResponse) => {
  const set = laterChain(target);
  const head = [...set].sort((a, b) => b.order_index - a.order_index)[0] ?? target;
  return {
    target_migration_id: target.id,
    live_head_migration_id: head.id,
    hops: set.length,
    requires_snapshot: false,
    projection_complete: true,
    data_loss_estimate: {
      risk: "none",
      snapshot_required_hops: 0,
      // The server's estimate is always null today; the view words it as Unknown.
      estimated_rows_at_risk: null,
      // The generated type says reason is a string; the null rows estimate is worded here.
      reason: "Row-level loss cannot be estimated from schema-only simulation.",
    },
    reason_codes: [],
    projected_schema: { calyph_schema_version: 2, tables: {} },
    dropped_objects: set.flatMap((row) =>
      (row.affected_objects ?? []).map((object) => `public.${object.table_name}.${object.name}`)
    ),
    restored_objects: [],
  };
};

/** A confirmation challenge in the server's warning shape. */
const challenge = () => ({
  code: "CONFIRMATION_CHALLENGE",
  message: "Confirm",
  confirm_token: `mock-token-${++serial}`,
  expires_in_seconds: 300,
});

const leaseOn = (row: MigrationResponse, taskId: string) =>
  ({
    applying: true,
    migration_id: row.id,
    migration_version: row.version,
    started_at: new Date().toISOString(),
    task_id: taskId,
  }) as ApplyStatusResponse;

const affects = (row: MigrationResponse, table: string) =>
  (row.affected_objects ?? []).some((object) => object.table_name === table);

export function migrationHandlers(h: Helpers): HttpHandler[] {
  /** The caller's connection, or the refusal: any member reads, as the read routes do. */
  function connectionOf(info: ResolverInfo): string | Response {
    const claims = h.claimsOf(info.request);
    if (!claims?.sub || !claims.workspace_id) return h.unauthorized();
    const connection = state.connections.find(
      (c) => c.id === info.params.connection_id && c.workspace_id === claims.workspace_id
    );
    if (!connection) return coded(404, "CONNECTION_NOT_FOUND");
    return connection.id;
  }

  return [
    ...approvalHandlers({
      connectionOf,
      subOf: (info) => h.claimsOf(info.request)?.sub ?? null,
      rowOf: (id) => rows.find((row) => row.id === id),
    }),
    // The series tree (Phase 6 task 56, D23): one read, the server's order, the active id.
    handle(op.getMigrationSeriesTreeApiV1MigrationsConnectionIdSeriesTreeGet, (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      return {
        ...structuredClone(seriesTree),
        items: structuredClone(series),
        active_series_id: activeSeriesId,
        total: series.length,
      };
    }),
    handle(op.getMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdGet, (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      const found = series.find((item) => item.id === info.params.series_id);
      if (!found) return coded(404, "SERIES_NOT_FOUND");
      return structuredClone(found);
    }),
    // Activation (Phase 6 task 57): the key arrives in the query; the answer carries the
    // previous and new series, the pending count and the warnings.
    handle(
      op.activateMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdActivatePost,
      (info) => {
        const connection = connectionOf(info);
        if (typeof connection !== "string") return connection;
        const target = series.find((item) => item.id === info.params.series_id);
        if (!target) return coded(404, "SERIES_NOT_FOUND");
        const previous = series.find((item) => item.id === activeSeriesId) ?? null;
        for (const item of series) item.is_active = item.id === target.id;
        activeSeriesId = target.id;
        return {
          new_series: structuredClone(target),
          previous_series: previous ? structuredClone(previous) : null,
          pending_count: target.pending_count ?? 0,
          warnings: [`New migrations will join ${target.name} for everyone on this connection.`],
        };
      }
    ),
    // Create (Phase 6 task 60): a duplicate name is refused; `activate` flips the active id.
    handle(op.createMigrationSeriesApiV1MigrationsConnectionIdSeriesPost, async (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      const body = (await info.request.json()) as {
        name: string;
        description?: string | null;
        base_migration_id?: string | null;
        copy_pending_changes?: boolean;
        activate?: boolean;
      };
      if (series.some((item) => item.name === body.name)) {
        return coded(409, "SERIES_NAME_NOT_UNIQUE");
      }
      const template = structuredClone(series[1] ?? series[0]!);
      const copied = body.copy_pending_changes
        ? (series.find((item) => item.id === activeSeriesId)?.migrations ?? []).filter(
            (migration) => migration.execution_status === "pending"
          )
        : [];
      const created: MigrationSeriesResponse = {
        ...template,
        id: crypto.randomUUID(),
        name: body.name,
        status: "active",
        is_active: body.activate ?? false,
        description: body.description ?? null,
        base_migration_id: body.base_migration_id ?? null,
        archived_at: null,
        merged_into_series_id: null,
        merged_into_migration_id: null,
        merged_at: null,
        migrations: copied.map((migration) => ({
          ...migration,
          series_name: body.name,
          series_status: "active",
        })),
        head_migration: copied.at(-1) ?? null,
        tail_migration: copied[0] ?? null,
        applied_count: 0,
        pending_count: copied.length,
        failed_count: 0,
        last_activity_at: new Date().toISOString(),
        retention_hold: false,
      };
      if (body.activate) {
        for (const item of series) item.is_active = false;
        activeSeriesId = created.id;
      }
      series.push(created);
      return HttpResponse.json(structuredClone(created) as never, { status: 201 });
    }),
    // Rename, description, retention hold (Phase 6 task 59): only the fields sent change.
    handle(op.updateMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdPatch, async (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      const target = series.find((item) => item.id === info.params.series_id);
      if (!target) return coded(404, "SERIES_NOT_FOUND");
      const body = (await info.request.json()) as {
        name?: string;
        description?: string | null;
        retention_hold?: boolean;
      };
      if (
        body.name !== undefined &&
        series.some((item) => item.id !== target.id && item.name === body.name)
      ) {
        return coded(409, "SERIES_NAME_NOT_UNIQUE");
      }
      if (body.name !== undefined) target.name = body.name;
      if (body.description !== undefined) target.description = body.description;
      if (body.retention_hold !== undefined) {
        target.retention_hold = body.retention_hold;
        target.retention_policy_state = {
          ...target.retention_policy_state,
          retention_hold: body.retention_hold,
          retained: body.retention_hold,
          reason: body.retention_hold ? "retention_hold" : null,
        };
      }
      return structuredClone(target);
    }),
    // Delete (Phase 6 task 59): the active branch and one with applied migrations are refused.
    handle(op.deleteMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdDelete, (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      const target = series.find((item) => item.id === info.params.series_id);
      if (!target) return coded(404, "SERIES_NOT_FOUND");
      if (target.is_active) return coded(409, "ACTIVE_SERIES_CANNOT_BE_DELETED");
      if ((target.applied_count ?? 0) > 0) {
        return coded(409, "SERIES_HAS_APPLIED_MIGRATIONS");
      }
      series = series.filter((item) => item.id !== target.id);
      return { series_id: target.id, series_name: target.name, status: "deleted" as const };
    }),
    // Archive and restore (Phase 6 task 59): a status flip, nothing else.
    handle(
      op.archiveMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdArchivePost,
      (info) => {
        const connection = connectionOf(info);
        if (typeof connection !== "string") return connection;
        const target = series.find((item) => item.id === info.params.series_id);
        if (!target) return coded(404, "SERIES_NOT_FOUND");
        target.status = "archived";
        target.archived_at = new Date().toISOString();
        return structuredClone(target);
      }
    ),
    handle(
      op.restoreMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdRestorePost,
      (info) => {
        const connection = connectionOf(info);
        if (typeof connection !== "string") return connection;
        const target = series.find((item) => item.id === info.params.series_id);
        if (!target) return coded(404, "SERIES_NOT_FOUND");
        target.status = "active";
        target.archived_at = null;
        return structuredClone(target);
      }
    ),
    // Simulate (Phase 6 task 59, D26): billing's fixture is partial; any other branch simulates
    // its pending migrations completely.
    handle(
      op.simulateMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdSimulatePost,
      (info) => {
        const connection = connectionOf(info);
        if (typeof connection !== "string") return connection;
        const target = series.find((item) => item.id === info.params.series_id);
        if (!target) return coded(404, "SERIES_NOT_FOUND");
        if (target.id === SERIES.billing.id) return structuredClone(seriesSimulation);
        const items = (target.migrations ?? [])
          .filter((migration) => migration.execution_status === "pending")
          .map((migration) => ({
            checksum: "sha256:00000000",
            generated_by: "manual",
            has_conflict: false,
            id: migration.id,
            label: migration.label,
            order_index: migration.order_index,
            parent_id: migration.parent_id ?? null,
            series_id: target.id,
            source_action: "add_column" as const,
            source_domain: "migrations",
            syntax_valid: true,
            version: migration.version,
          }));
        return {
          ...structuredClone(seriesSimulation),
          ordered_migrations_included: items,
          pending_head_migration_used: items.at(-1) ?? null,
          projection_complete: true,
          projection_completeness: {
            complete: true,
            confidence: "complete" as const,
            reason_codes: [],
            uncertain_state_present: false,
            unsupported_sql_present: false,
          },
          projection_confidence: "complete" as const,
          simulation_errors: [],
          unsupported_sql_fragments: [],
          unsupported_or_uncertain_state: false,
          validation_summary: { checks: [], valid: true },
          warnings: [],
        };
      }
    ),
    // Compare (Phase 6 task 61, D25): the billing-into-main fixture; any other pair has no
    // overlap and no common ancestor in this mock.
    handle(
      op.compareMigrationSeriesApiV1MigrationsConnectionIdSeriesSourceSeriesIdCompareTargetSeriesIdGet,
      (info) => {
        const connection = connectionOf(info);
        if (typeof connection !== "string") return connection;
        const source = series.find((item) => item.id === info.params.source_series_id);
        const target = series.find((item) => item.id === info.params.target_series_id);
        if (!source || !target) return coded(404, "SERIES_NOT_FOUND");
        if (source.id === SERIES.billing.id && target.id === SERIES.main.id) {
          return structuredClone(seriesCompare);
        }
        return {
          ...structuredClone(seriesCompare),
          source_series_id: source.id,
          target_series_id: target.id,
          common_ancestor: null,
          common_ancestor_status: "COMMON_ANCESTOR_NOT_FOUND" as const,
          migrations_only_in_source: [],
          migrations_only_in_target: [],
          affected_object_overlap: [],
          sql_checksum_overlap: [],
          conflict_severity_summary: {
            affected_object_overlap_count: 0,
            destructive_overlap: false,
            severity: "none" as const,
            sql_checksum_overlap_count: 0,
            warning_count: 0,
          },
          merge_status: "safe" as const,
          warnings: [],
        };
      }
    ),
    // Merge conflicts (Phase 6 task 61, D25): hard-blocked until each conflict has a resolution.
    handle(
      op.getSeriesMergeConflictsApiV1MigrationsConnectionIdSeriesSourceSeriesIdMergeConflictsTargetSeriesIdGet,
      (info) => {
        const connection = connectionOf(info);
        if (typeof connection !== "string") return connection;
        const source = series.find((item) => item.id === info.params.source_series_id);
        const target = series.find((item) => item.id === info.params.target_series_id);
        if (!source || !target) return coded(404, "SERIES_NOT_FOUND");
        return structuredClone(mergeReady ? mergeConflictsReady : mergeConflictsBlocked);
      }
    ),
    // Test control: the next merge-conflicts read answers mergeable once each conflict has a
    // resolution (Phase 6 task 86), instead of hard-blocked.
    http.post("*/__mock/migrations/merge-ready", async ({ request }) => {
      const { ready } = (await request.json()) as { ready: boolean };
      mergeReady = ready;
      return new HttpResponse(null, { status: 204 });
    }),
    // Test control: the next single apply answers OUTSIDE_APPLY_WINDOW once (Phase 6 task 83,
    // D14), so a gate-free row reaches the force step.
    http.post("*/__mock/migrations/apply-refusal", async ({ request }) => {
      const { code } = (await request.json()) as { code: string };
      applyRefusal = code;
      return new HttpResponse(null, { status: 204 });
    }),
    // Rebase and merge (Phase 6 task 61, D25): the moved ids, or the squashed id.
    handle(
      op.rebaseMigrationSeriesApiV1MigrationsConnectionIdSeriesSourceSeriesIdRebasePost,
      async (info) => {
        const connection = connectionOf(info);
        if (typeof connection !== "string") return connection;
        const source = series.find((item) => item.id === info.params.source_series_id);
        const body = (await info.request.json()) as { target_series_id: string };
        const target = series.find((item) => item.id === body.target_series_id);
        if (!source || !target) return coded(404, "SERIES_NOT_FOUND");
        return {
          comparison: structuredClone(seriesCompare),
          moved_migration_ids: (source.migrations ?? [])
            .filter((migration) => migration.execution_status === "pending")
            .map((migration) => migration.id),
          source_series: structuredClone(source),
          target_series: structuredClone(target),
          warnings: [],
        };
      }
    ),
    handle(
      op.mergeMigrationSeriesApiV1MigrationsConnectionIdSeriesSourceSeriesIdMergePost,
      async (info) => {
        const connection = connectionOf(info);
        if (typeof connection !== "string") return connection;
        const source = series.find((item) => item.id === info.params.source_series_id);
        const body = (await info.request.json()) as {
          target_series_id: string;
          mode?: "move" | "squash";
        };
        const target = series.find((item) => item.id === body.target_series_id);
        if (!source || !target) return coded(404, "SERIES_NOT_FOUND");
        const moved = (source.migrations ?? [])
          .filter((migration) => migration.execution_status === "pending")
          .map((migration) => migration.id);
        return {
          comparison: structuredClone(seriesCompare),
          ...(body.mode === "squash"
            ? { squashed_migration_id: crypto.randomUUID() }
            : { moved_migration_ids: moved }),
          source_series: structuredClone(source),
          target_series: structuredClone(target),
          warnings: [],
        };
      }
    ),
    handle(op.listMigrationsApiV1MigrationsConnectionIdGet, (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      const url = new URL(info.request.url);
      const limit = Number(url.searchParams.get("limit") ?? 100);
      const offset = Number(url.searchParams.get("offset") ?? 0);
      const table = url.searchParams.get("table_name");
      // `limit` and `offset` apply after the table filter, as the server pages (migrations.md).
      const matching = table ? rows.filter((row) => affects(row, table)) : rows;
      return structuredClone(matching.slice(offset, offset + limit));
    }),
    handle(op.getPendingConflictsApiV1MigrationsConnectionIdConflictsGet, (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      return structuredClone(conflictReport);
    }),
    handle(op.getApplyStatusApiV1MigrationsConnectionIdApplyStatusGet, (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      return structuredClone(lease);
    }),
    // The governance policy (Phase 6 task 50, D20): only the changed fields arrive, with the
    // version the form read. A stale version answers 409 and keeps the stored policy, so the
    // form can reload and reapply its edits; a fresh one stores the explicit policy.
    handle(
      op.putMigrationGovernancePolicyApiV1MigrationsConnectionIdGovernancePolicyPut,
      async (info) => {
        const connection = connectionOf(info);
        if (typeof connection !== "string") return connection;
        const body = (await info.request.json()) as Record<string, unknown>;
        const stored = explicitPolicy(connection);
        const current = stored?.version ?? 1;
        if (body.expected_version !== current) {
          return coded(
            409,
            "OPTIMISTIC_CONCURRENCY_VERSION_MISMATCH",
            "The policy changed since it was read."
          );
        }
        const changed = { ...body };
        delete changed.expected_version;
        delete changed.idempotency_key;
        const updated = {
          ...(stored ?? {
            active_series_switch_allowed_roles: ["owner", "admin"],
            ai_advisory_retention_days: null,
            apply_window_required_risk_levels: [],
            backup_freshness_minutes: null,
            backup_required_risk_levels: [],
            bundle_retention_days: null,
            connection_id: connection,
            created_at: null,
            created_by: null,
            emergency_force_apply_allowed: false,
            environment_id: null,
            event_retention_days: null,
            force_apply_allowed_roles: ["owner"],
            force_apply_bypass_apply_windows: false,
            id: null,
            min_approvals_by_risk: { destructive: 1, security_sensitive: 1 },
            review_required_risk_levels: ["security_sensitive"],
            scope_kind: "connection",
            self_approval_allowed: false,
            sql_preview_redaction_policy: {
              additional_patterns: null,
              literal_replacement: null,
              max_length: null,
              redact_all_sql: null,
              redact_literals: null,
              replacement: null,
              sensitive_keywords: null,
            },
            updated_at: null,
            version: current,
            workspace_id: h.claimsOf(info.request)?.workspace_id ?? "",
          }),
          ...changed,
          connection_id: connection,
          scope_kind: "connection",
          version: current + 1,
        };
        const policy = updated as unknown as GovernancePolicyResponse;
        storeExplicitPolicy(connection, policy);
        return structuredClone(policy);
      }
    ),
    // Apply windows (Phase 6 tasks 51 and 52): the stored windows, created, updated and deleted.
    // A delete without confirm_delete is refused, as the editor never sends one.
    handle(op.listMigrationApplyWindowsApiV1MigrationsConnectionIdApplyWindowsGet, (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      const url = new URL(info.request.url);
      const limit = Number(url.searchParams.get("limit") ?? 100);
      const offset = Number(url.searchParams.get("offset") ?? 0);
      const items = windows.filter(
        (window) => window.connection_id === connection || window.connection_id === null
      );
      return {
        items: structuredClone(items.slice(offset, offset + limit)),
        total: items.length,
        limit,
        offset,
      };
    }),
    handle(
      op.createMigrationApplyWindowApiV1MigrationsConnectionIdApplyWindowsPost,
      async (info) => {
        const connection = connectionOf(info);
        if (typeof connection !== "string") return connection;
        const body = (await info.request.json()) as Record<string, unknown>;
        const now = new Date().toISOString();
        const created: ApplyWindowResponse = {
          id: `b2000000-0000-4000-8000-${String(++serial).padStart(12, "0")}`,
          workspace_id: String(h.claimsOf(info.request)?.workspace_id),
          connection_id: body.connection_scope === "workspace" ? null : connection,
          name: String(body.name),
          days_of_week: body.days_of_week as number[],
          start_time: String(body.start_time),
          end_time: String(body.end_time),
          timezone: String(body.timezone),
          applies_to_risk_levels: body.applies_to_risk_levels as string[],
          is_active: body.is_active !== false,
          created_by: h.claimsOf(info.request)?.sub ?? null,
          created_at: now,
          updated_at: now,
        };
        windows.push(created);
        return HttpResponse.json(structuredClone(created) as never, { status: 201 });
      }
    ),
    handle(
      op.updateMigrationApplyWindowApiV1MigrationsConnectionIdApplyWindowsWindowIdPatch,
      async (info) => {
        const connection = connectionOf(info);
        if (typeof connection !== "string") return connection;
        const window = windows.find((w) => w.id === info.params.window_id);
        if (!window) return coded(404, "APPLY_WINDOW_NOT_FOUND");
        const body = (await info.request.json()) as Record<string, unknown>;
        for (const [key, value] of Object.entries(body)) {
          if (key !== "idempotency_key") {
            (window as Record<string, unknown>)[key] = value;
          }
        }
        window.updated_at = new Date().toISOString();
        return structuredClone(window);
      }
    ),
    handle(
      op.deleteMigrationApplyWindowApiV1MigrationsConnectionIdApplyWindowsWindowIdDelete,
      async (info) => {
        const connection = connectionOf(info);
        if (typeof connection !== "string") return connection;
        const body = (await info.request.json()) as Record<string, unknown>;
        if (body.confirm_delete !== true) {
          return coded(400, "CONFIRMATION_REQUIRED", "Delete needs confirm_delete: true.");
        }
        const id = String(info.params.window_id);
        if (!windows.some((w) => w.id === id)) return coded(404, "APPLY_WINDOW_NOT_FOUND");
        windows = windows.filter((w) => w.id !== id);
        return { deleted: true, id };
      }
    ),
    // The force-apply log (Phase 6 task 55): the fixture audits, filtered by risk, paged by the
    // server's total. Retention echoes the body's hold or date.
    handle(op.listMigrationForceAuditsApiV1MigrationsConnectionIdForceAuditsGet, (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      const url = new URL(info.request.url);
      const risk = url.searchParams.get("risk_level");
      const limit = Number(url.searchParams.get("limit") ?? 50);
      const offset = Number(url.searchParams.get("offset") ?? 0);
      const matching = risk
        ? forceAudits.items.filter((audit) => audit.risk_level === risk)
        : forceAudits.items;
      return {
        items: structuredClone(matching.slice(offset, offset + limit)),
        total: matching.length,
        limit,
        offset,
      };
    }),
    handle(
      op.updateForceAuditRetentionApiV1MigrationsConnectionIdForceAuditsAuditIdRetentionPatch,
      async (info) => {
        const connection = connectionOf(info);
        if (typeof connection !== "string") return connection;
        const body = (await info.request.json()) as Record<string, unknown>;
        return {
          id: String(info.params.audit_id),
          retained_until: (body.retained_until as string | null) ?? null,
          retention_hold: (body.retention_hold as boolean | null) ?? false,
          updated: true,
        };
      }
    ),
    // Rollout diagnostics (Phase 6 task 55): the fixture report.
    handle(
      op.getMigrationRolloutDiagnosticsApiV1MigrationsConnectionIdAdminDiagnosticsGet,
      (info) => {
        const connection = connectionOf(info);
        if (typeof connection !== "string") return connection;
        return structuredClone(diagnosticsReport);
      }
    ),
    // Drift adopt (Phase 6 tasks 53 and 54): the outcome a test set. An adoption clears the
    // detected drift to clean, so the banner goes away when the page re-reads the policy.
    handle(op.adoptLiveDriftApiV1MigrationsConnectionIdDriftAdoptPost, async (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      const outcome = adoptOutcome();
      if (outcome === "conflict") {
        return coded(409, "APPLY_LOCK_CONTENTION", "Another schema operation is running.");
      }
      if (outcome === "no_drift") {
        return {
          status: "no_drift" as const,
          message: "No drift found.",
          drift_operations_count: 0,
        };
      }
      const body = (await info.request.json()) as Record<string, unknown>;
      const migration = migrationRow(301);
      storeDrift(connection, structuredClone(driftClean));
      return {
        status: "adopted" as const,
        message: "Drift successfully adopted as migration record.",
        drift_operations_count: 1,
        migration: {
          ...migration,
          label: typeof body.label === "string" && body.label !== "" ? body.label : migration.label,
        },
      };
    }),
    // The activity log (Phase 6 task 76, D30): a migration's own events when `migration_id` is
    // given, else the connection's events, filtered, sorted and paged by the server. The union
    // mixes log rows (`event_type`, `created_at`) with frames (`event`, `emitted_at`).
    handle(op.listMigrationGovernanceEventsApiV1MigrationsConnectionIdEventsGet, (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      const params = new URL(info.request.url).searchParams;
      const id = params.get("migration_id");
      if (id) return eventsOf(id);
      const typeOf = (item: (typeof activity)[number]) =>
        "event_type" in item ? item.event_type : item.event;
      const atOf = (item: (typeof activity)[number]) =>
        "created_at" in item ? item.created_at : item.emitted_at;
      const eventType = params.get("event_type");
      const actor = params.get("actor_id");
      const after = params.get("created_after");
      const before = params.get("created_before");
      const sortBy = params.get("sort_by") ?? "created_at";
      const direction = params.get("sort_direction") ?? "desc";
      const limit = Number(params.get("limit") ?? 50);
      const offset = Number(params.get("offset") ?? 0);
      const matching = activity.filter(
        (item) =>
          (!eventType || typeOf(item) === eventType) &&
          (!actor || item.actor_id === actor) &&
          (!after || atOf(item) >= after) &&
          (!before || atOf(item) <= before)
      );
      const sorted = [...matching].sort((a, b) => {
        const left = sortBy === "event_type" ? typeOf(a) : atOf(a);
        const right = sortBy === "event_type" ? typeOf(b) : atOf(b);
        return direction === "asc" ? left.localeCompare(right) : right.localeCompare(left);
      });
      return {
        items: structuredClone(sorted.slice(offset, offset + limit)),
        total: sorted.length,
        limit,
        offset,
      };
    }),
    // Verify chain (Phase 6 task 77, D30): verified while the control says so, else two breaks.
    handle(op.verifyMigrationGovernanceEventsApiV1MigrationsConnectionIdEventsVerifyGet, (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      return verifyBroken
        ? {
            verified: false,
            events_checked: activity.length,
            breaks: [
              { event_id: "e0000000-0000-4000-8000-000000000002", code: "HASH_MISMATCH" as const },
              { event_id: "e0000000-0000-4000-8000-000000000005", code: "BROKEN_LINK" as const },
            ],
          }
        : { verified: true, events_checked: activity.length, breaks: [] };
    }),
    // Test control: the next verify answers a broken chain instead of verified (task 77).
    http.post("*/__mock/migrations/verify", async ({ request }) => {
      const { broken } = (await request.json()) as { broken: boolean };
      verifyBroken = broken;
      return new HttpResponse(null, { status: 204 });
    }),
    // Event retention (Phase 6 task 79, D30): the same body as the force-audit route.
    handle(
      op.updateMigrationEventRetentionApiV1MigrationsConnectionIdEventsEventIdRetentionPatch,
      async (info) => {
        const connection = connectionOf(info);
        if (typeof connection !== "string") return connection;
        const body = (await info.request.json()) as Record<string, unknown>;
        return {
          id: String(info.params.event_id),
          retained_until: (body.retained_until as string | null) ?? null,
          retention_hold: (body.retention_hold as boolean | null) ?? false,
          updated: true,
        };
      }
    ),
    // The notification outbox (Phase 6 task 78, D30): filtered and paged by the server.
    handle(op.listMigrationNotificationsApiV1MigrationsConnectionIdNotificationsGet, (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      const params = new URL(info.request.url).searchParams;
      const status = params.get("status");
      const channel = params.get("channel");
      const limit = Number(params.get("limit") ?? 50);
      const offset = Number(params.get("offset") ?? 0);
      const matching = outbox.filter(
        (item) => (!status || item.status === status) && (!channel || item.channel === channel)
      );
      return {
        items: structuredClone(matching.slice(offset, offset + limit)),
        total: matching.length,
        limit,
        offset,
      };
    }),
    handle(
      op.retryMigrationNotificationApiV1MigrationsConnectionIdNotificationsNotificationIdRetryPost,
      async (info) => {
        const connection = connectionOf(info);
        if (typeof connection !== "string") return connection;
        const row = outbox.find((item) => item.id === info.params.notification_id);
        if (!row) return coded(404, "NOTIFICATION_NOT_FOUND");
        const body = (await info.request.json()) as { next_attempt_at: string };
        Object.assign(row, { status: "pending", next_attempt_at: body.next_attempt_at });
        return structuredClone(row);
      }
    ),
    handle(
      op.cancelMigrationNotificationApiV1MigrationsConnectionIdNotificationsNotificationIdCancelPost,
      async (info) => {
        const connection = connectionOf(info);
        if (typeof connection !== "string") return connection;
        const row = outbox.find((item) => item.id === info.params.notification_id);
        if (!row) return coded(404, "NOTIFICATION_NOT_FOUND");
        Object.assign(row, { status: "cancelled" });
        return structuredClone(row);
      }
    ),
    handle(
      op.deadLetterMigrationNotificationApiV1MigrationsConnectionIdNotificationsNotificationIdDeadLetterPost,
      async (info) => {
        const connection = connectionOf(info);
        if (typeof connection !== "string") return connection;
        const row = outbox.find((item) => item.id === info.params.notification_id);
        if (!row) return coded(404, "NOTIFICATION_NOT_FOUND");
        Object.assign(row, { status: "dead_lettered" });
        return structuredClone(row);
      }
    ),
    handle(
      op.getMigrationConflictDiffApiV1MigrationsConnectionIdMigrationIdConflictDiffGet,
      (info) => {
        const connection = connectionOf(info);
        if (typeof connection !== "string") return connection;
        const schema = new URL(info.request.url).searchParams.get("schema_name") ?? "public";
        return { ...conflictDiff(schema), migration_id: String(info.params.migration_id) };
      }
    ),
    // Validate: a dry run; the mock calls SQL with a typo in its first keyword invalid.
    handle(op.validateMigrationApiV1MigrationsConnectionIdValidatePost, async (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      const { up_sql } = (await info.request.json()) as { up_sql: string };
      const ok = /^\s*(ALTER|CREATE|DROP|UPDATE|INSERT|DELETE|COMMENT|GRANT|REVOKE)\b/i.test(
        up_sql
      );
      return ok
        ? { syntax_valid: true, validation_error: null }
        : { syntax_valid: false, validation_error: 'syntax error at or near "ALTR"' };
    }),
    handle(op.createMigrationApiV1MigrationsConnectionIdPost, async (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      const body = (await info.request.json()) as {
        label: string;
        up_sql: string;
        down_sql: string | null;
        generated_by: string;
      };
      const last = rows[rows.length - 1]!;
      const created: MigrationResponse = {
        ...structuredClone(last),
        id: `a2000000-0000-4000-8000-${String(++serial).padStart(12, "0")}`,
        version: String(BigInt(last.version) + 1n),
        label: body.label,
        up_sql: body.up_sql,
        down_sql: body.down_sql,
        generated_by: body.generated_by,
        status: "pending",
        status_label: "Pending",
        execution_status: "pending",
        derived_status: "pending",
        applied: false,
        applied_at: null,
        error: null,
        has_conflict: false,
        conflicts_summary: null,
        risk_level: "safe",
        risk_reasons: [],
        created_at: new Date().toISOString(),
      };
      rows.push(created);
      return HttpResponse.json(structuredClone(created) as never, { status: 201 });
    }),
    handle(
      op.explainMigrationConflictsApiV1MigrationsConnectionIdMigrationIdExplainConflictsPost,
      (info) => {
        const connection = connectionOf(info);
        if (typeof connection !== "string") return connection;
        const id = String(info.params.migration_id);
        return {
          contract: "migration_conflict_ai_explanation.v1",
          migration_id: id,
          connection_id: connection,
          advisory: {
            advisory_only: true,
            contract: "migration_conflict_ai_explanation.v1",
            context_hash: "mock",
            explanation:
              "This migration renames customers.email while Billing change 10 changes its type. Whichever runs second fails. Rebase this one after Billing change 10, or convert it to a rename that keeps the new type.",
            generated_at: new Date().toISOString(),
            generated_by: "ai",
            latency_ms: 420,
            model: null,
            model_version: null,
            retained_until: null,
          },
          safety: {
            can_approve: false,
            can_bypass_deterministic_recommendations: false,
            can_change_conflict_state: false,
            can_force_apply: false,
            can_modify_sql: false,
            input_sanitized: true,
            sql_bounded_and_redacted: true,
          },
        } as never;
      }
    ),
    handle(op.exportMigrationApiV1MigrationsConnectionIdMigrationIdExportGet, (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      const row = rows.find((r) => r.id === info.params.migration_id);
      if (!row) return coded(404, "MIGRATION_NOT_FOUND");
      return {
        filename: `${row.version}_migration.py`,
        content: `"""${row.label ?? row.version}"""\n\ndef upgrade():\n    op.execute(${JSON.stringify(row.up_sql)})\n`,
      };
    }),
    // After the fixed paths, so `conflicts`, `apply-status` and `events` are not read as an id.
    handle(op.getMigrationApiV1MigrationsConnectionIdMigrationIdGet, (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      const row = rows.find((r) => r.id === info.params.migration_id);
      if (!row) return coded(404, "MIGRATION_NOT_FOUND");
      // The detail carries the server's parse of the SQL (D17); the conflicted row has three.
      const detail = conflictedDetail();
      return structuredClone(
        row.id === detail.id && row.status !== "superseded"
          ? { ...row, up_sql: detail.up_sql, statements: detail.statements }
          : row
      );
    }),
    handle(
      op.suggestRenameResolutionApiV1MigrationsConnectionIdMigrationIdSuggestRenameResolutionPost,
      (info) => {
        const connection = connectionOf(info);
        if (typeof connection !== "string") return connection;
        return { ...renameSuggestions(), migration_id: String(info.params.migration_id) };
      }
    ),
    // Resolve: any strategy clears the row's conflict; split supersedes it with its parts.
    handle(op.resolveConflictApiV1MigrationsConnectionIdMigrationIdResolvePost, async (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      const row = rows.find((r) => r.id === info.params.migration_id);
      if (!row) return coded(404, "MIGRATION_NOT_FOUND");
      const body = (await info.request.json()) as { strategy: string };
      if (body.strategy === "split") return coded(400, "INVALID_MIGRATION_SERIES_REQUEST");
      Object.assign(row, { has_conflict: false, conflicts_summary: null });
      return structuredClone(row);
    }),
    handle(op.splitMigrationApiV1MigrationsConnectionIdMigrationIdSplitPost, async (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      const index = rows.findIndex((r) => r.id === info.params.migration_id);
      const row = rows[index];
      if (!row) return coded(404, "MIGRATION_NOT_FOUND");
      const body = (await info.request.json()) as {
        groups: { label: string; statement_indexes: number[] }[];
      };
      const statements = conflictedDetail().statements ?? [];
      const parts = body.groups.map((group, i) => ({
        ...structuredClone(row),
        id: `a1000000-0000-4000-8000-${String(++serial).padStart(12, "0")}`,
        version: `${row.version}${i + 1}`,
        label: group.label,
        up_sql: group.statement_indexes.map((n) => statements[n]?.sql ?? "").join("\n"),
        has_conflict: false,
        conflicts_summary: null,
      }));
      Object.assign(row, {
        status: "superseded",
        status_label: "Superseded",
        execution_status: "superseded",
        derived_status: "superseded",
        superseded_by_migration_id: parts[0]?.id ?? null,
      });
      rows.splice(index + 1, 0, ...parts);
      return {
        contract: "migration_split.v1",
        original_migration_id: row.id,
        superseded_by_migration_ids: parts.map((part) => part.id),
        migrations: parts,
      } as never;
    }),
    // Apply: the gates in the order the server checks them, then a queued job that finishes by
    // frame a moment later (D13). A destructive row asks for confirmation with a token, once.
    handle(op.applyMigrationApiV1MigrationsConnectionIdMigrationIdApplyPost, async (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      const workspaceId = String(h.claimsOf(info.request)?.workspace_id);
      const row = rows.find((r) => r.id === info.params.migration_id);
      if (!row) return coded(404, "MIGRATION_NOT_FOUND");
      const body = (await info.request.json()) as Record<string, unknown>;
      if (lease.applying) {
        return blocked("APPLY_LOCK_CONTENTION", "Another migration is being applied.", {
          apply_lease_state: { applying: true, migration_version: lease.migration_version },
          next_actions: [{ code: "wait_for_apply", label: "Wait for the running apply to finish" }],
        });
      }
      // Test control (Phase 6 task 83, D14): the next apply answers this refusal once, so a
      // gate-free row reaches the force step. A force apply cannot be reached from a row
      // whose own gates block the send, so the refusal has to come from the server.
      if (applyRefusal !== null) {
        const code = applyRefusal;
        applyRefusal = null;
        return blocked(code, "Outside the apply window.");
      }
      // Force (Phase 6 task 83, D14): a force apply skips the ordering and review gates the
      // refusal named. The lease still holds, and the backup and confirmation steps still
      // follow inside the same intent when the row requires them.
      const forcing = body.force_apply === true;
      if (!forcing && (row.pending_predecessor_count ?? 0) > 0) {
        return blocked(
          "PENDING_PREDECESSORS",
          `${row.pending_predecessor_count} earlier migrations must apply first.`,
          {
            pending_predecessor_count: row.pending_predecessor_count,
            next_actions: [{ code: "apply_predecessors", label: "Apply the earlier migrations" }],
          }
        );
      }
      if (!forcing && row.approval_status === "pending") {
        return blocked("REVIEW_REQUIRED", "This migration is waiting for 1 more approval.", {
          next_actions: [{ code: "review_blocker", label: "Ask a reviewer to approve it" }],
        });
      }
      // Backup before apply (Phase 6 task 83, D12): a required backup that is missing or
      // stale refuses until the person backs up now or picks one, before confirmation.
      // A "present" backup satisfies the requirement; there is no "ok" status.
      if (
        row.backup_requirement?.required === true &&
        row.backup_requirement.status !== "present" &&
        !body.auto_backup &&
        !body.backup_id
      ) {
        return blocked("BACKUP_REQUIRED", "A fresh backup is required before this apply.", {
          next_actions: [{ code: "provide_backup", label: "Back up now" }],
        });
      }
      if (row.risk_level === "destructive" && !body.confirm_token) {
        return blocked("CONFIRMATION_REQUIRED", "This change drops data. Confirm to apply.", {
          warnings: [
            {
              code: "CONFIRMATION_CHALLENGE",
              message: "Confirm",
              confirm_token: `mock-token-${++serial}`,
              expires_in_seconds: 300,
            },
          ],
          next_actions: [{ code: "provide_confirmation", label: "Confirm the change" }],
        });
      }
      const taskId = `mock-task-${++serial}`;
      lease = leaseOn(row, taskId);
      emit(workspaceId, startedFrame(row, workspaceId));
      running = setTimeout(() => {
        running = null;
        markApplied(row);
        lease = leaseFree;
        emit(workspaceId, frameOf("migration_applied", row, workspaceId));
      }, 3000);
      return HttpResponse.json(
        { status: "applying", task_id: taskId, migration_id: row.id, message: "Queued." } as never,
        { status: 202 }
      );
    }),
    // Rollback (Phase 6 task 72, D29): baseline and head-first refusals first, then the
    // confirmation challenge for a destructive row, then the rolled-back row itself.
    handle(op.rollbackMigrationApiV1MigrationsConnectionIdMigrationIdRollbackPost, async (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      const workspaceId = String(h.claimsOf(info.request)?.workspace_id);
      const row = rows.find((r) => r.id === info.params.migration_id);
      if (!row) return coded(404, "MIGRATION_NOT_FOUND");
      const body = (await info.request.json()) as Record<string, unknown>;
      if (lease.applying) {
        return blocked("APPLY_LOCK_CONTENTION", "Another migration is being applied.", {
          apply_lease_state: { applying: true, migration_version: lease.migration_version },
          next_actions: [{ code: "wait_for_apply", label: "Wait for the running apply to finish" }],
        });
      }
      if (row.is_baseline) {
        return coded(
          409,
          "BASELINE_ROLLBACK_FORBIDDEN",
          "Baseline migrations cannot be rolled back"
        );
      }
      // A later baseline freezes the history (2026-12-13, backend question 92): roll back
      // only to a target after it, or restore a backup taken before it.
      const laterBaseline = laterChain(row).find((candidate) => candidate.is_baseline);
      if (laterBaseline) {
        return blocked(
          "ROLLBACK_BLOCKED_BY_BASELINE",
          `A later baseline, ${laterBaseline.version}, freezes this history.`,
          {
            next_actions: [
              {
                code: "restore_backup",
                label: "Restore a backup taken before the baseline",
              },
            ],
          }
        );
      }
      // Head-first: a later migration still applied blocks the rollback, but only one that
      // could itself roll back.
      const later = laterRollbackable(row)[0];
      if (later) {
        return blocked("ROLLBACK_ORDER_VIOLATION", "A later migration is still applied.", {
          next_actions: [
            { code: "rollback_head_first", label: `Roll back ${later.version} first, then retry` },
          ],
        });
      }
      // The row itself refuses (2026-12-13): its own blocker, worded by the server.
      if (row.rollback_blocker) {
        return blocked(row.rollback_blocker, `This migration cannot be rolled back.`, {
          next_actions: [
            { code: "restore_backup", label: "Restore a backup taken before the migration" },
          ],
        });
      }
      // The undo is a plain DROP TABLE (2026-12-13, issue #71): dependents refuse it, and
      // nothing is dropped.
      if (dependentsOf.has(row.id)) {
        return blocked(
          "ROLLBACK_BLOCKED_BY_DEPENDENTS",
          "Dependent objects block this rollback. Drop them first, then retry.",
          {
            next_actions: [
              { code: "drop_dependents", label: "Drop the dependent objects first, then retry" },
              { code: "restore_backup", label: "Restore the pre-rollback backup" },
            ],
          }
        );
      }
      if (row.generated_by === "restore") {
        return blocked(
          "RESTORE_RECORD",
          "This is an informational restore record with no SQL to undo.",
          {
            next_actions: [
              { code: "restore_backup", label: "Restore a backup taken before the record" },
            ],
          }
        );
      }
      if (row.down_sql == null) {
        return blocked(
          "DOWN_SQL_MISSING",
          "This migration has no rollback SQL. Only a backup restore can undo it.",
          {
            next_actions: [
              { code: "restore_backup", label: "Restore a backup taken before the migration" },
            ],
          }
        );
      }
      if (row.risk_level === "destructive" && !body.confirm_token) {
        return blocked("CONFIRMATION_REQUIRED", "This change drops data. Confirm to roll back.", {
          warnings: [
            {
              code: "CONFIRMATION_CHALLENGE",
              message: "Confirm",
              confirm_token: `mock-token-${++serial}`,
              expires_in_seconds: 300,
            },
          ],
          next_actions: [{ code: "provide_confirmation", label: "Confirm the change" }],
        });
      }
      markRolledBack(row);
      emit(workspaceId, frameOf("migration_rolled_back", row, workspaceId));
      return HttpResponse.json(structuredClone(row) as never, { status: 200 });
    }),
    // Rollback-to simulate and apply (Phase 6 task 73, D29): the simulation first, then the
    // later rows rolled back as one list. A destructive row in the set asks for one token (D11).
    handle(
      op.simulateRollbackToApiV1MigrationsConnectionIdRollbackToTargetMigrationIdSimulatePost,
      (info) => {
        const connection = connectionOf(info);
        if (typeof connection !== "string") return connection;
        const target = rows.find((r) => r.id === info.params.target_migration_id);
        if (!target) return coded(404, "MIGRATION_NOT_FOUND");
        // A chain row no rollback can undo refuses the simulation (2026-12-13): the refusal
        // lists every such row, newest first.
        const blockers = chainBlockers(target);
        if (blockers.length > 0) {
          const first = blockers[0];
          return HttpResponse.json(
            {
              code: "REWIND_PLAN_BLOCKED",
              error: `The rollback is blocked by ${first.version}.`,
              detail: {
                code: "REWIND_PLAN_BLOCKED",
                message: `The rollback is blocked by ${first.version}.`,
                blockers,
              },
              request_id: "mock",
            } as never,
            { status: 409 }
          );
        }
        return HttpResponse.json(simulationFor(target) as never, { status: 200 });
      }
    ),
    handle(
      op.rollbackToMigrationApiV1MigrationsConnectionIdRollbackToTargetMigrationIdPost,
      async (info) => {
        const connection = connectionOf(info);
        if (typeof connection !== "string") return connection;
        const workspaceId = String(h.claimsOf(info.request)?.workspace_id);
        const target = rows.find((r) => r.id === info.params.target_migration_id);
        if (!target) return coded(404, "MIGRATION_NOT_FOUND");
        const body = (await info.request.json()) as Record<string, unknown>;
        const set = laterChain(target);
        // A later baseline freezes the history (2026-12-13): roll back only to a target after
        // it, or restore a backup taken before it. A row with no rollback SQL refuses the same way.
        const laterBaseline = set.find((row) => row.is_baseline);
        if (laterBaseline) {
          return blocked(
            "ROLLBACK_BLOCKED_BY_BASELINE",
            `A later baseline, ${laterBaseline.version}, freezes this history.`,
            {
              next_actions: [
                {
                  code: "restore_backup",
                  label: "Restore a backup taken before the baseline",
                },
              ],
            }
          );
        }
        const noDownSql = set.find((row) => row.down_sql == null);
        if (noDownSql) {
          return blocked(
            "IRREVERSIBLE_CHAIN_MIGRATION",
            `${noDownSql.version} has no rollback SQL. Only a backup restore can undo it.`,
            {
              next_actions: [
                { code: "restore_backup", label: "Restore a backup taken before the migration" },
              ],
            }
          );
        }
        if (set.some((row) => row.risk_level === "destructive") && !body.confirm_token) {
          return blocked(
            "CONFIRMATION_REQUIRED",
            "This rollback drops data. Confirm to roll back.",
            {
              warnings: [challenge()],
              next_actions: [{ code: "provide_confirmation", label: "Confirm the change" }],
            }
          );
        }
        for (const row of set) {
          markRolledBack(row);
          emit(workspaceId, frameOf("migration_rolled_back", row, workspaceId));
        }
        return HttpResponse.json(structuredClone(set) as never, { status: 200 });
      }
    ),
    // Rewind plan, simulate and apply (Phase 6 task 74, D29): the plan always requires a
    // snapshot here, so apply without a backup choice is refused; the apply adds the new rewind
    // migration and the timeline reloads to show it.
    handle(op.planCompensatingRewindApiV1MigrationsConnectionIdRewindPlanPost, async (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      const body = (await info.request.json()) as { target_migration_id: string };
      const target = rows.find((r) => r.id === body.target_migration_id);
      if (!target) return coded(404, "MIGRATION_NOT_FOUND");
      const set = laterChain(target);
      // A baseline in the chain, or a lone CREATE INDEX CONCURRENTLY rebuild, cannot be
      // rewound at all (2026-12-13): roll back to the same target instead.
      const laterBaseline = set.find((row) => row.is_baseline);
      if (laterBaseline) {
        return coded(
          409,
          "REWIND_PLAN_BLOCKED",
          `The rewind chain contains the baseline ${laterBaseline.version}.`
        );
      }
      const concurrent = set.find((row) => isConcurrentRebuild(row));
      if (concurrent) {
        return coded(
          409,
          "REWIND_PLAN_BLOCKED",
          `The rewind chain contains a CREATE INDEX CONCURRENTLY rebuild in ${concurrent.version}.`
        );
      }
      const sql = set.map((row) => row.down_sql as string);
      const destructive = set.some((row) => row.risk_level === "destructive");
      return HttpResponse.json(
        {
          target_migration_id: target.id,
          live_head_migration_id: simulationFor(target).live_head_migration_id,
          hops: set.length,
          requires_snapshot: true,
          reversibility: "snapshot_required",
          migration_ids: set.map((row) => row.id),
          versions: set.map((row) => row.version),
          sql,
          combined_sql: sql.join("\n"),
          risk_level: destructive ? "destructive" : "safe",
          risk_reasons: destructive ? ["Dropping a column will cause permanent data loss."] : [],
        } as never,
        { status: 200 }
      );
    }),
    handle(op.simulateRewindPlanApiV1MigrationsConnectionIdRewindPlanSimulatePost, async (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      const body = (await info.request.json()) as { target_migration_id: string };
      const target = rows.find((r) => r.id === body.target_migration_id);
      if (!target) return coded(404, "MIGRATION_NOT_FOUND");
      return HttpResponse.json(simulationFor(target) as never, { status: 200 });
    }),
    handle(op.applyCompensatingRewindApiV1MigrationsConnectionIdRewindApplyPost, async (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      const workspaceId = String(h.claimsOf(info.request)?.workspace_id);
      const body = (await info.request.json()) as Record<string, unknown>;
      const target = rows.find((r) => r.id === body.target_migration_id);
      if (!target) return coded(404, "MIGRATION_NOT_FOUND");
      if (!body.auto_backup && !body.backup_id) {
        return blocked("BACKUP_REQUIRED", "A fresh backup is required before this rewind.", {
          next_actions: [{ code: "provide_backup", label: "Back up now" }],
        });
      }
      const set = laterChain(target);
      if (set.some((row) => row.risk_level === "destructive") && !body.confirm_token) {
        return blocked("CONFIRMATION_REQUIRED", "This rewind drops data. Confirm to apply it.", {
          warnings: [challenge()],
          next_actions: [{ code: "provide_confirmation", label: "Confirm the change" }],
        });
      }
      const rewindRow = migrationRow(901, {
        label: `Rewind to ${target.version}`,
        up_sql: set.map((row) => row.down_sql as string).join("\n"),
        down_sql: set.map((row) => row.up_sql).join("\n"),
        order_index: Math.max(...rows.map((row) => row.order_index)) + 1,
        applied: true,
        applied_at: new Date().toISOString(),
        execution_status: "applied",
        status: "applied",
        status_label: "Applied",
        derived_status: "applied",
      });
      rows.push(rewindRow);
      emit(workspaceId, frameOf("migration_applied", rewindRow, workspaceId));
      return HttpResponse.json([structuredClone(rewindRow)] as never, { status: 200 });
    }),
    // Apply all: the lease, then one token for the set when any of it is destructive (D11), then a
    // queued job that applies the pending rows of the active branch one by one, each by frame.
    // The mock models only those two gates; the server also runs chain validation and each row's
    // governance gate.
    handle(op.applyAllPendingApiV1MigrationsConnectionIdApplyAllPost, async (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      const workspaceId = String(h.claimsOf(info.request)?.workspace_id);
      const body = (await info.request.json()) as Record<string, unknown>;
      if (lease.applying) {
        return blocked("APPLY_LOCK_CONTENTION", "Another migration is being applied.", {
          apply_lease_state: { applying: true, migration_version: lease.migration_version },
        });
      }
      const set = rows.filter(
        (row) => row.execution_status === "pending" && row.is_active_series !== false
      );
      if (set.some((row) => row.risk_level === "destructive") && !body.confirm_token) {
        return blocked("CONFIRMATION_REQUIRED", "This set drops data. Confirm to apply all.", {
          warnings: [
            {
              code: "CONFIRMATION_CHALLENGE",
              message: "Confirm",
              confirm_token: `mock-token-${++serial}`,
              expires_in_seconds: 300,
            },
          ],
          next_actions: [{ code: "provide_confirmation", label: "Confirm the change" }],
        });
      }
      const taskId = `mock-task-${++serial}`;
      const queue = [...set];
      const next = () => {
        const row = queue.shift();
        if (!row) {
          running = null;
          lease = leaseFree;
          return;
        }
        lease = leaseOn(row, taskId);
        emit(workspaceId, startedFrame(row, workspaceId));
        running = setTimeout(() => {
          markApplied(row);
          emit(workspaceId, frameOf("migration_applied", row, workspaceId));
          next();
        }, 300);
      };
      next();
      return HttpResponse.json(
        { status: "applying", task_id: taskId, count: set.length, message: "Queued." } as never,
        { status: 202 }
      );
    }),
    handle(op.listBackupsApiV1BackupsConnectionIdGet, (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      return structuredClone(backupList);
    }),
    handle(op.deleteMigrationApiV1MigrationsConnectionIdMigrationIdDelete, (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      const row = rows.find((r) => r.id === info.params.migration_id);
      if (!row) return coded(404, "MIGRATION_NOT_FOUND");
      if (row.rolled_back_at) {
        return coded(
          400,
          "ROLLED_BACK_HISTORY_IMMUTABLE",
          "Rolled-back history cannot be deleted."
        );
      }
      if (row.execution_status === "applied") {
        return coded(400, "MIGRATION_ALREADY_APPLIED", "An applied migration cannot be deleted.");
      }
      rows = rows.filter((r) => r !== row);
      return new HttpResponse(null, { status: 204 });
    }),
    // Test control: hold or free the apply lease, as another person's apply would.
    http.post("*/__mock/migrations/lease", async ({ request }) => {
      const { held } = (await request.json()) as { held: boolean };
      lease = held ? leaseHeld : leaseFree;
      return new HttpResponse(null, { status: 204 });
    }),
    // Test control: arm a row with dependents, so its plain DROP TABLE undo is refused.
    http.post("*/__mock/migrations/dependents", async ({ request }) => {
      const { migration_id } = (await request.json()) as { migration_id: string };
      dependentsOf.add(migration_id);
      return new HttpResponse(null, { status: 204 });
    }),
    // Test control: turn a row's down SQL into a CREATE INDEX CONCURRENTLY rebuild, which no
    // rewind can run.
    http.post("*/__mock/migrations/concurrently", async ({ request }) => {
      const { migration_id } = (await request.json()) as { migration_id: string };
      concurrentlyOf.add(migration_id);
      const row = rows.find((r) => r.id === migration_id);
      if (row) {
        row.down_sql = `CREATE INDEX CONCURRENTLY ${row.version}_idx ON public.orders (note);`;
      }
      return new HttpResponse(null, { status: 204 });
    }),
    // Test control: set the drift state a connection reports, and what the next adopt answers.
    http.post("*/__mock/migrations/drift", async ({ request }) => {
      const { connection_id, drift, adopt } = (await request.json()) as {
        connection_id: string;
        drift?: "never" | "failing" | "detected" | "clean" | null;
        adopt?: "adopted" | "no_drift" | "conflict";
      };
      if (drift !== undefined) {
        storeDrift(
          connection_id,
          drift === null
            ? null
            : structuredClone(
                drift === "never"
                  ? driftNeverScanned
                  : drift === "failing"
                    ? driftFailing
                    : drift === "detected"
                      ? driftDetected
                      : driftClean
              )
        );
      }
      if (adopt !== undefined) setAdoptOutcome(adopt);
      return new HttpResponse(null, { status: 204 });
    }),
  ];
}
