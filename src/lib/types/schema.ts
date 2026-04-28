// src/lib/types/schema.ts
// ── Schema — Shared ───────────────────────────────────────────────────────────

export type TableKind = "table" | "view" | "materialized_view";

export type ConstraintAction =
  | "NO ACTION"
  | "RESTRICT"
  | "CASCADE"
  | "SET NULL"
  | "SET DEFAULT";

export type CheckOperator =
  | ">"
  | "<"
  | ">="
  | "<="
  | "="
  | "!="
  | "IS NOT NULL"
  | "IS NULL";

export type SmartDefault =
  | "auto_uuid"
  | "auto_uuidv7"
  | "current_timestamp"
  | "now"
  | "current_date"
  | "true"
  | "false"
  | "empty_object"
  | "empty_array"
  | "zero"
  | "one";

export type IndexMethod =
  | "btree"
  | "hash"
  | "gin"
  | "gist"
  | "brin"
  | "spgist"
  | "hnsw"
  | "ivfflat";

export type DiffJobStatus =
  | "PENDING"
  | "PROCESSING"
  | "COMPLETED"
  | "TIMEOUT"
  | "FAILED";

// ── Column Types catalogue (static, no connection needed) ─────────────────────

export interface VectorDimensionPresets {
  openai_small?: number;
  openai_large?: number;
  [preset: string]: number | undefined;
}

export interface ColumnTypeEntry {
  type: string; // e.g. "VECTOR", "UUID", "JSONB"
  name: string;
  requires_extension: string | null;
  smart_defaults: SmartDefault[];
  vector_dimension_presets?: VectorDimensionPresets;
  vector_dimensions_min?: number;
  vector_dimensions_max?: number;
}

export interface ColumnTypesResponse {
  column_types: ColumnTypeEntry[];
}

// ── Index Methods catalogue (static) ─────────────────────────────────────────

export interface IndexMethodEntry {
  method: IndexMethod;
  requires_extension: string | null;
  description: string;
  with_options: string[]; // e.g. ["vector_m", "vector_ef_construction"]
}

export interface IndexMethodsResponse {
  index_methods: IndexMethodEntry[];
}

// ── Schema read types ─────────────────────────────────────────────────────────

export interface TableSummary {
  name: string;
  schema: string;
  kind: TableKind;
  column_count: number;
  row_count_estimate: number;
}

/**
 * version_hash is used for optimistic UI — send it back on PATCH/POST.
 * Backend returns 409 SCHEMA_CONFLICT if it mismatches.
 */
export interface SchemaTableListResponse {
  tables: TableSummary[];
  total: number;
  version_hash?: string;
}

// Full snapshot — returned by GET /schema/{connection_id}
export interface SchemaSnapshot {
  tables: TableSummary[];
  enums: EnumEntry[];
  sequences: unknown[];
  extensions: string[];
  pg_version: string;
  schema_name: string;
}

// ── DDL response types ────────────────────────────────────────────────────────

/**
 * Returned by all DDL write operations.
 * When requires_confirmation=true, show the SQL, then re-submit with
 * confirmed=true + confirm_token (15-min TTL).
 */
export interface SqlPreviewResponse {
  sql: string[];
  dry_run: boolean;
  error: string | null;
  requires_confirmation: boolean;
  confirm_token: string | null; // 32-char token, consumed on use
  message: string;
  extensions_required: string[];
}

// ── Column definition ─────────────────────────────────────────────────────────

export interface CheckConstraintInput {
  operator: CheckOperator;
  value?: number | string; // omit for IS NULL / IS NOT NULL
}

export interface ColumnDefinition {
  name: string;
  data_type: string;
  nullable?: boolean;
  default?: SmartDefault | string | null;
  primary_key?: boolean;
  unique?: boolean;
  check?: CheckConstraintInput | null;
  references?: {
    table: string;
    column: string;
    on_delete?: ConstraintAction;
    on_update?: ConstraintAction;
  } | null;
  comment?: string | null;
  vector_dimensions?: number | null;
}

// ── Table DDL ─────────────────────────────────────────────────────────────────

export interface CreateTableRequest {
  table_name: string;
  schema_name: string;
  columns: ColumnDefinition[];
  composite_pk: string[];
  if_not_exists: boolean;
  dry_run: boolean;
}

export interface RenameTableRequest {
  new_name: string;
  schema_name: string;
  dry_run: boolean;
}

/** Two-phase delete — Phase 1 sets confirmed=false to preview, Phase 2 executes */
export interface DeleteTableParams {
  schema_name: string;
  cascade: boolean;
  dry_run: boolean;
  confirmed: boolean;
  confirm_token?: string;
}

// ── Column DDL ────────────────────────────────────────────────────────────────

export interface AddColumnRequest {
  table_name: string;
  schema_name: string;
  column: ColumnDefinition;
  dry_run: boolean;
}

export interface AlterColumnRequest {
  table_name: string;
  column_name: string;
  schema_name: string;
  new_name?: string | null;
  new_type?: string | null;
  set_nullable?: boolean | null;
  set_default?: string | null;
  drop_default?: boolean;
  dry_run: boolean;
}

export interface DropColumnRequest {
  table_name: string;
  column_name: string;
  schema_name: string;
  cascade: boolean;
  dry_run: boolean;
  confirmed: boolean;
  confirm_token?: string | null;
}

// ── Index DDL ─────────────────────────────────────────────────────────────────

export interface IndexDefinition {
  name: string;
  columns: string[];
  unique: boolean;
  method: IndexMethod;
  predicate?: string | null;
  concurrently?: boolean;
  vector_m?: number; // HNSW
  vector_ef_construction?: number; // HNSW
}

export interface CreateIndexRequest {
  table_name: string;
  schema_name: string;
  index: IndexDefinition;
  dry_run: boolean;
  /** When true, returns immediately — build runs in Celery. WS event `index_created` fires on completion */
  concurrently: boolean;
}

// ── Constraint DDL ────────────────────────────────────────────────────────────

export interface CreateFkRequest {
  table: string;
  name: string;
  columns: string[];
  ref_table: string;
  ref_columns: string[];
  on_delete: ConstraintAction;
  on_update: ConstraintAction;
  schema_name: string;
  ref_schema?: string | null;
  dry_run: boolean;
}

export interface CreateCheckConstraintRequest {
  table: string;
  name: string;
  column_name: string;
  constraint: CheckConstraintInput;
  schema_name: string;
  dry_run: boolean;
}

export interface CreateUniqueConstraintRequest {
  table: string;
  name: string;
  columns: string[];
  schema_name: string;
  dry_run: boolean;
}

export interface DropConstraintRequest {
  table: string;
  schema_name: string;
  cascade: boolean;
  dry_run: boolean;
  confirmed: boolean;
  confirm_token?: string | null;
}

// ── Enum DDL ──────────────────────────────────────────────────────────────────

export interface EnumEntry {
  name: string;
  schema: string;
  values: string[];
}

export interface EnumsListResponse {
  enums: EnumEntry[];
  total: number;
}

export interface CreateEnumRequest {
  name: string;
  values: string[];
  schema_name: string;
  dry_run: boolean;
}

export interface AddEnumValueRequest {
  value: string;
  after?: string | null;
  before?: string | null;
  schema_name: string;
  dry_run: boolean;
}

export interface RenameEnumValueRequest {
  old_value: string;
  new_value: string;
  schema_name: string;
  dry_run: boolean;
}

// ── Comments ──────────────────────────────────────────────────────────────────

export interface SetCommentRequest {
  comment: string | null; // null to clear
  schema_name: string;
  dry_run: boolean;
}

// ── Diff ──────────────────────────────────────────────────────────────────────

export interface DiffEntry {
  kind: string; // e.g. "column_added", "table_dropped"
  object_type: "column" | "table" | "index" | "constraint" | "enum";
  object_name: string;
  table_name: string | null;
  detail: string | null;
  is_destructive: boolean;
  sql: string;
}

export interface DiffJobResponse {
  job_id: string;
  status: DiffJobStatus;
  result: DiffEntry[] | null;
  error: string | null;
}

export interface LiveDiffRequest {
  target_connection_id: string;
  source_label?: string;
  target_label?: string;
  schema_name: string;
}

export interface AsyncDiffRequest {
  source_connection_id: string;
  target_connection_id: string;
  schema_name: string;
}

export interface DiffAgainstSqlRequest {
  schema_sql: string;
  live_label?: string;
  sql_label?: string;
  schema_name: string;
}

// ── Schema Export ─────────────────────────────────────────────────────────────

/** Use response.blob() for download; do NOT call response.json() */
export interface SchemaExportHeaders {
  "X-Export-Database": string;
  "X-Export-Stats-Tables": string;
  "X-Export-Stats-Views": string;
  "X-Export-Stats-MatViews": string;
  "X-Export-Stats-Enums": string;
}

export interface TableExportResponse {
  table: string;
  schema: string;
  kind: TableKind;
  row_count_estimate: number;
  sql: string;
  columns: ColumnDefinition[];
  primary_key: string[];
  indexes: unknown[];
  foreign_keys: unknown[];
  check_constraints: unknown[];
  unique_constraints: unknown[];
}

// ── Snapshot & Auto-migrate ───────────────────────────────────────────────────

export interface SchemaSnapshotResponse {
  snapshot_id: string;
  captured_at: string;
  table_count: number;
  /**
   * When false, snapshot was NOT stored (Redis unavailable).
   * Never block the editor — skip auto-migrate workflow silently.
   */
  redis_available: boolean;
}

export interface AutoMigrateRequest {
  snapshot_id: string;
  label: string;
  schema_name: string;
}

export interface AutoMigrateResponse {
  created: boolean;
  migration_id?: string;
  version?: string;
  label?: string;
  up_sql?: string;
  down_sql?: string | null;
  changes?: DiffEntry[];
  message: string;
}

export interface HistoryDiffRequest {
  from_order_index?: number | null; // prefer over version strings
  to_order_index?: number | null;
  from_version?: string | null;
  to_version?: string | null;
  semantic: boolean;
  scratch_url?: string | null; // required if semantic=true
}
