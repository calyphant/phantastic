import type {
  ConflictEdgeResponse,
  MigrationSeriesMigrationResponse,
  MigrationSeriesResponse,
  MigrationSeriesTreeResponse,
} from "#lib/api/index.ts";

// The branches graph (Phase 6 tasks 56 and 58, D23, D24): one tree read turned into the nodes and
// edges the switcher, canvas and list all read, so the three views never disagree. Nodes are the
// series and their migrations; edges are the guide's five kinds. A series node is the merge
// target when a merged branch names no migration to merge into (D24).

export type BranchNodeKind = "series" | "migration";

export interface BranchNode {
  id: string;
  kind: BranchNodeKind;
  label: string;
  seriesId: string;
  /** The series' status, or the migration's series status. */
  status: MigrationSeriesResponse["status"];
  executionStatus?: MigrationSeriesMigrationResponse["execution_status"];
  version?: string;
  /** Archived, merged and abandoned branches render dimmed (D23). */
  dimmed: boolean;
  isActive: boolean;
}

export type BranchEdgeKind = "chain" | "fork" | "merge" | "conflict" | "lineage";

export interface BranchEdge {
  id: string;
  kind: BranchEdgeKind;
  source: string;
  target: string;
  severity?: ConflictEdgeResponse["severity"];
  /** Lineage edges are dashed. */
  dashed?: boolean;
}

export interface BranchGraph {
  nodes: BranchNode[];
  edges: BranchEdge[];
}

export const migrationNodeId = (migrationId: string): string => `migration:${migrationId}`;
export const seriesNodeId = (seriesId: string): string => `series:${seriesId}`;

/** How many series the tree's `total` says exist beyond the items it returned (D23). */
export function hiddenSeriesCount(tree: MigrationSeriesTreeResponse): number {
  return Math.max(0, tree.total - tree.items.length);
}

/** The active series, from the tree's own `active_series_id` (D23). */
export function activeSeries(tree: MigrationSeriesTreeResponse): MigrationSeriesResponse | null {
  return tree.items.find((item) => item.id === tree.active_series_id) ?? null;
}

export function buildBranchGraph(tree: MigrationSeriesTreeResponse): BranchGraph {
  const nodes: BranchNode[] = [];
  const edges: BranchEdge[] = [];
  const known = new Set<string>();

  for (const series of tree.items) {
    const seriesNode = seriesNodeId(series.id);
    known.add(seriesNode);
    nodes.push({
      id: seriesNode,
      kind: "series",
      label: series.name,
      seriesId: series.id,
      status: series.status,
      dimmed: series.status !== "active",
      isActive: series.id === tree.active_series_id,
    });
    for (const migration of series.migrations ?? []) {
      const node = migrationNodeId(migration.id);
      known.add(node);
      nodes.push({
        id: node,
        kind: "migration",
        label: migration.label,
        seriesId: series.id,
        status: migration.series_status ?? series.status,
        executionStatus: migration.execution_status,
        version: migration.version,
        dimmed: series.status !== "active",
        isActive: series.id === tree.active_series_id,
      });
    }
  }

  const edge = (
    kind: BranchEdgeKind,
    source: string,
    target: string,
    extra: Partial<Pick<BranchEdge, "severity" | "dashed">> = {}
  ): void => {
    if (!known.has(source) || !known.has(target)) return;
    edges.push({ id: `${kind}:${source}->${target}`, kind, source, target, ...extra });
  };

  for (const series of tree.items) {
    const migrations = series.migrations ?? [];
    // Chain edges within a series: each migration from its `parent_id` (D24).
    for (const migration of migrations) {
      if (migration.parent_id) {
        edge("chain", migrationNodeId(migration.parent_id), migrationNodeId(migration.id));
      }
      // Dashed lineage to the migration that superseded this one (D24).
      if (migration.superseded_by_migration_id) {
        edge(
          "lineage",
          migrationNodeId(migration.id),
          migrationNodeId(migration.superseded_by_migration_id),
          {
            dashed: true,
          }
        );
      }
    }
    // Fork edge: the base migration to the series' first migration (D24).
    if (series.base_migration_id) {
      const first = series.tail_migration ?? migrations[0];
      if (first) {
        edge("fork", migrationNodeId(series.base_migration_id), migrationNodeId(first.id));
      }
    }
    // Merge arcs: the head to the merged-into series, and to its migration when set (D24).
    if (series.status === "merged" && series.merged_into_series_id) {
      const head = series.head_migration ?? migrations[migrations.length - 1];
      if (head) {
        edge("merge", migrationNodeId(head.id), seriesNodeId(series.merged_into_series_id));
        if (series.merged_into_migration_id) {
          edge("merge", migrationNodeId(head.id), migrationNodeId(series.merged_into_migration_id));
        }
      }
    }
  }
  // Conflict edges, weighted by severity (D24).
  for (const conflict of tree.conflict_edges ?? []) {
    edge(
      "conflict",
      migrationNodeId(conflict.migration_id),
      migrationNodeId(conflict.blocker_migration_id),
      {
        severity: conflict.severity,
      }
    );
  }
  return { nodes, edges };
}
