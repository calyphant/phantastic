import type { MigrationApplyLeaseState } from "#lib/api/types.ts";

/**
 * A schema-change answer from the API: the visual migration contract that save, apply, promote and
 * extension changes all return (migrations.md, schema-editor.md, extensions.md). The routes differ
 * in which fields they carry, so the wire value is kept as a record and read through
 * `normalizeSchemaChangeResponse`, which is the one place that knows the field names (A10).
 */
export type VisualMigrationContractResponse = Record<string, unknown>;

/** A pending migration summary from `pending_schema_changes`, read field by field by its readers. */
export type PendingSchemaChange = Record<string, unknown> & {
  affected_objects?: Array<Record<string, unknown>>;
};

export interface CanonicalSchemaEpochs {
  schema_epoch: unknown;
  current_schema_epoch: unknown;
  client_schema_epoch: unknown;
  current_table_epoch: unknown;
  client_table_epoch: unknown;
  stale_scope: unknown;
  object_schema_epochs: unknown[];
  changed_columns: string[];
  changed_objects: unknown[];
  schema_epoch_metadata: Record<string, unknown> | null;
}

export interface CanonicalSchemaChangeResult {
  status: string | null;
  code: string | null;
  message: string | null;
  error: string | null;
  migration_id: string | null;
  migration_version: string | null;
  migration_label: string | null;
  parent_id: string | null;
  series_id: string | null;
  pending_predecessor_count: number | null;
  apply_mode: string | null;
  risk_level: string | null;
  risk_reasons: string[];
  requires_confirmation: boolean | null;
  applied: boolean | null;
  advisory_only: boolean | null;
  advisory_conflict_explanation: string | null;
  sql: string[];
  affected_objects: unknown[];
  conflicts: unknown[];
  warnings: string[];
  next_actions: unknown[];
  apply_lease_state: MigrationApplyLeaseState | null;
  extensions_required: string[];
  required_schema_changes: unknown[];
  optional_schema_changes: unknown[];
  parser_fallback_objects: unknown[];
  epochs: CanonicalSchemaEpochs;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function bool(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function strings(value: unknown): string[] {
  if (typeof value === "string") return value.length > 0 ? [value] : [];
  return list(value).filter((item): item is string => typeof item === "string" && item.length > 0);
}

/**
 * Reads a schema-change answer into one shape. A missing or malformed field becomes an empty value,
 * never a guess: the panel shows what the API said, and `hasRenderableSchemaChangeState` tells it
 * whether the API said anything at all.
 */
export function normalizeSchemaChangeResponse(
  response: VisualMigrationContractResponse | null | undefined
): CanonicalSchemaChangeResult {
  const raw = isRecord(response) ? response : {};
  const sql = raw.sql ?? raw.statements;
  const count = raw.pending_predecessor_count;

  return {
    status: text(raw.status),
    code: text(raw.code),
    message: text(raw.message),
    error: text(raw.error),
    migration_id: text(raw.migration_id),
    migration_version: text(raw.migration_version) ?? text(raw.version),
    migration_label: text(raw.migration_label) ?? text(raw.label),
    parent_id: text(raw.parent_id),
    series_id: text(raw.series_id),
    pending_predecessor_count: typeof count === "number" && Number.isFinite(count) ? count : null,
    apply_mode: text(raw.apply_mode),
    risk_level: text(raw.risk_level),
    risk_reasons: strings(raw.risk_reasons),
    requires_confirmation: bool(raw.requires_confirmation),
    applied: bool(raw.applied),
    advisory_only: bool(raw.advisory_only),
    advisory_conflict_explanation: text(raw.advisory_conflict_explanation),
    sql: strings(sql),
    affected_objects: list(raw.affected_objects),
    conflicts: list(raw.conflicts),
    warnings: strings(raw.warnings),
    next_actions: list(raw.next_actions),
    apply_lease_state: isRecord(raw.apply_lease_state)
      ? (raw.apply_lease_state as MigrationApplyLeaseState)
      : null,
    extensions_required: strings(raw.extensions_required),
    required_schema_changes: list(raw.required_schema_changes),
    optional_schema_changes: list(raw.optional_schema_changes),
    parser_fallback_objects: list(raw.parser_fallback_objects),
    epochs: {
      schema_epoch: raw.schema_epoch ?? null,
      current_schema_epoch: raw.current_schema_epoch ?? null,
      client_schema_epoch: raw.client_schema_epoch ?? null,
      current_table_epoch: raw.current_table_epoch ?? null,
      client_table_epoch: raw.client_table_epoch ?? null,
      stale_scope: raw.stale_scope ?? null,
      object_schema_epochs: list(raw.object_schema_epochs),
      changed_columns: strings(raw.changed_columns),
      changed_objects: list(raw.changed_objects),
      schema_epoch_metadata: isRecord(raw.schema_epoch_metadata) ? raw.schema_epoch_metadata : null,
    },
  };
}

/**
 * True when the answer asks a person to decide before anything is applied. The backend sets
 * `requires_confirmation` or a review status; the client never infers it from risk (C1).
 */
export function isReviewRequiredSchemaChange(
  response: VisualMigrationContractResponse | null | undefined
): boolean {
  const state = normalizeSchemaChangeResponse(response);
  return (
    state.requires_confirmation === true ||
    state.status === "needs-review" ||
    state.status === "schema_changes_required"
  );
}

/** True when there is something worth drawing: a status, a message or any list the API filled. */
export function hasRenderableSchemaChangeState(
  response: VisualMigrationContractResponse | null | undefined
): boolean {
  const state = normalizeSchemaChangeResponse(response);
  return (
    state.status !== null ||
    state.code !== null ||
    state.message !== null ||
    state.error !== null ||
    state.sql.length > 0 ||
    state.affected_objects.length > 0 ||
    state.conflicts.length > 0 ||
    state.warnings.length > 0 ||
    state.next_actions.length > 0 ||
    state.required_schema_changes.length > 0 ||
    state.optional_schema_changes.length > 0
  );
}
