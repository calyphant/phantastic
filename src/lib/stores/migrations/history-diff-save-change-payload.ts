import type {
  MigrationAffectedObject,
  SchemaDiffChange,
  SchemaHistoryDiffResponse,
} from "$lib/api/types";
import type {
  MigrationSaveChangePayload,
  MigrationSaveRefreshTarget,
} from "./save-change-state.svelte";

/**
 * Adapter that turns a `SchemaHistoryDiffResponse` from the schema
 * history-diff page (todo task 28, surface map § 4.5 "Schema history diff")
 * into a `MigrationSaveChangePayload` the shared save-change modal understands.
 *
 * The diff API already produces backend-authored `up_sql`, `down_sql`, and a
 * typed `changes[]` list — exactly what § 5 says the modal must be fed.
 * `generated_by` is fixed at `"diff"` because the SQL was assembled by the
 * backend by replaying migrations between two order-index points, not typed
 * by a user (surface map § 4.5, "generated_by: diff"). `allowSeriesSelection`
 * is `false` — the create route does not accept `series_id` today.
 *
 * Down SQL comes straight from the diff response so a rollback still holds:
 * unlike the schema-editor path (which is stateless per-migration), the
 * history diff is a range replay and its symmetric roll-back is part of the
 * same response.
 */
export interface HistoryDiffSaveChangeContext {
  workspaceSlug: string;
  connectionId: string;
  /** Optional pre-filled label the user last typed. */
  suggestedLabel?: string | null;
  /** Active migration series for the modal's read-only series display. */
  activeSeriesId?: string | null;
  /** Refresh targets to fire after 201; defaults to `["timeline"]` per § 4.5. */
  callerRefresh?: readonly MigrationSaveRefreshTarget[];
  callerMetadata?: Record<string, unknown>;
}

const DEFAULT_HISTORY_DIFF_REFRESH: readonly MigrationSaveRefreshTarget[] = [
  "timeline",
];

/**
 * Build the modal-friendly name for one diff change. Non-table objects
 * (columns, indexes, constraints, …) prepend their `table_name` so the row
 * reads as `users.email` rather than a bare `email` — the SchemaDiffChange
 * shape splits table and object across two fields, but the migration domain
 * wants a single flattened `name` on `MigrationAffectedObject`.
 */
export function formatDiffObjectName(change: SchemaDiffChange): string {
  if (change.table_name && change.object_type !== "table") {
    return `${change.table_name}.${change.object_name}`;
  }
  return change.object_name;
}

/**
 * Map the diff's typed change list onto the migrations domain's affected-
 * object list. `schema` is null because `SchemaDiffChange` carries no schema
 * qualifier today — schema-scoped diffs would need a new field on the diff
 * response first, and pretending we know it here would misrepresent the source.
 */
export function mapHistoryDiffAffectedObjects(
  changes: readonly SchemaDiffChange[],
): MigrationAffectedObject[] {
  return changes.map((c) => ({
    kind: c.object_type,
    name: formatDiffObjectName(c),
    schema: null,
  }));
}

/**
 * Build a one-line summary for the modal header. Prefers the backend's own
 * `summary` string when present, otherwise composes `<n> changes · vX → vY`.
 */
export function historyDiffChangeSummary(diff: SchemaHistoryDiffResponse): string {
  if (diff.summary && diff.summary.trim().length > 0) return diff.summary;
  const from = diff.from_version ?? "start";
  const to = diff.to_version ?? "head";
  const n = diff.changes.length;
  return `${n} change${n === 1 ? "" : "s"} · ${from} → ${to}`;
}

/**
 * Build the payload the history-diff page hands to `MigrationSaveChangeModal`.
 * SQL, down SQL, and affected objects all come straight from the diff
 * response — the modal never invents any of them (§ 5 rule).
 */
export function buildHistoryDiffSaveChangePayload(
  diff: SchemaHistoryDiffResponse,
  context: HistoryDiffSaveChangeContext,
): MigrationSaveChangePayload {
  return {
    source: "history_diff",
    workspaceSlug: context.workspaceSlug,
    connectionId: context.connectionId,
    tableName: null,
    title: "Create migration from history diff",
    changeSummary: historyDiffChangeSummary(diff),
    generatedSql: diff.up_sql,
    generatedDownSql: diff.down_sql ?? null,
    suggestedLabel: context.suggestedLabel ?? null,
    generatedBy: "diff",
    affectedObjects: mapHistoryDiffAffectedObjects(diff.changes),
    schemaEpoch: null,
    schemaChecksum: null,
    activeSeriesId: context.activeSeriesId ?? null,
    requestedSeriesId: null,
    allowSeriesSelection: false,
    requiresSimulation: false,
    callerRefresh: [...(context.callerRefresh ?? DEFAULT_HISTORY_DIFF_REFRESH)],
    callerMetadata: context.callerMetadata ?? {},
  };
}
