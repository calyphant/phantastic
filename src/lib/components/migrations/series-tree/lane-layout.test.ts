import { describe, expect, it } from "vitest";
import type {
  ChainEdge,
  ConflictEdgeVM,
  ForkEdge,
  MergeArc,
  SeriesLaneVM,
  SeriesTreeViewModel,
} from "#lib/domain/migrations/series-tree-view-model.ts";
import { layoutSeriesTreeLanes } from "./lane-layout";

function laneOf(
  seriesId: string,
  laneIndex: number,
  migrations: SeriesLaneVM["migrations"]
): SeriesLaneVM {
  return {
    seriesId,
    name: seriesId,
    status: "active",
    isActive: false,
    isReadOnly: false,
    laneIndex,
    migrations,
    headMigrationId: migrations.at(-1)?.migrationId ?? null,
    tailMigrationId: migrations[0]?.migrationId ?? null,
    raw: {} as SeriesLaneVM["raw"],
  };
}

function migrationOf(
  id: string,
  seriesId: string,
  laneOrder: number,
  parentMigrationId: string | null = null
) {
  return {
    migrationId: id,
    seriesId,
    laneOrder,
    parentMigrationId,
    supersededByMigrationId: null,
    status: "pending" as const,
    hasConflict: false,
    isSelectable: true,
    label: id,
    version: id,
    error: null,
    raw: {} as SeriesLaneVM["migrations"][number]["raw"],
  };
}

function vmOf(
  lanes: SeriesLaneVM[],
  chain: ChainEdge[] = [],
  fork: ForkEdge[] = [],
  merge: MergeArc[] = [],
  conflict: ConflictEdgeVM[] = []
): SeriesTreeViewModel {
  return {
    lanes,
    chainEdges: chain,
    forkEdges: fork,
    mergeArcs: merge,
    conflictEdges: conflict,
    presentSeverities: new Set(conflict.map((c) => c.severity)),
    activeSeriesId: null,
    anomalies: [],
    migrationCount: lanes.reduce((n, l) => n + l.migrations.length, 0),
    seriesCount: lanes.length,
    conflictCount: conflict.length,
  };
}

describe("layoutSeriesTreeLanes", () => {
  it("returns empty layout for empty VM", () => {
    const out = layoutSeriesTreeLanes(vmOf([]));
    expect(out.migrations).toEqual([]);
    expect(out.laneHeaders).toEqual([]);
    expect(out.bounds).toEqual({ minX: 0, minY: 0, maxX: 0, maxY: 0 });
  });

  it("places migrations in a single lane vertically in TB orientation", () => {
    const m1 = migrationOf("m1", "s1", 0);
    const m2 = migrationOf("m2", "s1", 1, "m1");
    const out = layoutSeriesTreeLanes(vmOf([laneOf("s1", 0, [m1, m2])]));
    expect(out.migrations).toHaveLength(2);
    const [p1, p2] = out.migrations;
    expect(p1.x).toBe(p2.x);
    expect(p2.y).toBeGreaterThan(p1.y);
  });

  it("places second lane to the right of the first in TB", () => {
    const m1 = migrationOf("m1", "s1", 0);
    const m2 = migrationOf("m2", "s2", 0);
    const out = layoutSeriesTreeLanes(
      vmOf([laneOf("s1", 0, [m1]), laneOf("s2", 1, [m2])])
    );
    expect(out.migrations[1].x).toBeGreaterThan(out.migrations[0].x);
    expect(out.migrations[0].y).toBe(out.migrations[1].y);
  });

  it("swaps axes for LR orientation", () => {
    const m1 = migrationOf("m1", "s1", 0);
    const m2 = migrationOf("m2", "s2", 0);
    const vm = vmOf([laneOf("s1", 0, [m1]), laneOf("s2", 1, [m2])]);
    const tb = layoutSeriesTreeLanes(vm);
    const lr = layoutSeriesTreeLanes(vm, { orientation: "LR" });
    // TB: lanes are columns, so both migrations share y and differ in x.
    expect(tb.migrations[0].y).toBe(tb.migrations[1].y);
    expect(tb.migrations[0].x).not.toBe(tb.migrations[1].x);
    // LR: axes swap — lanes stack vertically, both migrations share x
    // (they're the head of their lane) and differ in y.
    expect(lr.migrations[0].x).toBe(lr.migrations[1].x);
    expect(lr.migrations[0].y).not.toBe(lr.migrations[1].y);
  });

  it("emits chain edges only when both endpoints are placed", () => {
    const m1 = migrationOf("m1", "s1", 0);
    const m2 = migrationOf("m2", "s1", 1, "m1");
    const chain: ChainEdge[] = [
      { fromMigrationId: "m1", toMigrationId: "m2", seriesId: "s1", childStatus: "pending" },
      { fromMigrationId: "ghost", toMigrationId: "m2", seriesId: "s1", childStatus: "pending" },
    ];
    const out = layoutSeriesTreeLanes(vmOf([laneOf("s1", 0, [m1, m2])], chain));
    expect(out.chainEdges).toHaveLength(1);
    expect(out.chainEdges[0].points.length).toBeGreaterThanOrEqual(2);
  });

  it("emits fork edges between lanes", () => {
    const m1 = migrationOf("m1", "s1", 0);
    const m2 = migrationOf("m2", "s2", 0);
    const fork: ForkEdge[] = [
      {
        fromSeriesId: "s1",
        fromMigrationId: "m1",
        toSeriesId: "s2",
        toMigrationId: "m2",
        childSeriesStatus: "active",
      },
    ];
    const out = layoutSeriesTreeLanes(
      vmOf([laneOf("s1", 0, [m1]), laneOf("s2", 1, [m2])], [], fork)
    );
    expect(out.forkEdges).toHaveLength(1);
    expect(out.forkEdges[0].points.length).toBeGreaterThan(1);
  });

  it("emits merge arcs with a control point offset from the midline", () => {
    const m1 = migrationOf("m1", "s1", 0);
    const m2 = migrationOf("m2", "s2", 0);
    const merge: MergeArc[] = [
      {
        fromSeriesId: "s1",
        fromMigrationId: "m1",
        toSeriesId: "s2",
        toMigrationId: "m2",
      },
    ];
    const out = layoutSeriesTreeLanes(
      vmOf([laneOf("s1", 0, [m1]), laneOf("s2", 1, [m2])], [], [], merge)
    );
    expect(out.mergeArcs).toHaveLength(1);
    const arc = out.mergeArcs[0];
    expect(arc.control.y).not.toBe((arc.from.y + arc.to.y) / 2);
  });

  it("emits conflict edges with anchors on the nearest lateral node edge", () => {
    const m1 = migrationOf("m1", "s1", 0);
    const m2 = migrationOf("m2", "s2", 0);
    const conflict: ConflictEdgeVM[] = [
      {
        id: "m1::m2",
        aMigrationId: "m1",
        bMigrationId: "m2",
        severity: "hard_block",
        code: "c",
        conflictType: "t",
      },
    ];
    const out = layoutSeriesTreeLanes(
      vmOf([laneOf("s1", 0, [m1]), laneOf("s2", 1, [m2])], [], [], [], conflict)
    );
    expect(out.conflictEdges).toHaveLength(1);
    const edge = out.conflictEdges[0];
    expect(edge.from.x).not.toBe(edge.to.x);
  });

  it("indexes migrations and lanes for O(1) lookup", () => {
    const m1 = migrationOf("m1", "s1", 0);
    const out = layoutSeriesTreeLanes(vmOf([laneOf("s1", 0, [m1])]));
    expect(out.migrationIndex.get("m1")).toBeDefined();
    expect(out.laneIndex.get("s1")).toBeDefined();
  });
});
