import { describe, expect, it } from "vitest";
import type {
  MigrationResponse,
  MigrationSeriesResponse,
  MigrationSeriesStatus,
} from "$lib/api/types";
import { __resetLayoutMemoForTests, layoutSeriesTree } from "./layout";

/**
 * Layout-output snapshot fixtures (plan § 9).
 *
 * Snapshots the pure PositionedTree structure (nodes + edges + bounds +
 * dropped edges) for five canonical shapes so regressions in the tidy-tree
 * math, orientation post-transform, or edge / cycle handling surface as
 * a diff instead of a subtle visual bug. Snapshots on the layout output
 * rather than pixel SVG — the paint layer is tested elsewhere and pixel
 * snapshots would be jsdom-flaky.
 *
 * Fixtures reset the layout memo before each case so a preceding case's
 * cached result never leaks in.
 */

function migration(id: string): MigrationResponse {
  return {
    id,
    label: id,
    version: id,
    up_sql: "",
    down_sql: "",
    checksum: null,
    status: "pending",
    execution_status: "pending",
    applied: false,
    applied_at: null,
    rolled_back_at: null,
    error: null,
    order_index: 0,
    series_id: null,
    is_active_series: false,
    is_archived_series: false,
    active_series_id: null,
    generated_by: "manual",
  } as unknown as MigrationResponse;
}

function series(
  id: string,
  name: string,
  overrides: Partial<MigrationSeriesResponse> = {}
): MigrationSeriesResponse {
  return {
    id,
    workspace_id: "ws",
    connection_id: "conn",
    name,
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
    head_migration: migration(`${id}-head`),
    tail_migration: null,
    conflict_summary: {},
    approval_summary: {},
    last_activity_at: null,
    migrations: [],
    ...overrides,
  };
}

/**
 * Serialize the layout output to something snapshot-safe. Rounds floats so
 * a tiny epsilon change (browser math) doesn't churn the snapshot; only
 * substantial structural changes should diff.
 */
function serialize(tree: ReturnType<typeof layoutSeriesTree>) {
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    bounds: {
      minX: round(tree.bounds.minX),
      minY: round(tree.bounds.minY),
      maxX: round(tree.bounds.maxX),
      maxY: round(tree.bounds.maxY),
    },
    droppedCycleEdges: [...tree.droppedCycleEdges].sort(),
    nodes: tree.nodes.map((n) => ({
      id: n.id,
      parentId: n.parentId,
      depth: n.depth,
      isRoot: n.isRoot,
      isExternalBase: n.isExternalBase,
      x: round(n.x),
      y: round(n.y),
      w: n.w,
      h: n.h,
      seriesStatus: n.series?.status ?? null,
    })),
    edges: tree.edges.map((e) => ({
      sourceId: e.sourceId,
      targetId: e.targetId,
      isExternal: e.isExternal,
      childStatus: e.childStatus,
      points: e.points.map((p) => ({ x: round(p.x), y: round(p.y) })),
    })),
  };
}

describe("layoutSeriesTree — snapshot fixtures", () => {
  it("single node", () => {
    __resetLayoutMemoForTests();
    expect(serialize(layoutSeriesTree([series("solo", "solo")]))).toMatchSnapshot();
  });

  it("deep chain of 20", () => {
    __resetLayoutMemoForTests();
    const items: MigrationSeriesResponse[] = [];
    for (let i = 0; i < 20; i++) {
      const id = `s${i}`;
      items.push(series(id, id, i === 0 ? {} : { base_migration_id: `s${i - 1}-head` }));
    }
    expect(serialize(layoutSeriesTree(items))).toMatchSnapshot();
  });

  it("wide fan-out of 40", () => {
    __resetLayoutMemoForTests();
    const root = series("root", "root");
    const kids: MigrationSeriesResponse[] = [];
    for (let i = 0; i < 40; i++) {
      const id = `k${String(i).padStart(2, "0")}`;
      kids.push(series(id, id, { base_migration_id: "root-head" }));
    }
    expect(serialize(layoutSeriesTree([root, ...kids]))).toMatchSnapshot();
  });

  it("orphan + external base", () => {
    __resetLayoutMemoForTests();
    const orphan = series("orphan", "orphan", {
      base_migration_id: "gone-head",
      status: "archived",
    });
    expect(serialize(layoutSeriesTree([orphan]))).toMatchSnapshot();
  });

  it("all four statuses side-by-side", () => {
    __resetLayoutMemoForTests();
    const statuses: readonly MigrationSeriesStatus[] = [
      "active",
      "archived",
      "merged",
      "abandoned",
    ];
    const items = statuses.map((s, i) => series(`n${i}-${s}`, `n${i}-${s}`, { status: s }));
    expect(serialize(layoutSeriesTree(items))).toMatchSnapshot();
  });
});
