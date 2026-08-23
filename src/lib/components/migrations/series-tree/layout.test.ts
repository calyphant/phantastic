import { describe, expect, it } from "vitest";
import type { MigrationResponse, MigrationSeriesResponse } from "$lib/api/types";
import { EXTERNAL_BASE_PREFIX, layoutSeriesTree, type Orientation } from "./layout";

function migration(id: string): MigrationResponse {
  return {
    id,
    connection_id: "conn",
    workspace_id: "ws",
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
    approval_status: null,
    apply_lease_state: null,
    approval_summary: null,
    has_conflict: false,
    pending_predecessor_count: 0,
    risk_level: null,
    actor_kind: null,
    is_external_capture: false,
    provenance: null,
    derived_status: null,
    updated_at: "2026-01-01T00:00:00Z",
    created_at: "2026-01-01T00:00:00Z",
  } as unknown as MigrationResponse;
}

function series(
  id: string,
  name: string,
  overrides: Partial<MigrationSeriesResponse> = {}
): MigrationSeriesResponse {
  const headMigrationId = `${id}-head`;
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
    head_migration: migration(headMigrationId),
    tail_migration: null,
    conflict_summary: {},
    approval_summary: {},
    last_activity_at: null,
    migrations: [],
    ...overrides,
  };
}

describe("layoutSeriesTree", () => {
  it("returns empty result for empty input", () => {
    const out = layoutSeriesTree([]);
    expect(out.nodes).toHaveLength(0);
    expect(out.edges).toHaveLength(0);
    expect(out.bounds).toEqual({ minX: 0, minY: 0, maxX: 0, maxY: 0 });
    expect(out.droppedCycleEdges).toHaveLength(0);
  });

  it("places a single root at the origin with no edges", () => {
    const out = layoutSeriesTree([series("s1", "solo")]);
    expect(out.nodes).toHaveLength(1);
    expect(out.edges).toHaveLength(0);
    expect(out.nodes[0].parentId).toBeNull();
    expect(out.nodes[0].isRoot).toBe(true);
    expect(out.nodes[0].x).toBe(0);
    expect(out.nodes[0].y).toBe(0);
    expect(out.nodes[0].depth).toBe(0);
  });

  it("hangs a deep chain vertically in TB with strictly increasing depth", () => {
    // Chain: root ← s1 ← s2 ← s3 (each child forks off the previous's head migration).
    const root = series("root", "root");
    const s1 = series("s1", "s1", { base_migration_id: "root-head" });
    const s2 = series("s2", "s2", { base_migration_id: "s1-head" });
    const s3 = series("s3", "s3", { base_migration_id: "s2-head" });
    const out = layoutSeriesTree([root, s1, s2, s3]);
    expect(out.nodes).toHaveLength(4);
    expect(out.edges).toHaveLength(3);

    const byId = new Map(out.nodes.map((n) => [n.id, n]));
    expect(byId.get("root")!.depth).toBe(0);
    expect(byId.get("s1")!.depth).toBe(1);
    expect(byId.get("s2")!.depth).toBe(2);
    expect(byId.get("s3")!.depth).toBe(3);

    // All aligned on canonical X = 0 (no siblings anywhere in the chain).
    for (const n of out.nodes) expect(n.x).toBe(0);
    // Y monotonically increases with depth (TB orientation).
    expect(byId.get("root")!.y).toBeLessThan(byId.get("s1")!.y);
    expect(byId.get("s1")!.y).toBeLessThan(byId.get("s2")!.y);
    expect(byId.get("s2")!.y).toBeLessThan(byId.get("s3")!.y);
  });

  it("spreads a wide fan-out with non-overlapping x centers", () => {
    const root = series("root", "root");
    const kids = ["a", "b", "c", "d", "e"].map((name) =>
      series(name, name, { base_migration_id: "root-head" })
    );
    const out = layoutSeriesTree([root, ...kids], {
      nodeWidth: 160,
      siblingGap: 32,
    });
    const kidNodes = kids
      .map((k) => out.nodes.find((n) => n.id === k.id)!)
      .sort((a, b) => a.x - b.x);
    for (let i = 1; i < kidNodes.length; i++) {
      // Center-to-center distance must be at least nodeWidth + siblingGap.
      expect(kidNodes[i].x - kidNodes[i - 1].x).toBeGreaterThanOrEqual(160 + 32);
    }
    // Parent center should sit between leftmost and rightmost child.
    const parent = out.nodes.find((n) => n.id === "root")!;
    expect(parent.x).toBeGreaterThanOrEqual(kidNodes[0].x);
    expect(parent.x).toBeLessThanOrEqual(kidNodes[kidNodes.length - 1].x);
  });

  it("creates an external-base stub for a base_migration_id with no owning series", () => {
    // Only the orphan is in the item set; its base migration lives in a
    // series that wasn't returned by the API.
    const orphan = series("orphan", "orphan", { base_migration_id: "gone-head" });
    const out = layoutSeriesTree([orphan]);
    const stubId = `${EXTERNAL_BASE_PREFIX}orphan`;
    expect(out.nodes.map((n) => n.id).sort()).toEqual([stubId, "orphan"].sort());

    const stub = out.nodes.find((n) => n.id === stubId)!;
    expect(stub.isExternalBase).toBe(true);
    expect(stub.isRoot).toBe(true);
    expect(stub.series).toBeNull();

    expect(out.edges).toHaveLength(1);
    expect(out.edges[0].sourceId).toBe(stubId);
    expect(out.edges[0].targetId).toBe("orphan");
    expect(out.edges[0].isExternal).toBe(true);
  });

  it("indexes inline migrations (not just head/tail) when resolving parents", () => {
    // Parent's head is `root-head`, but the fork migration is deeper in the
    // parent's `migrations[]` list. Layout must still connect the child.
    const midMigrationId = "root-mid";
    const rootParent = series("root", "root", {
      migrations: [migration(midMigrationId)],
    });
    const child = series("child", "child", { base_migration_id: midMigrationId });
    const out = layoutSeriesTree([rootParent, child]);
    expect(out.edges).toHaveLength(1);
    expect(out.edges[0].sourceId).toBe("root");
    expect(out.edges[0].targetId).toBe("child");
    expect(out.edges[0].isExternal).toBe(false);
  });

  it("drops self-referencing edges silently (never a cycle report)", () => {
    // A series whose base migration is its own head is a data anomaly;
    // treat as root without reporting because no cycle was actually formed
    // between distinct series.
    const s = series("s", "s", { base_migration_id: "s-head" });
    const out = layoutSeriesTree([s]);
    expect(out.nodes).toHaveLength(1);
    expect(out.edges).toHaveLength(0);
    expect(out.droppedCycleEdges).toHaveLength(0);
    expect(out.nodes[0].parentId).toBeNull();
  });

  it("breaks a two-series cycle by dropping the offending edge", () => {
    // a → b → a via head-migration owners: a's base is b-head, b's base is a-head.
    const a = series("a", "a", { base_migration_id: "b-head" });
    const b = series("b", "b", { base_migration_id: "a-head" });
    const out = layoutSeriesTree([a, b]);
    // Exactly one child edge should survive; the other is reported as dropped.
    expect(out.droppedCycleEdges).toHaveLength(1);
    expect(["a", "b"]).toContain(out.droppedCycleEdges[0]);
    // Both series must still render as nodes.
    expect(out.nodes.map((n) => n.id).sort()).toContain("a");
    expect(out.nodes.map((n) => n.id).sort()).toContain("b");
  });

  it("orders siblings deterministically by name so unrelated adds don't shuffle", () => {
    const root = series("root", "root");
    const kids = ["zeta", "alpha", "middle"].map((name) =>
      series(name, name, { base_migration_id: "root-head" })
    );
    const out1 = layoutSeriesTree([root, ...kids]);
    const out2 = layoutSeriesTree([root, ...kids.reverse()]);
    const xs = (r: typeof out1) =>
      r.nodes
        .filter((n) => n.id !== "root")
        .sort((a, b) => a.x - b.x)
        .map((n) => n.id);
    expect(xs(out1)).toEqual(["alpha", "middle", "zeta"]);
    expect(xs(out2)).toEqual(xs(out1));
  });

  it.each<Orientation>(["TB", "BT", "LR", "RL"])(
    "produces coherent bounds and depth-monotonic layout for %s",
    (orientation) => {
      const root = series("root", "root");
      const c1 = series("c1", "c1", { base_migration_id: "root-head" });
      const c2 = series("c2", "c2", { base_migration_id: "root-head" });
      const out = layoutSeriesTree([root, c1, c2], { orientation });
      const rootNode = out.nodes.find((n) => n.id === "root")!;
      const c1Node = out.nodes.find((n) => n.id === "c1")!;
      const c2Node = out.nodes.find((n) => n.id === "c2")!;

      // Depth stays orientation-invariant.
      expect(rootNode.depth).toBe(0);
      expect(c1Node.depth).toBe(1);
      expect(c2Node.depth).toBe(1);

      // Bounds enclose every node.
      for (const n of out.nodes) {
        expect(n.x - n.w / 2).toBeGreaterThanOrEqual(out.bounds.minX);
        expect(n.x + n.w / 2).toBeLessThanOrEqual(out.bounds.maxX);
        expect(n.y - n.h / 2).toBeGreaterThanOrEqual(out.bounds.minY);
        expect(n.y + n.h / 2).toBeLessThanOrEqual(out.bounds.maxY);
      }

      // Orientation-appropriate parent/child axis relationship.
      if (orientation === "TB") expect(rootNode.y).toBeLessThan(c1Node.y);
      if (orientation === "BT") expect(rootNode.y).toBeGreaterThan(c1Node.y);
      if (orientation === "LR") expect(rootNode.x).toBeLessThan(c1Node.x);
      if (orientation === "RL") expect(rootNode.x).toBeGreaterThan(c1Node.x);
    }
  );

  it("stacks disjoint roots horizontally in TB without overlap", () => {
    const rootA = series("a", "a");
    const rootB = series("b", "b");
    const out = layoutSeriesTree([rootA, rootB], { nodeWidth: 160, siblingGap: 32 });
    const nodeA = out.nodes.find((n) => n.id === "a")!;
    const nodeB = out.nodes.find((n) => n.id === "b")!;
    expect(Math.abs(nodeA.x - nodeB.x)).toBeGreaterThanOrEqual(160 + 32);
    expect(nodeA.y).toBe(nodeB.y);
  });

  it("populates childStatus on each edge from the target series", () => {
    const root = series("root", "root");
    const merged = series("m", "m", {
      base_migration_id: "root-head",
      status: "merged",
    });
    const archived = series("a", "a", {
      base_migration_id: "root-head",
      status: "archived",
    });
    const out = layoutSeriesTree([root, merged, archived]);
    const byTarget = new Map(out.edges.map((e) => [e.targetId, e]));
    expect(byTarget.get("m")?.childStatus).toBe("merged");
    expect(byTarget.get("a")?.childStatus).toBe("archived");
  });

  it("populates childStatus on external-base edges (from the orphan child)", () => {
    const orphan = series("orphan", "orphan", {
      base_migration_id: "gone-head",
      status: "archived",
    });
    const out = layoutSeriesTree([orphan]);
    expect(out.edges).toHaveLength(1);
    expect(out.edges[0].isExternal).toBe(true);
    expect(out.edges[0].childStatus).toBe("archived");
  });

  it("emits four-point orthogonal elbows for TB edges", () => {
    const root = series("root", "root");
    const child = series("child", "child", { base_migration_id: "root-head" });
    const out = layoutSeriesTree([root, child]);
    expect(out.edges).toHaveLength(1);
    const points = out.edges[0].points;
    expect(points).toHaveLength(4);
    // First+second share X (drop from parent), third+fourth share X (rise to child),
    // second+third share Y (horizontal elbow midway).
    expect(points[0].x).toBe(points[1].x);
    expect(points[2].x).toBe(points[3].x);
    expect(points[1].y).toBe(points[2].y);
  });
});
