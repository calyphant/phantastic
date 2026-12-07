import type { ProjectedSchemaResponse, TableBlueprint } from "#lib/api/index.ts";

// The Schema list's rows and filters (Phase 5 tasks 20 and 23), kept out of the component so the
// rules are plain functions with their own spec.

/** One row of the list, live or projected. */
export interface SchemaRow {
  name: string;
  kind: TableBlueprint["kind"];
  isPartitioned: boolean;
  /** The parent's name when this is a partition (D3). */
  partitionOf: string | null;
  /** Zero or more, approximate; `null` when Postgres has no estimate (D3, C43). */
  estimate: number | null;
  comment: string | null;
  /** The pending migrations that change this table, by label, from the server's `sources` (D5). */
  changedBy: string[];
}

export type KindFilter = "all" | "table" | "view" | "materialized_view" | "partitioned";

export const KIND_FILTERS: readonly KindFilter[] = [
  "all",
  "table",
  "view",
  "materialized_view",
  "partitioned",
];

export function liveRows(tables: readonly TableBlueprint[]): SchemaRow[] {
  return tables.map((t) => ({
    name: t.name,
    kind: t.kind,
    isPartitioned: t.is_partitioned ?? false,
    partitionOf: t.partition_of?.name ?? null,
    estimate: t.row_count_estimate ?? null,
    comment: t.comment ?? null,
    changedBy: [],
  }));
}

/**
 * The projected rows, or `null` when nothing is pending (`pending_projected_state: null`). The
 * projected table does not say whether it is partitioned, so that comes from the live list by
 * name; a table only the projection has is not a partition the live list knows of.
 */
export function projectedRows(
  projected: ProjectedSchemaResponse,
  live: readonly TableBlueprint[]
): SchemaRow[] | null {
  const state = projected.pending_projected_state;
  if (state === null) return null;
  const byName = new Map(live.map((t) => [t.name, t]));
  return state.tables.map((t) => {
    const known = byName.get(t.name);
    const labels = t.sources
      .filter((s) => s.source_type === "migration")
      .map((s) => s.migration_label ?? s.migration_version ?? "");
    return {
      name: t.name,
      kind: t.kind,
      isPartitioned: known?.is_partitioned ?? false,
      partitionOf: known?.partition_of?.name ?? null,
      estimate: t.row_count_estimate,
      comment: t.comment,
      changedBy: [...new Set(labels)],
    };
  });
}

export interface Filters {
  name: string;
  kind: KindFilter;
  showPartitions: boolean;
}

export function filterRows(rows: readonly SchemaRow[], filters: Filters): SchemaRow[] {
  const needle = filters.name.trim().toLowerCase();
  return rows.filter((row) => {
    if (!filters.showPartitions && row.partitionOf !== null) return false;
    if (needle && !row.name.toLowerCase().includes(needle)) return false;
    switch (filters.kind) {
      case "all":
        return true;
      case "partitioned":
        return row.isPartitioned;
      default:
        return row.kind === filters.kind;
    }
  });
}

/** How many partitions the "Show partitions" switch hides. */
export const partitionCount = (rows: readonly SchemaRow[]): number =>
  rows.filter((row) => row.partitionOf !== null).length;
