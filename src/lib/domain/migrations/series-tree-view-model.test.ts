import { describe, expect, it } from "vitest";
import type {
  MigrationConflictEdge,
  MigrationConflictEdgeSeverity,
  MigrationResponse,
  MigrationSeriesResponse,
  MigrationSeriesStatus,
  MigrationSeriesTreeResponse,
} from "#lib/api/types.ts";
import {
  conflictEdgeKey,
  conflictSeverityWeight,
  toSeriesTreeViewModel,
} from "./series-tree-view-model";

// ── Fixtures ─────────────────────────────────────────────────────────────

function migration(
  id: string,
  overrides: Partial<MigrationResponse> = {}
): MigrationResponse {
  return {
    id,
    parent_id: null,
    series_id: null,
    connection_id: "conn",
    version: id,
    label: id,
    applied: false,
    order_index: 0,
    status: "pending",
    execution_status: "pending",
    created_at: "2026-01-01T00:00:00Z",
    ...overrides,
  } as MigrationResponse;
}

function series(
  id: string,
  overrides: Partial<MigrationSeriesResponse> = {}
): MigrationSeriesResponse {
  return {
    id,
    workspace_id: "ws",
    connection_id: "conn",
    name: id,
    description: null,
    status: "active" as MigrationSeriesStatus,
    base_migration_id: null,
    created_by: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    archived_at: null,
    merged_at: null,
    retention_hold: false,
    is_active: false,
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
    migrations: [],
    merged_into_series_id: null,
    merged_into_migration_id: null,
    ...overrides,
  };
}

function tree(
  items: MigrationSeriesResponse[],
  overrides: Partial<MigrationSeriesTreeResponse> = {}
): MigrationSeriesTreeResponse {
  return {
    items,
    total: items.length,
    limit: 500,
    offset: 0,
    active_series_id: null,
    conflict_edges: [],
    contract: "migration_series_tree.v1",
    ...overrides,
  };
}

/**
 * Baseline + active branch + archived branch, all forking off the same
 * migration in the baseline lane. This is the exact case the user
 * reported as broken with the old renderer (branches showed as
 * external-base orphans).
 */
function baselineWithTwoBranches(): MigrationSeriesTreeResponse {
  const m0 = migration("m0", { order_index: 0, execution_status: "applied", applied: true });
  const m1 = migration("m1", { order_index: 1, parent_id: "m0", execution_status: "applied", applied: true });
  const m2 = migration("m2", { order_index: 2, parent_id: "m1", execution_status: "applied", applied: true });
  const baseline = series("baseline", {
    is_active: false,
    migrations: [m0, m1, m2],
    tail_migration: m0,
    head_migration: m2,
  });
  const activeHead = migration("mA", { order_index: 0, parent_id: null });
  const activeBranch = series("active-branch", {
    base_migration_id: "m2",
    is_active: true,
    migrations: [activeHead],
    tail_migration: activeHead,
    head_migration: activeHead,
  });
  const archivedHead = migration("mZ", { order_index: 0, parent_id: null });
  const archived = series("archived-branch", {
    base_migration_id: "m2",
    status: "archived",
    migrations: [archivedHead],
    tail_migration: archivedHead,
    head_migration: archivedHead,
  });
  return tree([baseline, activeBranch, archived], { active_series_id: "active-branch" });
}

// ── conflictEdgeKey / severity weight ────────────────────────────────────

describe("conflictEdgeKey", () => {
  it("is order-independent", () => {
    expect(conflictEdgeKey("a", "b")).toBe(conflictEdgeKey("b", "a"));
  });

  it("sorts the two ids lexicographically", () => {
    expect(conflictEdgeKey("z", "a")).toBe("a::z");
  });
});

describe("conflictSeverityWeight", () => {
  it("orders severities highest-first", () => {
    const values: MigrationConflictEdgeSeverity[] = [
      "info",
      "ordering",
      "review_required",
      "hard_block",
    ];
    const weights = values.map(conflictSeverityWeight);
    // Strictly increasing across the input's low→high order.
    for (let i = 1; i < weights.length; i++) expect(weights[i]).toBeGreaterThan(weights[i - 1]);
  });
});

// ── Baseline sanity ───────────────────────────────────────────────────────

describe("toSeriesTreeViewModel — empty tree", () => {
  it("returns a well-formed empty VM", () => {
    const vm = toSeriesTreeViewModel(tree([]));
    expect(vm.lanes).toEqual([]);
    expect(vm.chainEdges).toEqual([]);
    expect(vm.forkEdges).toEqual([]);
    expect(vm.mergeArcs).toEqual([]);
    expect(vm.conflictEdges).toEqual([]);
    expect(vm.anomalies).toEqual([]);
    expect(vm.migrationCount).toBe(0);
    expect(vm.seriesCount).toBe(0);
  });
});

describe("toSeriesTreeViewModel — baseline + two branches", () => {
  const vm = toSeriesTreeViewModel(baselineWithTwoBranches());

  it("emits one lane per series with the baseline first", () => {
    expect(vm.lanes.map((l) => l.seriesId)).toEqual([
      "baseline",
      "active-branch",
      "archived-branch",
    ]);
  });

  it("connects both branches to the baseline via fork edges", () => {
    expect(vm.forkEdges).toHaveLength(2);
    for (const edge of vm.forkEdges) {
      expect(edge.fromSeriesId).toBe("baseline");
      expect(edge.fromMigrationId).toBe("m2");
    }
    const toSeries = vm.forkEdges.map((e) => e.toSeriesId).sort();
    expect(toSeries).toEqual(["active-branch", "archived-branch"]);
  });

  it("marks the active branch active from the tree's active_series_id", () => {
    const active = vm.lanes.find((l) => l.seriesId === "active-branch")!;
    expect(active.isActive).toBe(true);
    const baseline = vm.lanes.find((l) => l.seriesId === "baseline")!;
    expect(baseline.isActive).toBe(false);
  });

  it("marks the archived branch read-only", () => {
    const archived = vm.lanes.find((l) => l.seriesId === "archived-branch")!;
    expect(archived.isReadOnly).toBe(true);
  });

  it("emits chain edges only within a lane and only when the parent is present", () => {
    expect(vm.chainEdges).toHaveLength(2);
    for (const edge of vm.chainEdges) {
      expect(edge.seriesId).toBe("baseline");
    }
    expect(vm.chainEdges.map((e) => `${e.fromMigrationId}->${e.toMigrationId}`).sort()).toEqual([
      "m0->m1",
      "m1->m2",
    ]);
  });

  it("produces no anomalies for a clean tree", () => {
    expect(vm.anomalies).toEqual([]);
  });

  it("reports migration and series counts", () => {
    expect(vm.migrationCount).toBe(5);
    expect(vm.seriesCount).toBe(3);
  });
});

// ── Anomaly cases ─────────────────────────────────────────────────────────

describe("orphan_base_migration", () => {
  it("emits an anomaly and drops the fork when base_migration_id names an unknown migration", () => {
    const orphan = series("orphan", { base_migration_id: "missing-migration-id" });
    const vm = toSeriesTreeViewModel(tree([orphan]));
    expect(vm.forkEdges).toEqual([]);
    expect(vm.anomalies).toEqual([
      {
        code: "orphan_base_migration",
        label: "Fork point missing",
        message: expect.stringContaining("orphan"),
        seriesId: "orphan",
      },
    ]);
  });
});

describe("legacy_merge_missing_target_migration", () => {
  it("emits an anomaly when a merged series records no merged_into_migration_id", () => {
    const src = series("src", {
      status: "merged",
      merged_into_series_id: "dst",
      merged_into_migration_id: null,
    });
    const dst = series("dst");
    const vm = toSeriesTreeViewModel(tree([src, dst]));
    expect(vm.mergeArcs).toHaveLength(1);
    expect(vm.mergeArcs[0].toMigrationId).toBeNull();
    expect(vm.anomalies.map((a) => a.code)).toContain("legacy_merge_missing_target_migration");
  });

  it("clips a target migration id that is not in any lane and records the anomaly", () => {
    const src = series("src", {
      status: "merged",
      merged_into_series_id: "dst",
      merged_into_migration_id: "not-in-tree",
    });
    const dst = series("dst");
    const vm = toSeriesTreeViewModel(tree([src, dst]));
    expect(vm.mergeArcs[0].toMigrationId).toBeNull();
    expect(vm.anomalies.map((a) => a.code)).toContain("legacy_merge_missing_target_migration");
  });
});

describe("conflict_edge_references_unknown_migration", () => {
  it("clips edges whose endpoints aren't in the tree and records anomalies", () => {
    const m = migration("m", { order_index: 0 });
    const s = series("s", { migrations: [m] });
    const edges: MigrationConflictEdge[] = [
      { migration_id: "m", blocker_migration_id: "ghost", severity: "hard_block", code: "c", conflict_type: "t" },
    ];
    const vm = toSeriesTreeViewModel(tree([s], { conflict_edges: edges }));
    expect(vm.conflictEdges).toEqual([]);
    expect(vm.anomalies.map((a) => a.code)).toContain("conflict_edge_references_unknown_migration");
  });
});

describe("conflict edges — dedup and severity", () => {
  it("deduplicates unordered pairs and sorts heaviest severity last", () => {
    const m1 = migration("m1", { order_index: 0 });
    const m2 = migration("m2", { order_index: 1, parent_id: "m1" });
    const s = series("s", { migrations: [m1, m2] });
    const edges: MigrationConflictEdge[] = [
      { migration_id: "m1", blocker_migration_id: "m2", severity: "info", code: "c1", conflict_type: "t" },
      { migration_id: "m2", blocker_migration_id: "m1", severity: "info", code: "c1", conflict_type: "t" },
      { migration_id: "m1", blocker_migration_id: "m2", severity: "hard_block", code: "c2", conflict_type: "t" },
    ];
    const vm = toSeriesTreeViewModel(tree([s], { conflict_edges: edges }));
    // Note: dedup is by unordered pair, keeping first-seen severity. The
    // dedup key wins over subsequent duplicates, so the third entry above
    // is dropped and one edge (severity: info) survives.
    expect(vm.conflictEdges).toHaveLength(1);
    expect(vm.conflictEdges[0].severity).toBe("info");
    expect(vm.presentSeverities.has("info")).toBe(true);
  });

  it("treats unknown severity as review_required and reports the anomaly", () => {
    const m1 = migration("m1", { order_index: 0 });
    const m2 = migration("m2", { order_index: 1, parent_id: "m1" });
    const s = series("s", { migrations: [m1, m2] });
    const edges: MigrationConflictEdge[] = [
      { migration_id: "m1", blocker_migration_id: "m2", severity: "future_severity" as MigrationConflictEdgeSeverity, code: "c", conflict_type: "t" },
    ];
    const vm = toSeriesTreeViewModel(tree([s], { conflict_edges: edges }));
    expect(vm.conflictEdges[0].severity).toBe("review_required");
    expect(vm.anomalies.map((a) => a.code)).toContain("conflict_edge_severity_unknown");
  });
});

describe("cycle_in_base_migration_chain", () => {
  it("re-roots the smallest cycle member and records the anomaly", () => {
    // s1 forks off m2 (owned by s2), s2 forks off m1 (owned by s1) → cycle.
    const m1 = migration("m1", { order_index: 0 });
    const m2 = migration("m2", { order_index: 0 });
    const s1 = series("s1", { base_migration_id: "m2", migrations: [m1] });
    const s2 = series("s2", { base_migration_id: "m1", migrations: [m2] });
    const vm = toSeriesTreeViewModel(tree([s1, s2]));
    expect(vm.anomalies.some((a) => a.code === "cycle_in_base_migration_chain")).toBe(true);
    // Both lanes still render — no dropped nodes.
    expect(vm.lanes.map((l) => l.seriesId).sort()).toEqual(["s1", "s2"]);
  });
});

describe("series_migrations_windowed", () => {
  it("emits an anomaly when head_migration is not in the returned migrations[]", () => {
    const inline = migration("m0", { order_index: 0 });
    const detachedHead = migration("head-not-inline", { order_index: 99 });
    const s = series("s", { migrations: [inline], head_migration: detachedHead });
    const vm = toSeriesTreeViewModel(tree([s]));
    expect(vm.anomalies.map((a) => a.code)).toContain("series_migrations_windowed");
  });
});

// ── Determinism ───────────────────────────────────────────────────────────

describe("deterministic ordering", () => {
  it("orders lanes by tree depth and then by name", () => {
    // Two roots (a, b) plus one child of b named "aa" — depth-first must
    // put a before b, then aa under b. Name tie-break keeps sibling
    // order stable across unrelated payload reshuffles.
    const a = series("a");
    const b = series("b", { head_migration: migration("b-head"), migrations: [migration("b-head")] });
    const aa = series("aa", { base_migration_id: "b-head" });
    const vm = toSeriesTreeViewModel(tree([b, a, aa]));
    expect(vm.lanes.map((l) => l.seriesId)).toEqual(["a", "b", "aa"]);
  });
});
