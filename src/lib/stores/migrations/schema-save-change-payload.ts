import type {
  MigrationAffectedObject,
  SchemaAffectedObject,
  SchemaSqlPreviewResponse,
} from "#lib/api/types.ts";
import type {
  MigrationSaveChangePayload,
  MigrationSaveChangeSource,
  MigrationSaveRefreshTarget,
} from "./save-change-state.svelte";

/**
 * Adapter that turns a `SchemaSqlPreviewResponse` from the schema editor
 * (todo task 25, surface map § 4.5 "Schema editor") into a
 * `MigrationSaveChangePayload` the shared save-change modal understands.
 *
 * The schema API's dry-run response already carries the backend-authored SQL,
 * the affected objects, and the current schema epoch — which is exactly what
 * § 5 says the modal must be fed. This helper is the single seam that maps
 * schema-editor terminology to migration-domain terminology so both sides
 * stay honest about who owns each field.
 *
 * Legacy `save_as_migration` field is not part of `SchemaSqlPreviewResponse`
 * (removed from every in-repo caller during the migration-contract transition
 * per AGENTS.md § "Temporary Migration Shim"). Callers now go through this
 * builder + `MigrationsApi.create` instead of re-invoking the schema API in
 * `apply_mode: "pending"`.
 */
export interface SchemaSaveChangeContext {
  source: MigrationSaveChangeSource;
  workspaceSlug: string;
  connectionId: string;
  tableName?: string | null;
  /** Human title shown in the modal header (e.g. "Alter column"). */
  title: string;
  /** One-line summary shown under the title (e.g. "columns.email → text NOT NULL"). */
  changeSummary: string;
  /** Optional pre-filled migration label the user last typed in the preview. */
  suggestedLabel?: string | null;
  /**
   * Connection's active migration series id. Passed straight through to the
   * modal's series selector (§ 4.4.5). Read-only today — schema editor callers
   * never request a specific series (`allowSeriesSelection: false`).
   */
  activeSeriesId?: string | null;
  /**
   * What the schema editor needs refreshed after a successful create.
   * Every schema-editor caller must invalidate the timeline + pending-change
   * banners + schema epoch; overriding this defeats the point of the shared
   * modal, so it stays fixed here.
   */
  callerRefresh?: readonly MigrationSaveRefreshTarget[];
  /** Free-form metadata the caller wants to receive back in `onSuccess`. */
  callerMetadata?: Record<string, unknown>;
}

const DEFAULT_SCHEMA_EDITOR_REFRESH: readonly MigrationSaveRefreshTarget[] = [
  "timeline",
  "pending_changes",
  "schema",
  "schema_epoch",
];

/**
 * Concatenate the preview's `sql` array into one script. The schema API
 * returns one statement per element; the migrations API stores a single
 * `up_sql` blob — join with a blank line so a hand-read stays legible.
 */
export function joinPreviewSql(sql: readonly string[]): string {
  return sql
    .map((s) => s.replace(/[;\s]+$/g, ""))
    .filter((s) => s.length > 0)
    .map((s) => `${s};`)
    .join("\n\n");
}

/**
 * Map a `SchemaAffectedObject` to the migrations domain's
 * `MigrationAffectedObject`. Field names diverge — `type` vs `kind`,
 * `schema_name` vs `schema` — because the schema editor and migrations
 * domains evolved independently. Translate here rather than sharing the
 * type so neither side has to know about the other.
 */
export function mapAffectedObjects(
  objects: readonly SchemaAffectedObject[]
): MigrationAffectedObject[] {
  return objects.map((o) => ({
    kind: o.type,
    name: o.name,
    schema: o.schema_name || null,
  }));
}

/**
 * Build the payload the schema editor hands to `MigrationSaveChangeModal`.
 * Everything routed through here is backend-authored SQL — the schema API's
 * dry-run produced the SQL, the affected objects, and the schema epoch. The
 * modal never invents any of them (§ 5 rule).
 */
export function buildSchemaSaveChangePayload(
  preview: SchemaSqlPreviewResponse,
  context: SchemaSaveChangeContext
): MigrationSaveChangePayload {
  return {
    source: context.source,
    workspaceSlug: context.workspaceSlug,
    connectionId: context.connectionId,
    tableName: context.tableName ?? null,
    title: context.title,
    changeSummary: context.changeSummary,
    generatedSql: joinPreviewSql(preview.sql),
    generatedDownSql: null,
    suggestedLabel: context.suggestedLabel ?? preview.migration_label ?? null,
    generatedBy: "diff",
    affectedObjects: mapAffectedObjects(preview.affected_objects),
    schemaEpoch: preview.current_schema_epoch ?? null,
    schemaChecksum: null,
    activeSeriesId: context.activeSeriesId ?? null,
    requestedSeriesId: null,
    allowSeriesSelection: false,
    requiresSimulation: false,
    callerRefresh: [...(context.callerRefresh ?? DEFAULT_SCHEMA_EDITOR_REFRESH)],
    callerMetadata: context.callerMetadata ?? {},
  };
}
