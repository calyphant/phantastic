import type { ColumnInfo, ProjectedTableResponse } from "#lib/api/index.ts";

type ProjectedColumn = NonNullable<
  ProjectedTableResponse["pending_projected_state"]
>["tables"][number]["columns"][number];

// Live against projected on the Definition tab (Phase 5 task 37, D24). What changed is read from
// the server's `sources` on each projected column, never from a diff of the two lists made here:
// a column is marked only when a pending migration says it touched it.

export interface ColumnLine {
  name: string;
  type: string;
  nullable: boolean;
  /** The pending migrations that touch this column, by label (else version); empty when none. */
  changedBy: string[];
}

export type ProjectedView =
  /** Nothing is pending: `pending_projected_state` is `null`. */
  | { kind: "nothing"; live: ColumnLine[] }
  /** Migrations are pending, and the projected state holds no table by this name. */
  | { kind: "absent"; live: ColumnLine[] }
  | { kind: "pending"; live: ColumnLine[]; projected: ColumnLine[] };

const liveLine = (c: ColumnInfo): ColumnLine => ({
  name: c.name,
  type: c.data_type,
  nullable: c.nullable,
  changedBy: [],
});

const projectedLine = (c: ProjectedColumn): ColumnLine => ({
  name: c.name,
  type: c.data_type,
  nullable: c.nullable,
  changedBy: [
    ...new Set(
      c.sources
        .filter((s) => s.source_type === "migration")
        .map((s) => s.migration_label ?? s.migration_version ?? "")
        .filter((label) => label !== "")
    ),
  ],
});

export function projectedView(
  response: ProjectedTableResponse,
  schema: string,
  table: string
): ProjectedView {
  const live = (response.live_state.columns ?? []).map(liveLine);
  const state = response.pending_projected_state;
  if (state === null) return { kind: "nothing", live };
  const match = state.tables.find((t) => t.schema_name === schema && t.name === table);
  if (!match) return { kind: "absent", live };
  return { kind: "pending", live, projected: match.columns.map(projectedLine) };
}
