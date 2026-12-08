import type { MigrationResponse } from "#lib/api/index.ts";
import { originOf, type Origin } from "#lib/domain/migrations/vocab.ts";

// The timeline's local filters (Phase 6 D4, D5). They hide rows and never reorder them: the
// server's order is the order of execution, and a filter that moved a row would lie about it.
// The domain doc asks for these facets to be filtered locally; only `table_name` goes to the
// server, because a table's migrations are found from `affected_objects`, which a row may lack.

export type ScopeFilter = "active" | "all";
export type StatusFilter = "all" | "pending" | "applied" | "failed" | "other";
export type OriginFilter = Origin | "all";

export interface TimelineFilters {
  scope: ScopeFilter;
  status: StatusFilter;
  origin: OriginFilter;
}

export const DEFAULT_FILTERS: TimelineFilters = { scope: "active", status: "all", origin: "all" };

type Row = Pick<
  MigrationResponse,
  "execution_status" | "is_active_series" | "generated_by" | "rolled_back_at"
>;

/** A row with no series facet predates branches, so it belongs to the active line. */
const onActiveBranch = (row: Row) => row.is_active_series !== false;

export function statusBucket(row: Row): Exclude<StatusFilter, "all"> {
  switch (row.execution_status) {
    case "pending":
    case "applied":
    case "failed":
      return row.execution_status;
    default:
      return "other";
  }
}

export function matches(row: Row, filters: TimelineFilters): boolean {
  if (filters.scope === "active" && !onActiveBranch(row)) return false;
  if (filters.status !== "all" && statusBucket(row) !== filters.status) return false;
  if (filters.origin !== "all" && originOf(row.generated_by) !== filters.origin) return false;
  return true;
}

export const isFiltered = (filters: TimelineFilters) =>
  filters.scope !== DEFAULT_FILTERS.scope ||
  filters.status !== DEFAULT_FILTERS.status ||
  filters.origin !== DEFAULT_FILTERS.origin;

/** The rows shown, in the order given, and how many loaded rows the filters hide. */
export function filterRows<T extends Row>(
  rows: readonly T[],
  filters: TimelineFilters
): { shown: T[]; hidden: number } {
  const shown = rows.filter((row) => matches(row, filters));
  return { shown, hidden: rows.length - shown.length };
}

/**
 * Where "Database is here" goes among the shown rows: after the index returned, `-1` for above
 * the first row, `null` when it cannot be placed yet. It follows the last applied, not rolled-back
 * row of the active branch. When that row is the last one loaded and more pages remain, the
 * database may be further on, so the marker waits for the next page instead of guessing.
 */
export function databaseHere(rows: readonly Row[], hasMore: boolean): number | null {
  if (rows.length === 0) return null;
  let last = -1;
  rows.forEach((row, index) => {
    if (row.execution_status === "applied" && !row.rolled_back_at && onActiveBranch(row)) {
      last = index;
    }
  });
  if (last === rows.length - 1 && hasMore) return null;
  return last;
}
