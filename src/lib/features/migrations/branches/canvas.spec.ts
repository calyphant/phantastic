import { describe, expect, it } from "vitest";
import { SERIES, migrationId, seriesTree } from "#lib/testing/api/fixtures/migrations.ts";
import {
  activeSeries,
  buildBranchGraph,
  migrationNodeId,
  seriesNodeId,
} from "#lib/domain/migrations/branches.ts";
import { MAX_BRANCH_NODES, branchDiagramGraph } from "./canvas.ts";

// Phase 6 task 58 (D24): the branch graph becomes a diagram graph ELK can lay out, with the
// edge kind on each edge.

describe("branchDiagramGraph", () => {
  const graph = buildBranchGraph(seriesTree);
  const diagram = branchDiagramGraph(graph);

  it("keeps every node and edge, sized for the canvas", () => {
    expect(diagram.nodes).toHaveLength(graph.nodes.length);
    expect(diagram.edges).toHaveLength(graph.edges.length);
    expect(diagram.nodes.find((n) => n.id === seriesNodeId(SERIES.main.id))).toMatchObject({
      width: 220,
      height: 44,
    });
    expect(diagram.nodes.find((n) => n.id === migrationNodeId(migrationId(209)))).toMatchObject({
      width: 200,
      height: 40,
    });
    expect(diagram.nodes.length).toBeLessThanOrEqual(MAX_BRANCH_NODES);
  });

  it("labels each edge with its kind, so the canvas can style and name it", () => {
    const byId = new Map(diagram.edges.map((edge) => [edge.id, edge]));
    expect(
      byId.get(`fork:${migrationNodeId(migrationId(200))}->${migrationNodeId(migrationId(211))}`)
        ?.label
    ).toBe("fork");
    expect(
      byId.get(`merge:${migrationNodeId(migrationId(232))}->${seriesNodeId(SERIES.main.id)}`)?.label
    ).toBe("merge");
    expect(
      byId.get(
        `conflict:${migrationNodeId(migrationId(209))}->${migrationNodeId(migrationId(211))}`
      )?.label
    ).toBe("conflict");
    expect(
      byId.get(`lineage:${migrationNodeId(migrationId(221))}->${migrationNodeId(migrationId(222))}`)
        ?.label
    ).toBe("lineage");
    expect([...new Set(diagram.edges.map((edge) => edge.label))].sort()).toEqual([
      "chain",
      "conflict",
      "fork",
      "lineage",
      "merge",
    ]);
  });

  it("draws the active series' migrations", () => {
    expect(activeSeries(seriesTree)?.id).toBe(SERIES.main.id);
    expect(diagram.nodes.some((n) => n.id === migrationNodeId(migrationId(1)))).toBe(true);
  });
});
