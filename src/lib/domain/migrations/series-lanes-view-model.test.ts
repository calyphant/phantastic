import { describe, expect, it } from "vitest";
import type {
  MigrationResponse,
  MigrationSeriesResponse,
  MigrationSeriesTreeResponse,
} from "#lib/api/types.ts";
import {
  laneMigrationStatus,
  pendingApprovalCount,
  toSeriesLanesViewModel,
} from "./series-lanes-view-model";

function migration(overrides: Partial<MigrationResponse> & { id: string }): MigrationResponse {
  return {
    parent_id: null,
    series_id: null,
    connection_id: "conn-1",
    version: overrides.id,
    label: `label ${overrides.id}`,
    applied: false,
    order_index: 0,
    status: "pending",
    created_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function series(
  overrides: Partial<MigrationSeriesResponse> & { id: string }
): MigrationSeriesResponse {
  return {
    workspace_id: "ws-1",
    connection_id: "conn-1",
    name: overrides.id,
    description: null,
    status: "active",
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

function tree(overrides: Partial<MigrationSeriesTreeResponse> = {}): MigrationSeriesTreeResponse {
  return {
    items: [],
    total: 0,
    limit: 500,
    offset: 0,
    active_series_id: null,
    conflict_edges: [],
    contract: "migration_series_tree.v1",
    ...overrides,
  };
}

describe("toSeriesLanesViewModel", () => {
  it("pins baseline roots first with the active root leading", () => {
    const main = series({ id: "main", name: "main", is_active: true });
    const zeta = series({ id: "zeta", name: "zeta", base_migration_id: "m-1" });
    const alpha = series({ id: "alpha", name: "alpha" });
    const vm = toSeriesLanesViewModel(
      tree({ items: [zeta, main, alpha], active_series_id: "main" })
    );
    expect(vm.lanes.map((lane) => lane.seriesId)).toEqual(["main", "alpha", "zeta"]);
    expect(vm.rootSeriesId).toBe("main");
    expect(vm.lanes[0].isRoot).toBe(true);
    expect(vm.lanes[2].isRoot).toBe(false);
  });

  it("sorts lane migrations by order_index and resolves the fork source", () => {
    const m1 = migration({ id: "m-1", version: "0001", order_index: 0, applied: true });
    const m2 = migration({ id: "m-2", version: "0002", order_index: 1, parent_id: "m-1" });
    const main = series({
      id: "main",
      name: "main",
      migrations: [m2, m1],
      head_migration: m2,
      tail_migration: m1,
    });
    const branch = series({
      id: "branch",
      name: "branch",
      base_migration_id: "m-1",
      migrations: [migration({ id: "m-3", version: "0003", order_index: 0 })],
    });
    const vm = toSeriesLanesViewModel(tree({ items: [branch, main] }));
    const mainLane = vm.lanes.find((lane) => lane.seriesId === "main");
    expect(mainLane?.migrations.map((m) => m.id)).toEqual(["m-1", "m-2"]);
    const branchLane = vm.lanes.find((lane) => lane.seriesId === "branch");
    expect(branchLane?.forkSource).toMatchObject({
      seriesId: "main",
      migrationId: "m-1",
      migrationVersion: "0001",
    });
    expect(vm.forkMarkers).toHaveLength(1);
    expect(vm.forkMarkers[0]).toMatchObject({
      toSeriesId: "branch",
      fromSeriesId: "main",
      orphan: false,
    });
  });

  it("marks orphan forks without dropping the lane", () => {
    const branch = series({ id: "branch", name: "branch", base_migration_id: "ghost" });
    const vm = toSeriesLanesViewModel(tree({ items: [branch] }));
    expect(vm.lanes[0].orphanFork).toBe(true);
    expect(vm.forkMarkers[0]).toMatchObject({ orphan: true, fromSeriesId: null });
  });

  it("emits null-tolerant merge markers with a legacy flag", () => {
    const merged = series({
      id: "old",
      name: "old",
      status: "merged",
      merged_into_series_id: "main",
      merged_into_migration_id: null,
      head_migration: migration({ id: "m-9", version: "0009", order_index: 0 }),
    });
    const main = series({ id: "main", name: "main" });
    const vm = toSeriesLanesViewModel(tree({ items: [merged, main] }));
    expect(vm.mergeMarkers).toHaveLength(1);
    expect(vm.mergeMarkers[0]).toMatchObject({
      fromSeriesId: "old",
      fromMigrationId: "m-9",
      toSeriesId: "main",
      toMigrationId: null,
      legacyNoTarget: true,
    });
  });

  it("dedupes conflict edges and attaches owning series on both sides", () => {
    const main = series({
      id: "main",
      name: "main",
      migrations: [migration({ id: "m-1", version: "0001", order_index: 0 })],
    });
    const branch = series({
      id: "branch",
      name: "branch",
      base_migration_id: "m-1",
      migrations: [migration({ id: "m-2", version: "0002", order_index: 0 })],
    });
    const vm = toSeriesLanesViewModel(
      tree({
        items: [main, branch],
        conflict_edges: [
          {
            migration_id: "m-2",
            blocker_migration_id: "m-1",
            severity: "hard_block",
            code: "checksum",
            conflict_type: "divergent",
          },
          {
            migration_id: "m-1",
            blocker_migration_id: "m-2",
            severity: "hard_block",
            code: "checksum",
            conflict_type: "divergent",
          },
        ],
      })
    );
    expect(vm.conflictMarkers).toHaveLength(1);
    expect(vm.conflictMarkers[0]).toMatchObject({
      aMigrationId: "m-1",
      bMigrationId: "m-2",
      aSeriesId: "main",
      bSeriesId: "branch",
      severity: "hard_block",
    });
    expect(vm.conflictCount).toBe(1);
  });

  it("returns an empty model for an empty tree", () => {
    const vm = toSeriesLanesViewModel(tree());
    expect(vm.lanes).toEqual([]);
    expect(vm.rootSeriesId).toBeNull();
    expect(vm.migrationCount).toBe(0);
  });
});

describe("laneMigrationStatus", () => {
  it("prefers rolled_back_at, then execution_status, then applied/error fallbacks", () => {
    expect(
      laneMigrationStatus(
        migration({ id: "a", rolled_back_at: "2026-02-01T00:00:00Z", applied: true })
      )
    ).toBe("pending");
    expect(laneMigrationStatus(migration({ id: "b", execution_status: "failed" }))).toBe("failed");
    expect(laneMigrationStatus(migration({ id: "c", applied: true }))).toBe("applied");
    expect(laneMigrationStatus(migration({ id: "d", error: "boom" }))).toBe("failed");
    expect(laneMigrationStatus(migration({ id: "e" }))).toBe("pending");
  });
});

describe("pendingApprovalCount", () => {
  it("reads known numeric keys and returns null otherwise", () => {
    expect(pendingApprovalCount({ pending_approvals: 2 })).toBe(2);
    expect(pendingApprovalCount({ pending: 1 })).toBe(1);
    expect(pendingApprovalCount({})).toBeNull();
    expect(pendingApprovalCount({ pending_approvals: "two" })).toBeNull();
    expect(pendingApprovalCount(null as unknown as Record<string, unknown>)).toBeNull();
  });
});
