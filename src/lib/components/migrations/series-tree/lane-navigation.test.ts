import { describe, expect, it } from "vitest";
import {
  firstFocusable,
  firstInLane,
  indexLanes,
  lastInLane,
  resolveArrowKey,
  stepFrom,
} from "./lane-navigation";
import type { PositionedTree, PositionedMigrationNode } from "./lane-layout";
import type { MigrationExecutionStatus } from "#lib/api/types.ts";

function node(
  migrationId: string,
  seriesId: string,
  x: number,
  y: number
): PositionedMigrationNode {
  return {
    migrationId,
    seriesId,
    x,
    y,
    w: 100,
    h: 40,
    status: "pending" as MigrationExecutionStatus,
    hasConflict: false,
    isSelectable: true,
    label: migrationId,
    version: migrationId,
    error: null,
    raw: {} as PositionedMigrationNode["raw"],
  };
}

function tree(nodes: PositionedMigrationNode[], laneSeriesIds: string[]): PositionedTree {
  return {
    orientation: "TB",
    laneHeaders: laneSeriesIds.map((seriesId, i) => ({
      seriesId,
      name: seriesId,
      isActive: false,
      isReadOnly: false,
      status: "active",
      x: i * 300,
      y: 0,
      w: 200,
      h: 40,
      bandX: i * 300,
      bandY: 100,
      bandW: 220,
      bandH: 200,
      raw: {} as PositionedTree["laneHeaders"][number]["raw"],
    })),
    migrations: nodes,
    chainEdges: [],
    forkEdges: [],
    mergeArcs: [],
    conflictEdges: [],
    bounds: { minX: 0, minY: 0, maxX: 600, maxY: 300 },
    migrationIndex: new Map(nodes.map((n) => [n.migrationId, n])),
    laneIndex: new Map(),
  };
}

describe("resolveArrowKey", () => {
  it("maps TB arrows to lane-vertical + across", () => {
    expect(resolveArrowKey("ArrowUp", "TB")).toBe("prev-in-lane");
    expect(resolveArrowKey("ArrowDown", "TB")).toBe("next-in-lane");
    expect(resolveArrowKey("ArrowLeft", "TB")).toBe("prev-lane");
    expect(resolveArrowKey("ArrowRight", "TB")).toBe("next-lane");
  });

  it("flips depth axis in BT and RL", () => {
    expect(resolveArrowKey("ArrowUp", "BT")).toBe("next-in-lane");
    expect(resolveArrowKey("ArrowLeft", "RL")).toBe("next-in-lane");
    expect(resolveArrowKey("ArrowRight", "RL")).toBe("prev-in-lane");
  });
});

describe("stepFrom", () => {
  const a1 = node("a1", "sA", 0, 100);
  const a2 = node("a2", "sA", 0, 200);
  const b1 = node("b1", "sB", 300, 100);
  const b2 = node("b2", "sB", 300, 200);
  const idx = indexLanes(tree([a1, a2, b1, b2], ["sA", "sB"]));

  it("walks within a lane top-to-bottom", () => {
    expect(stepFrom("a1", "next-in-lane", idx)).toBe("a2");
    expect(stepFrom("a2", "prev-in-lane", idx)).toBe("a1");
  });

  it("hits null at the end of a lane", () => {
    expect(stepFrom("a2", "next-in-lane", idx)).toBeNull();
    expect(stepFrom("a1", "prev-in-lane", idx)).toBeNull();
  });

  it("crosses lanes preserving depth", () => {
    expect(stepFrom("a2", "next-lane", idx)).toBe("b2");
    expect(stepFrom("b1", "prev-lane", idx)).toBe("a1");
  });

  it("clamps depth when the target lane is shorter", () => {
    const c1 = node("c1", "sC", 600, 100);
    const idx2 = indexLanes(tree([a1, a2, c1], ["sA", "sC"]));
    expect(stepFrom("a2", "next-lane", idx2)).toBe("c1");
  });
});

describe("firstFocusable / firstInLane / lastInLane", () => {
  const a1 = node("a1", "sA", 0, 100);
  const a2 = node("a2", "sA", 0, 200);
  const idx = indexLanes(tree([a1, a2], ["sA"]));

  it("returns the first migration of the first lane", () => {
    expect(firstFocusable(idx)).toBe("a1");
  });

  it("returns first and last per lane", () => {
    expect(firstInLane("sA", idx)).toBe("a1");
    expect(lastInLane("sA", idx)).toBe("a2");
  });
});
