import { describe, expect, it } from "vitest";
import type { MigrationResponse, MigrationSeriesResponse } from "$lib/api/types";
import { layoutSeriesTree, type Orientation } from "./layout";
import {
  firstFocusable,
  indexTree,
  nextSibling,
  prevSibling,
  resolveArrowKey,
  stepFrom,
  subtreeClosure,
} from "./navigation";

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
  overrides: Partial<MigrationSeriesResponse> = {}
): MigrationSeriesResponse {
  return {
    id,
    workspace_id: "ws",
    connection_id: "conn",
    name: id,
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

describe("resolveArrowKey", () => {
  it("maps arrows correctly in TB", () => {
    expect(resolveArrowKey("ArrowUp", "TB")).toBe("parent");
    expect(resolveArrowKey("ArrowDown", "TB")).toBe("child");
    expect(resolveArrowKey("ArrowLeft", "TB")).toBe("prev-sibling");
    expect(resolveArrowKey("ArrowRight", "TB")).toBe("next-sibling");
  });

  it("flips depth axis in BT vs TB, siblings unchanged", () => {
    expect(resolveArrowKey("ArrowUp", "BT")).toBe("child");
    expect(resolveArrowKey("ArrowDown", "BT")).toBe("parent");
    expect(resolveArrowKey("ArrowLeft", "BT")).toBe("prev-sibling");
    expect(resolveArrowKey("ArrowRight", "BT")).toBe("next-sibling");
  });

  it("swaps axes in LR — depth on horizontal, siblings on vertical", () => {
    expect(resolveArrowKey("ArrowLeft", "LR")).toBe("parent");
    expect(resolveArrowKey("ArrowRight", "LR")).toBe("child");
    expect(resolveArrowKey("ArrowUp", "LR")).toBe("prev-sibling");
    expect(resolveArrowKey("ArrowDown", "LR")).toBe("next-sibling");
  });

  it("flips depth axis in RL vs LR", () => {
    expect(resolveArrowKey("ArrowLeft", "RL")).toBe("child");
    expect(resolveArrowKey("ArrowRight", "RL")).toBe("parent");
  });

  it("returns null for non-arrow keys", () => {
    expect(resolveArrowKey("Enter", "TB")).toBeNull();
    expect(resolveArrowKey("a", "LR")).toBeNull();
  });
});

// ── stepFrom / sibling walks ────────────────────────────────────────────────

const root = series("root");
const a = series("a", { base_migration_id: "root-head" });
const b = series("b", { base_migration_id: "root-head" });
const c = series("c", { base_migration_id: "root-head" });
const a1 = series("a1", { base_migration_id: "a-head" });
const a2 = series("a2", { base_migration_id: "a-head" });

const tree = layoutSeriesTree([root, a, b, c, a1, a2]);
const index = indexTree(tree);

describe("indexTree", () => {
  it("indexes every node by id and lists roots plus children", () => {
    expect(index.byId.get("root")).toBeDefined();
    expect(index.roots.map((n) => n.id)).toEqual(["root"]);
    // Children of root are the three top-level siblings, position-ordered.
    expect(index.childrenOf.get("root")?.map((n) => n.id)).toEqual(["a", "b", "c"]);
    expect(index.childrenOf.get("a")?.map((n) => n.id)).toEqual(["a1", "a2"]);
    expect(index.childrenOf.get("b") ?? []).toEqual([]);
  });
});

describe("stepFrom", () => {
  it("walks child down to the first-listed sibling", () => {
    expect(stepFrom("root", "child", index)).toBe("a");
  });

  it("walks parent back up", () => {
    expect(stepFrom("a1", "parent", index)).toBe("a");
  });

  it("walks prev / next sibling within the same parent", () => {
    expect(stepFrom("b", "prev-sibling", index)).toBe("a");
    expect(stepFrom("b", "next-sibling", index)).toBe("c");
    expect(stepFrom("a", "prev-sibling", index)).toBeNull();
    expect(stepFrom("c", "next-sibling", index)).toBeNull();
  });

  it("returns null when parent of a root is requested", () => {
    expect(stepFrom("root", "parent", index)).toBeNull();
  });

  it("returns null when a leaf has no child", () => {
    expect(stepFrom("a1", "child", index)).toBeNull();
  });

  it("returns null for an unknown starting id", () => {
    expect(stepFrom("does-not-exist", "child", index)).toBeNull();
  });
});

describe("prev/nextSibling shortcuts", () => {
  it("mirrors stepFrom for sibling nav", () => {
    expect(nextSibling("a", index)).toBe("b");
    expect(prevSibling("c", index)).toBe("b");
  });
});

// ── subtree closure ────────────────────────────────────────────────────────

describe("subtreeClosure", () => {
  it("includes the node itself, its ancestors, and its descendants", () => {
    // Tree: root → {a, b, c}; a → {a1, a2}. Closure(a) = {root, a, a1, a2}.
    const closure = subtreeClosure("a", index);
    expect([...closure].sort()).toEqual(["a", "a1", "a2", "root"]);
  });

  it("returns just the node when it's a childless root", () => {
    const solo = layoutSeriesTree([series("solo")]);
    const soloIndex = indexTree(solo);
    const closure = subtreeClosure("solo", soloIndex);
    expect([...closure]).toEqual(["solo"]);
  });

  it("returns an empty set for an unknown id", () => {
    expect(subtreeClosure("nope", index).size).toBe(0);
  });

  it("returns an empty set when the starting id is an external-base stub", () => {
    const orphan = series("orphan", { base_migration_id: "gone-head" });
    const orphanTree = layoutSeriesTree([orphan]);
    const orphanIndex = indexTree(orphanTree);
    const stubs = orphanIndex.roots.filter((n) => n.isExternalBase);
    expect(subtreeClosure(stubs[0].id, orphanIndex).size).toBe(0);
  });
});

// ── external-base skipping ──────────────────────────────────────────────────

describe("external-base handling", () => {
  const orphan = series("orphan", { base_migration_id: "gone-head" });
  const orphanTree = layoutSeriesTree([orphan]);
  const orphanIndex = indexTree(orphanTree);

  it("skips external-base stubs when stepping into a real child", () => {
    // Layout produces one external-base stub as a synthetic root, with
    // `orphan` as its sole child. Walking child from the stub must return
    // the real orphan id, not another stub.
    const stubs = orphanIndex.roots.filter((n) => n.isExternalBase);
    expect(stubs).toHaveLength(1);
    expect(stepFrom(stubs[0].id, "child", orphanIndex)).toBe("orphan");
  });

  it("firstFocusable returns the first real node, never a stub", () => {
    expect(firstFocusable(orphanIndex)).toBe("orphan");
  });
});

// ── orientation smoke ──────────────────────────────────────────────────────

describe("orientation resolution smoke", () => {
  it.each<Orientation>(["TB", "BT", "LR", "RL"])(
    "produces four distinct directions in %s (up/down/left/right)",
    (orientation) => {
      const dirs = new Set(
        (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"] as const).map((k) =>
          resolveArrowKey(k, orientation)
        )
      );
      expect(dirs.size).toBe(4);
    }
  );
});
