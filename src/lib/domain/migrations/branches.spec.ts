import { describe, expect, it } from "vitest";
import { SERIES, migrationId, seriesTree } from "#lib/testing/api/fixtures/migrations.ts";
import {
  activeSeries,
  buildBranchGraph,
  hiddenSeriesCount,
  migrationNodeId,
  seriesNodeId,
  type BranchEdge,
} from "./branches.ts";

// Phase 6 tasks 56 and 58 (D23, D24): one tree read becomes the graph every view shares, with all
// five edge kinds and the "N not shown" count.

const edgesOf = (edges: BranchEdge[], kind: BranchEdge["kind"]) =>
  edges.filter((edge) => edge.kind === kind);

describe("hiddenSeriesCount", () => {
  it("is zero when the tree returned everything, and the remainder otherwise", () => {
    expect(hiddenSeriesCount(seriesTree)).toBe(0);
    expect(hiddenSeriesCount({ ...seriesTree, total: 520 })).toBe(516);
    expect(hiddenSeriesCount({ ...seriesTree, total: 2 })).toBe(0);
  });
});

describe("activeSeries", () => {
  it("reads the tree's active_series_id", () => {
    expect(activeSeries(seriesTree)?.id).toBe(SERIES.main.id);
    expect(activeSeries({ ...seriesTree, active_series_id: SERIES.billing.id })?.name).toBe(
      "billing-v2"
    );
  });
});

describe("buildBranchGraph", () => {
  const graph = buildBranchGraph(seriesTree);
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));

  it("has one series node per series and one migration node per tree migration", () => {
    const series = graph.nodes.filter((node) => node.kind === "series");
    const migrations = graph.nodes.filter((node) => node.kind === "migration");
    expect(series).toHaveLength(4);
    expect(migrations.length).toBeGreaterThan(200);
    expect(byId.get(seriesNodeId(SERIES.main.id))?.isActive).toBe(true);
    expect(byId.get(seriesNodeId(SERIES.archived.id))?.dimmed).toBe(true);
    expect(byId.get(seriesNodeId(SERIES.feature.id))?.dimmed).toBe(true);
    expect(byId.get(seriesNodeId(SERIES.billing.id))?.dimmed).toBe(false);
    expect(byId.get(migrationNodeId(migrationId(205)))?.executionStatus).toBe("failed");
    expect(byId.get(migrationNodeId(migrationId(221)))?.executionStatus).toBe("superseded");
  });

  it("chains each migration from its parent within its series", () => {
    const chain = edgesOf(graph.edges, "chain");
    expect(chain).toContainEqual(
      expect.objectContaining({
        source: migrationNodeId(migrationId(1)),
        target: migrationNodeId(migrationId(2)),
      })
    );
    expect(chain).toContainEqual(
      expect.objectContaining({
        source: migrationNodeId(migrationId(211)),
        target: migrationNodeId(migrationId(212)),
      })
    );
    expect(chain.every((edge) => byId.has(edge.source) && byId.has(edge.target))).toBe(true);
  });

  it("forks each branch from its base migration to its first migration", () => {
    const fork = edgesOf(graph.edges, "fork");
    expect(fork).toContainEqual(
      expect.objectContaining({
        source: migrationNodeId(migrationId(200)),
        target: migrationNodeId(migrationId(211)),
      })
    );
    expect(fork).toContainEqual(
      expect.objectContaining({
        source: migrationNodeId(migrationId(200)),
        target: migrationNodeId(migrationId(231)),
      })
    );
  });

  it("merges a merged branch's head into the target series and its migration", () => {
    const merge = edgesOf(graph.edges, "merge");
    expect(merge).toContainEqual(
      expect.objectContaining({
        source: migrationNodeId(migrationId(232)),
        target: seriesNodeId(SERIES.main.id),
      })
    );
    expect(merge).toContainEqual(
      expect.objectContaining({
        source: migrationNodeId(migrationId(232)),
        target: migrationNodeId(migrationId(200)),
      })
    );
  });

  it("draws conflict edges weighted by severity", () => {
    const conflict = edgesOf(graph.edges, "conflict");
    expect(conflict).toContainEqual(
      expect.objectContaining({
        source: migrationNodeId(migrationId(209)),
        target: migrationNodeId(migrationId(211)),
        severity: "hard_block",
      })
    );
  });

  it("draws dashed lineage from a superseded migration to its replacement", () => {
    const lineage = edgesOf(graph.edges, "lineage");
    expect(lineage).toContainEqual(
      expect.objectContaining({
        source: migrationNodeId(migrationId(221)),
        target: migrationNodeId(migrationId(222)),
        dashed: true,
      })
    );
  });
});
