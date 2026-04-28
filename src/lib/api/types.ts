/**
 * src/lib/api/types.ts
 *
 * THE CONTRACT. Every shape the API speaks is defined here.
 * No type lives anywhere else. No component, state, or route imports
 * a shape from anywhere but this file.
 *
 * Organised in the same order as the API reference (§1–§20).
 * If you need to understand a field, the JSDoc here is the answer —
 * you should not need to open the API reference again.
 */

// ─── §0 Shared primitives ────────────────────────────────────────────────────

/** ISO 8601 datetime string with timezone offset, as returned by the API. */
export type ISODateString = string;

// ─── §1 Auth ──────────────────────────────────────────────────────────────────

export type TokenPair = {
  access_token: string;
  refresh_token: string;
  token_type: "bearer";
};

/**
 * Claims decoded from the access JWT client-side.
 * workspace_id is null when the user has no workspace context yet
 * (e.g. immediately after register before workspace is created).
 */
export type AccessTokenClaims = {
  sub: string;
  email: string;
  tier: UserTier;
  workspace_id: string | null;
  is_superadmin: boolean;
  type: "access";
  exp: number;
  iat: number;
};

export type LoginParams = { email: string; password: string };
export type RegisterParams = { email: string; password: string; full_name?: string };
export type RefreshParams = { refresh_token: string; workspace_id?: string };
export type ForgotPasswordParams = { email: string };
export type ResetPasswordParams = { token: string; new_password: string };
export type RegisterResponse = { message: string; requires_verification: boolean };
export type VerifyEmailParams = { token: string };
export type ResendVerificationParams = { email: string };
export type PendingVerificationDetail = { message: string; requires_verification: boolean };

// ─── §2 Users ─────────────────────────────────────────────────────────────────

export type UserTier = "explorer" | "builder" | "team" | "mega_team" | "enterprise";

export type UserProfile = {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  tier: UserTier;
  is_verified: boolean;
  created_at: ISODateString;
};

export type UpdateProfileParams = { full_name?: string; avatar_url?: string };

export type UserPreferences = {
  theme: "light" | "dark" | "system";
  default_schema: string;
  query_limit: number;
  auto_save_queries: boolean;
  show_row_counts: boolean;
  notifications: {
    email: boolean;
    in_app: boolean;
    security_alerts: boolean;
    team_activity: boolean;
    schema_migrations: boolean;
    backup_alerts: boolean;
    billing_alerts: boolean;
    platform_updates: boolean;
  };
};

/** Deep-merge: only the keys you want to change. */
export type UpdatePreferencesParams = { updates: Partial<UserPreferences> };

export type ApiKey = {
  id: string;
  name: string;
  /** Masked preview shown after creation, e.g. "caly_abcd1234...". Never the raw key. */
  preview: string;
  last_used_at: ISODateString | null;
  expires_at: ISODateString | null;
  created_at: ISODateString;
};

/**
 * Only returned on POST /users/me/api-keys.
 * `key` is the raw secret — shown ONCE. Display immediately and warn user to save it.
 */
export type CreatedApiKey = ApiKey & {
  key: string;
  warning: string;
};

export type ApiKeysResponse = { api_keys: ApiKey[] };
export type CreateApiKeyParams = { name: string; expires_at?: ISODateString | null };

// ─── §3 Teams & Workspaces ────────────────────────────────────────────────────

export type WorkspaceRole = "owner" | "admin" | "editor" | "viewer";

export type WorkspaceSummary = {
  id: string;
  name: string;
  slug: string;
  subdomain: string | null;
  billing_tier: UserTier;
  role: WorkspaceRole;
  created_at: ISODateString;
};

export type WorkspacesResponse = { workspaces: WorkspaceSummary[] };
export type CreateWorkspaceParams = { name: string };

export type WorkspaceMember = {
  user_id: string;
  role: WorkspaceRole;
  joined_at: ISODateString;
};

export type WorkspaceMembersResponse = { members: WorkspaceMember[] };

export type InviteMemberParams = { email: string; role: WorkspaceRole };

export type InviteResponse = {
  token: string;
  email: string;
  expires_at: ISODateString;
};

export type AcceptInviteResponse = { workspace_id: string; role: WorkspaceRole };

export type ShareLink = {
  id: string;
  token: string;
  label: string;
  share_url: string;
  role: "viewer";
  expires_at: ISODateString | null;
  max_uses: number | null;
  use_count: number;
  created_at: ISODateString;
};

export type CreateShareLinkParams = {
  label: string;
  /** 1–365. Omit for no expiry. */
  expires_in_days?: number;
  max_uses?: number;
};

// ─── §4 Connections ───────────────────────────────────────────────────────────

export type CloudProvider =
  | "neon"
  | "supabase"
  | "railway"
  | "render"
  | "aws_rds"
  | "google_cloud_sql"
  | "azure"
  | "local"
  | "unknown";

/**
 * active    — reachable and responding
 * sleeping  — cloud DB paused (Neon, Supabase free tier) — heartbeat to wake
 * unreachable — DNS/network failure
 * degraded  — connected but slow or partial
 */
export type ConnectionStatus = "active" | "sleeping" | "unreachable" | "degraded";

export type ConnectionPrivileges = {
  /**
   * When true: hide all write UI (Add Column, Insert Row, Run DDL, etc).
   * All write routes return 403 READ_ONLY_CONNECTION.
   */
  is_read_only: boolean;
  can_create_schema: boolean;
  can_manage_extensions: boolean;
  can_read_stats: boolean;
  current_role: string;
  missing_roles: string[];
  privilege_warnings: string[];
};

export type ConnectionCapabilities = {
  has_pgvector: boolean;
  has_postgis: boolean;
  extensions: string[];
  privileges: ConnectionPrivileges;
};

export type ConnectionResponse = {
  id: string;
  workspace_id: string;
  name: string;
  slug: string;
  host: string;
  port: number;
  database: string;
  pg_version: string;
  cloud_provider: CloudProvider;
  status: ConnectionStatus;
  last_connected_at: ISODateString | null;
  /** Paid feature. Returns 403 if enabled on free tier. */
  keep_alive_enabled: boolean;
  keep_alive_interval_seconds: number;
  capabilities: ConnectionCapabilities;
  created_at: ISODateString;
};

export type ConnectionTestResponse = {
  /**
   * true = DB reachable. false = not reachable.
   * IMPORTANT: HTTP 200 does NOT mean success. Always check this field.
   * `error` string carries the connectivity reason when false.
   */
  success: boolean;
  host: string;
  port: number;
  database: string;
  pg_version: string;
  pg_version_num: number;
  cloud_provider: CloudProvider;
  capabilities: ConnectionCapabilities;
  /** true when the DB was sleeping and we woke it up to test */
  was_sleeping: boolean;
  error: string | null;
};

export type ConnectionTestParams = { url: string };

export type CreateConnectionParams = {
  url: string;
  name: string;
  keep_alive_enabled?: boolean;
  keep_alive_interval_seconds?: number;
};

export type UpdateConnectionParams = {
  name?: string;
  keep_alive_enabled?: boolean;
  keep_alive_interval_seconds?: number;
};

export type ConnectionsListResponse = {
  items: ConnectionResponse[];
  total: number;
  limit: number;
  offset: number;
};

export type PingResponse = { success: boolean; message: string };

/**
 * Fire-and-forget. Returns 202 immediately; actual ping runs in background.
 * Call every ~4 minutes while tab is visible to keep cloud DBs (Neon, Supabase) awake.
 */
export type HeartbeatResponse = { status: "acknowledged" };

// ─── §5–6 Schema ─────────────────────────────────────────────────────────────

export type TableKind = "table" | "view" | "materialized_view";

export type SchemaTableSummary = {
  name: string;
  schema: string;
  kind: TableKind;
  row_count_estimate: number | null;
  comment: string | null;
};

export type SchemaTableListResponse = { tables: SchemaTableSummary[]; total: number };

export type SchemaTableDetailColumn = {
  name: string;
  data_type: string;
  nullable: boolean;
  default: string | null;
  is_primary_key: boolean;
  is_array: boolean;
  element_type: string | null;
  comment: string | null;
};

export type SchemaTableDetail = {
  name: string;
  schema: string;
  kind: TableKind;
  row_count_estimate: number | null;
  comment: string | null;
  columns: SchemaTableDetailColumn[];
  primary_key: string[];
  indexes: Array<{
    name: string;
    columns: string[];
    unique: boolean;
    partial: boolean;
    predicate: string | null;
    method: string;
  }>;
  foreign_keys: Array<{
    name: string;
    columns: string[];
    ref_table: string;
    ref_columns: string[];
    on_delete: string;
    on_update: string;
  }>;
  check_constraints: Array<{ name: string; expression: string }>;
  unique_constraints: Array<{ name: string; columns: string[] }>;
  view_definition: string | null;
};

export type CheckOperator = ">" | "<" | ">=" | "<=" | "=" | "!=" | "IS NOT NULL" | "IS NULL";

export type CheckConstraintDef = {
  operator: CheckOperator;
  /** Omit for IS NULL / IS NOT NULL operators. */
  value?: number | string;
};

export type ForeignKeyAction = "NO ACTION" | "RESTRICT" | "CASCADE" | "SET NULL" | "SET DEFAULT";

export type ColumnDefinition = {
  name: string;
  data_type: string;
  nullable?: boolean;
  /**
   * Smart default aliases: auto_uuid, auto_uuidv7, current_timestamp, now,
   * current_date, true, false, empty_object, empty_array, zero, one
   */
  default?: string | null;
  primary_key?: boolean;
  unique?: boolean;
  check?: CheckConstraintDef | null;
  references?: {
    table: string;
    column: string;
    on_delete?: ForeignKeyAction;
    on_update?: ForeignKeyAction;
  } | null;
  comment?: string | null;
  vector_dimensions?: number | null;
};

/**
 * Returned by all DDL endpoints.
 *
 * Two-phase destructive operations (DROP TABLE, DROP COLUMN, DROP INDEX,
 * DROP CONSTRAINT, DROP ENUM):
 *   Phase 1: requires_confirmation=true, confirm_token is a 32-char token (15-min TTL)
 *   Phase 2: caller sends confirmed=true + confirm_token back
 *
 * extensions_required: non-empty means the operation needs an extension that
 * isn't installed. Show an install prompt before allowing the DDL.
 */
export type SqlPreviewResponse = {
  sql: string[];
  dry_run: boolean;
  error: string | null;
  requires_confirmation: boolean;
  confirm_token: string | null;
  message: string;
  extensions_required: string[];
};

export type CreateTableParams = {
  table_name: string;
  schema_name?: string;
  columns: ColumnDefinition[];
  composite_pk?: string[];
  if_not_exists?: boolean;
  dry_run?: boolean;
};

export type AddColumnParams = {
  table_name: string;
  schema_name?: string;
  column: ColumnDefinition;
  dry_run?: boolean;
};

export type AlterColumnParams = {
  table_name: string;
  column_name: string;
  schema_name?: string;
  new_name?: string | null;
  new_type?: string | null;
  set_nullable?: boolean | null;
  set_default?: string | null;
  drop_default?: boolean;
  dry_run?: boolean;
};

export type DropColumnParams = {
  table_name: string;
  column_name: string;
  schema_name?: string;
  cascade?: boolean;
  dry_run?: boolean;
  confirmed?: boolean;
  confirm_token?: string | null;
};

export type AddForeignKeyParams = {
  table: string;
  name: string;
  columns: string[];
  ref_table: string;
  ref_columns: string[];
  on_delete?: ForeignKeyAction;
  on_update?: ForeignKeyAction;
  schema_name?: string;
  ref_schema?: string | null;
  dry_run?: boolean;
};

export type AddCheckConstraintParams = {
  table: string;
  name: string;
  column_name: string;
  constraint: CheckConstraintDef;
  schema_name?: string;
  dry_run?: boolean;
};

export type AddUniqueConstraintParams = {
  table: string;
  name: string;
  columns: string[];
  schema_name?: string;
  dry_run?: boolean;
};

export type DropConstraintParams = {
  table: string;
  schema_name?: string;
  cascade?: boolean;
  dry_run?: boolean;
  confirmed?: boolean;
  confirm_token?: string | null;
};

export type IndexDefinition = {
  name: string;
  columns: string[];
  unique?: boolean;
  method?: string;
  predicate?: string | null;
  concurrently?: boolean;
  vector_m?: number;
  vector_ef_construction?: number;
};

export type CreateIndexParams = {
  table_name: string;
  schema_name?: string;
  index: IndexDefinition;
  dry_run?: boolean;
  /**
   * When true: returns immediately with message "Background index build started."
   * WS event `index_created` fires on completion.
   * Disable creating another index on that table until the WS event arrives.
   */
  concurrently?: boolean;
};

export type EnumSummary = { name: string; schema: string; values: string[] };
export type EnumsResponse = { enums: EnumSummary[]; total: number };

export type SnapshotResponse = {
  snapshot_id: string;
  captured_at: ISODateString;
  table_count: number;
  /**
   * When false: snapshot was not stored. Skip auto-migrate workflow.
   * NEVER block the schema editor — just disable the "Generate Migration" button.
   */
  redis_available: boolean;
};

export type AutoMigrateParams = { snapshot_id: string; label: string; schema_name?: string };

export type AutoMigrateCreated = {
  created: true;
  migration_id: string;
  version: string;
  label: string;
  up_sql: string;
  down_sql: string | null;
  changes: DiffChange[];
  message: string;
};

export type AutoMigrateNoop = {
  created: false;
  message: string;
};

export type AutoMigrateResponse = AutoMigrateCreated | AutoMigrateNoop;

export type DiffChange = {
  kind: string;
  object_type: string;
  object_name: string;
  table_name: string | null;
  detail: string | null;
  is_destructive: boolean;
  sql: string;
};

/** Async job — poll GET /schema/diff/{job_id}/status */
export type DiffJobStatus = "PENDING" | "PROCESSING" | "COMPLETED" | "TIMEOUT" | "FAILED";

export type DiffJobResponse = {
  job_id: string;
  status: DiffJobStatus;
  result: DiffChange[] | null;
  error: string | null;
};

export type ColumnType = {
  type: string;
  name: string;
  requires_extension: string | null;
  smart_defaults: string[];
  vector_dimension_presets?: Record<string, number>;
  vector_dimensions_min?: number;
  vector_dimensions_max?: number;
};

export type ColumnTypesResponse = { column_types: ColumnType[] };

export type IndexMethod = {
  method: string;
  requires_extension: string | null;
  description: string;
  with_options: string[];
};

export type IndexMethodsResponse = { index_methods: IndexMethod[] };

/**
 * Returned by GET /schema/{id}/tables/{table_name} and
 * GET /schema/{id}/tables/{table_name}/export
 *
 * Contains the full DDL for a single table including columns, primary key,
 * indexes, foreign keys, check constraints, and comments.
 * The /export variant returns Content-Type: application/sql — caller should
 * trigger a file download via URL.createObjectURL(blob).
 */
export type TableDdlColumn = {
  name: string;
  data_type: string;
  nullable: boolean;
  default: string | null;
  comment: string | null;
};

export type TableDdlExportResponse = {
  table: string;
  schema: string;
  kind: TableKind;
  row_count_estimate: number;
  sql: string;
  columns: TableDdlColumn[];
  primary_key: string[];
  indexes: Array<{
    name: string;
    columns: string[];
    unique: boolean;
    method: string;
    predicate: string | null;
  }>;
  foreign_keys: Array<{
    name: string;
    columns: string[];
    ref_table: string;
    ref_columns: string[];
    on_delete: string;
    on_update: string;
  }>;
  check_constraints: Array<{ name: string; expression: string }>;
  unique_constraints: Array<{ name: string; columns: string[] }>;
};

/** Body for dropEnum() two-phase drop. */
export type DropEnumParams = {
  schema_name?: string;
  /** When true, also drops columns/defaults depending on this type. */
  cascade?: boolean;
  dry_run?: boolean;
  confirmed?: boolean;
  confirm_token?: string | null;
};

/**
 * Synchronous live diff between two connections.
 * Returned by POST /schema/{id}/diff (not the async /schema/diff).
 * Returns immediately — no polling needed.
 */
export type SyncDiffParams = {
  target_connection_id: string;
  source_label?: string;
  target_label?: string;
  schema_name?: string;
};

export type SyncDiffResponse = {
  /** Always "live" for synchronous diffs. */
  diff_source: "live";
  changes: DiffChange[];
  source_label: string;
  target_label: string;
};

/** Body for POST /schema/{id}/diff-against-sql (async). */
export type DiffAgainstSqlParams = {
  schema_sql: string;
  live_label?: string;
  sql_label?: string;
  schema_name?: string;
};

/**
 * Body for POST /schema/{id}/diff-against-calyph (async, multipart).
 * backupFile is a File or Blob — serialised as multipart/form-data by the caller.
 */
export type DiffAgainstCalyphParams = {
  backupFile: File | Blob;
  live_label?: string;
  calyph_label?: string;
  schema_name?: string;
};

/**
 * Body for POST /schema/{id}/history-diff (synchronous).
 * Prefer from_order_index / to_order_index over version strings — integers are stable.
 * Set semantic: true + scratch_url for a full migra-powered diff.
 */
export type HistoryDiffParams = {
  from_order_index?: number | null;
  to_order_index?: number | null;
  from_version?: string | null;
  to_version?: string | null;
  /** When true, uses migra for semantic diff (catches indexes, FKs, defaults). */
  semantic?: boolean;
  /** Required when semantic: true. Temporary scratch DB URL. */
  scratch_url?: string | null;
};

export type HistoryDiffResponse = {
  from_order_index: number | null;
  to_order_index: number | null;
  from_version: string | null;
  to_version: string | null;
  changes: DiffChange[];
  semantic: boolean;
};

// ─── §7 Migrations ────────────────────────────────────────────────────────────

export type MigrationGeneratedBy = "manual" | "diff" | "ai" | "auto" | "restore";
export type ConflictResolutionStrategy = "accept" | "rebase" | "skip" | "squash";

export type Migration = {
  id: string;
  connection_id: string;
  version: string;
  label: string;
  checksum: string;
  up_sql: string;
  down_sql: string | null;
  applied: boolean;
  applied_at: ISODateString | null;
  rolled_back_at: ISODateString | null;
  error: string | null;
  order_index: number;
  generated_by: MigrationGeneratedBy;
  /**
   * When false: migration is stored but CANNOT be applied. Delete and fix the SQL.
   */
  syntax_valid: boolean;
  /**
   * When true: migration is stored but apply is blocked.
   * Call getMigrationConflicts() for resolution options.
   */
  has_conflict: boolean;
  conflict_report: unknown | null;
  created_at: ISODateString;
};

export type MigrationConflict = {
  migration_id: string;
  migration_version: string;
  migration_label: string;
  blocker_id: string;
  conflict_type: string;
  affected_objects: string[];
};

export type MigrationConflictsResponse = {
  pending_count: number;
  conflicted_count: number;
  has_divergent_heads: boolean;
  divergent_head_versions: string[];
  conflicts: MigrationConflict[];
  resolution_options: ConflictResolutionStrategy[];
  summary: string;
};

export type CreateMigrationParams = {
  label: string;
  up_sql: string;
  down_sql?: string;
  generated_by?: MigrationGeneratedBy;
  skip_validation?: boolean;
  skip_conflict_check?: boolean;
};

export type ResolveMigrationParams = {
  strategy: ConflictResolutionStrategy;
  target_migration_id: string;
};

export type MigrationExportResponse = { filename: string; content: string };

// ─── §8 Query ─────────────────────────────────────────────────────────────────

export type QueryExecuteParams = { sql: string; requested_limit?: number };

export type QueryExecuteResponse = {
  columns: string[];
  rows: Record<string, unknown>[];
  row_count: number;
  duration_ms: number;
  /**
   * When true: more rows exist beyond the tier limit.
   * Prompt user to use streaming or add a WHERE clause.
   */
  truncated: boolean;
  /**
   * HTTP 200 does NOT mean the query succeeded. Always check this field.
   * If set: query failed, but history was still recorded.
   */
  error: string | null;
};

export type QueryExplainParams = { sql: string; analyze?: boolean; buffers?: boolean };
export type QueryExplainResponse = { plan: unknown[]; text_plan: string; analyzed: boolean };

export type QueryDescribeParams = { sql: string };
export type QueryDescribeResponse = {
  columns: Array<{
    name: string;
    pg_type: string;
    kind: "numeric" | "temporal" | "categorical";
    nullable: boolean;
  }>;
};

/**
 * SSE event frames from POST /query/{id}/stream.
 * First frame is always `meta` (carries pid for cancellation).
 * Caller must store pid and call cancelQuery() on disconnect.
 */
export type StreamMetaEvent = { type: "meta"; pid: number };
export type StreamChunkEvent = {
  type: "chunk";
  columns: string[];
  rows: Record<string, unknown>[];
  count: number;
  chunk: number;
};
export type StreamDoneEvent = { type: "done" };
export type StreamErrorEvent = { type: "error"; error: string };
export type StreamEvent = StreamMetaEvent | StreamChunkEvent | StreamDoneEvent | StreamErrorEvent;

export type CancelQueryResponse = {
  cancelled: boolean;
  pid: number;
  message: string;
};

export type QueryHistoryItem = {
  id: string;
  sql: string;
  duration_ms: number;
  row_count: number;
  error: string | null;
  workspace_id: string;
  executed_at: ISODateString;
};

export type QueryHistoryResponse = { history: QueryHistoryItem[] };

export type SavedQuery = {
  id: string;
  name: string;
  sql: string;
  description: string | null;
  tags: string[];
  is_public: boolean;
  workspace_id: string;
};

export type SaveQueryParams = {
  name: string;
  sql: string;
  description?: string;
  tags?: string[];
  is_public?: boolean;
};

/**
 * Params for streamQuery().
 * Exported as a named type so callers can construct params objects and pass
 * them without needing to inline the shape.
 */
export type StreamQueryParams = {
  sql: string;
  /**
   * Number of rows per SSE chunk. Defaults to 500 server-side.
   * Larger values mean fewer round-trips; smaller values mean faster
   * first-chunk delivery for the UI.
   */
  chunk_size?: number;
};

// ─── §9 Tables (Row CRUD) ─────────────────────────────────────────────────────

export type FilterOperator =
  | "eq"
  | "neq"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "like"
  | "ilike"
  | "is_null"
  | "is_not_null"
  | "in";

export type RowFilter = { column: string; operator: FilterOperator; value: unknown };
export type RowSort = { column: string; direction: "asc" | "desc" };

export type QueryRowsParams = {
  filters?: RowFilter[];
  sort?: RowSort[];
  limit?: number;
  offset?: number;
  columns?: string[] | null;
};

export type TableSummary = {
  table_name: string;
  table_type: string;
  size: string;
  row_estimate: number;
  column_count: number;
};

export type TableListResponse = { tables: TableSummary[] };

export type TableRowsResponse = {
  rows: Record<string, unknown>[];
  total: number;
  columns: string[];
  limit: number;
  offset: number;
};

export type InsertRowParams = { data: Record<string, unknown> };

export type UpdateRowParams = {
  data: Record<string, unknown>;
  /**
   * Optimistic concurrency. Supply the column values you read from the DB.
   * 409 StaleRowError = another user changed a column since you loaded the row.
   */
  row_version?: Record<string, unknown>;
};

/**
 * Two-phase delete preview (confirmed=false):
 *   { confirmed: false, row: {...}, message: "..." }
 * Execute (confirmed=true):
 *   { confirmed: true, deleted: true, row: {...} }
 */
export type DeleteRowResponse = {
  confirmed: boolean;
  deleted?: boolean;
  row: Record<string, unknown>;
  message?: string;
};

export type BulkDeleteParams = {
  pk_column: string;
  pk_values: unknown[];
  confirmed: boolean;
  cascade?: boolean;
};

export type BulkDeletePreview = {
  confirmed: false;
  would_delete: number;
  sample_pks: unknown[];
  message: string;
};

export type BulkUpdateRow = Record<string, unknown> & { __version__?: Record<string, unknown> };

export type BulkUpdateParams = {
  pk_column: string;
  rows: BulkUpdateRow[];
  confirmed: boolean;
};

export type BulkUpdateRowStatus = "would_update" | "not_found" | "locked" | "stale";

/**
 * Returned by Phase 1 of bulkUpdateRows (confirmed=false).
 * IMPORTANT: Phase 1 NEVER returns 409 — conflicts surface in the `status`
 * field of each `preview` entry. Always check summary counts before showing
 * the confirm button.
 */
export type BulkUpdatePreview = {
  confirmed: false;
  /**
   * Aggregate counts for rendering the confirmation dialog.
   * Show these before asking the user to proceed.
   */
  summary: {
    would_update: number;
    not_found: number;
    locked: number;
    stale: number;
  };
  preview: Array<{
    pk: unknown;
    status: BulkUpdateRowStatus;
    current: Record<string, unknown>;
    proposed: Record<string, unknown>;
    changes: Record<string, { from: unknown; to: unknown }>;
    /** Null when the row is not currently locked by another user. */
    lock_holder: RowLock | null;
    /** PK values that have been concurrently modified since load (stale). */
    stale_conflicts: unknown[];
  }>;
};

export type UndoRowResponse = {
  undone: boolean;
  pk_column: string;
  pk_value: unknown;
  table: string;
  schema: string;
  restored_row: Record<string, unknown>;
};

export type TablePkResponse = { pk_column: string; columns: string[] };

export type RowLock = {
  user_id: string;
  user_email: string;
  claimed_at: ISODateString;
  ttl: number;
};

export type LockResponse = {
  /**
   * When false: lock was acquired by the current user. `holder` is the current
   * user's own lock entry.
   * When true: row is already locked by ANOTHER user. `holder` describes who —
   * show "Currently being edited by {holder.user_email}" in the UI.
   * NOTE: lockRow() returns HTTP 200 with conflict:true rather than a 409
   * when a lock collision occurs. The caller should check this field, not just
   * result.ok, to determine whether the lock was granted.
   */
  conflict: boolean;
  holder: RowLock;
  lock_key: string;
  ttl: number;
  redis_available: boolean;
};

export type TableLocksResponse = {
  locks: Array<RowLock & { pk_value: string }>;
};

export type ImportInitParams = {
  table_name: string;
  schema_name?: string;
  columns: string[];
  total_expected_rows: number;
};

export type ImportInitResponse = {
  import_session_id: string;
  chunk_size_limit: number;
  status: "ready_for_chunks";
};

export type ImportChunkParams = {
  import_session_id: string;
  chunk_index: number;
  rows: Record<string, unknown>[];
};

/**
 * importChunk() returns 202 Accepted (async contract).
 * The inserted count reflects rows queued, not yet committed.
 * tablesState.recordChunk() should always check result.ok and read result.data.inserted.
 */
export type ImportChunkResponse = {
  chunk_index: number;
  inserted: number;
  status: "accepted";
};

/**
 * SSE event frames from GET /tables/{id}/{table}/stream.
 * Different shape from query StreamEvent — no meta/pid frame.
 *
 * First chunk has chunk=0. Stream ends with {"done":true}.
 * On error: {"error":"..."} — abort the reader.
 */
export type TableStreamChunk = {
  chunk: number;
  rows: Record<string, unknown>[];
  count: number;
};
export type TableStreamDone = { done: true };
export type TableStreamError = { error: string };
export type TableStreamEvent = TableStreamChunk | TableStreamDone | TableStreamError;

// ─── §10 Extensions ───────────────────────────────────────────────────────────

export type ExtensionCategory =
  | "ai"
  | "data_types"
  | "geospatial"
  | "language"
  | "monitoring"
  | "performance"
  | "search"
  | "security"
  | "time_series"
  | "utility"
  | "other";

export type Extension = {
  name: string;
  display_name: string;
  description: string;
  default_version: string;
  installed_version: string | null;
  installed: boolean;
  category: ExtensionCategory;
  requires_superuser: boolean;
  docs_url: string | null;
  is_curated: boolean;
};

export type ExtensionsResponse = {
  extensions: Extension[];
  installed_count: number;
  total_available: number;
};

export type EnableExtensionParams = { name: string; schema_name?: string };
export type DisableExtensionParams = { cascade?: boolean };

// ─── §11 Backups ──────────────────────────────────────────────────────────────

export type BackupStatus = "pending" | "running" | "completed" | "failed" | "restored";
export type BackupFormat = "calyph" | "sql";

export type Backup = {
  id: string;
  label: string;
  format: BackupFormat;
  /**
   * Disable "Trigger Backup" button when status is "pending" or "running".
   * Poll the backup list until status changes.
   */
  status: BackupStatus;
  size_bytes: number | null;
  part_count: number;
  total_rows: number | null;
  schema_version: string;
  schema_order_index: number;
  error: string | null;
  created_at: ISODateString;
  completed_at: ISODateString | null;
};

export type BackupsListResponse = { backups: Backup[] };

export type CreateBackupParams = {
  label?: string;
  format?: BackupFormat;
  schema_only?: boolean;
};

/**
 * Async backup job status.
 * POST /backups/{id} returns 202 — poll this shape via GET /backups/restore/{job_id}/status.
 *
 * Phase 1 COMPLETED result shape (calyph format):
 *   { phase: 1, restore_session_id, has_conflicts, conflict_report, message }
 * Phase 2 COMPLETED result shape:
 *   { phase: 2, strategy, restored_tables, skipped_rows, schema_version, restore_migration_id }
 *
 * SQL format: no phases, no conflict detection.
 */
export type RestoreJobStatus = "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";

export type RestorePhase1Result = {
  phase: 1;
  restore_session_id: string;
  has_conflicts: boolean;
  conflict_report: Record<
    string,
    {
      new_rows: number;
      conflicting_count: number;
      conflicting_pks: unknown[];
    }
  > | null;
  message: string;
};

export type RestorePhase2Result = {
  phase: 2;
  strategy: RestoreStrategy;
  restored_tables: string[];
  skipped_rows: Record<string, number>;
  schema_version: string;
  restore_migration_id: string;
  audit_warning: boolean;
};

export type RestoreJobResponse = {
  job_id: string;
  status: RestoreJobStatus;
  result: RestorePhase1Result | RestorePhase2Result | null;
  error: string | null;
};

export type RestoreStrategy = "skip" | "overwrite" | "review";

export type RestoreParams = {
  strategy?: RestoreStrategy;
  restore_session_id?: string;
  per_row_overrides?: null;
};

export type BackupSchedule = {
  id: string;
  connection_id: string;
  cron: string;
  next_run: ISODateString;
  enabled: boolean;
};

export type CreateBackupScheduleParams = {
  cron: string;
  label_template?: string;
  format?: BackupFormat;
  schema_only?: boolean;
};

export type BackupDownloadResponse = {
  url: string;
  expires_in: number;
  part: number;
  total_parts: number;
};

// ─── §12 Monitoring ───────────────────────────────────────────────────────────

export type MonitoringOverview = {
  total_size: string;
  total_bytes: number;
  active_connections: number;
  max_connections: number;
  tables: number;
  indexes: number;
  cache_hit_ratio: number | null;
  database_name: string;
  pg_version: string;
  /**
   * When false: the DB role lacks monitoring privileges.
   * Show a "Restricted" badge rather than hiding the panel entirely.
   */
  monitoring_available: boolean;
  restricted_features: string[];
  restriction_message?: string;
};

export type TableStats = {
  table_name: string;
  total_size: string;
  table_size: string;
  index_size: string;
  total_bytes: number;
  row_estimate: number;
  has_indexes: boolean;
  xid_age: number;
};

export type TableStatsResponse = {
  tables: TableStats[];
  /** When true: role lacks pg_stat_user_tables privileges — show partial data warning. */
  restricted: boolean;
};

export type IndexStats = {
  index_name: string;
  table_name: string;
  size: string;
  scans: number;
  is_unique: boolean;
  is_primary: boolean;
  is_unused: boolean;
};

export type IndexStatsResponse = {
  indexes: IndexStats[];
  restricted: boolean;
};

export type SlowQuery = {
  query: string;
  calls: number;
  avg_ms: number;
  total_ms: number;
  min_ms: number;
  max_ms: number;
  rows: number;
  cache_hit_pct: number;
};

export type SlowQueriesResponse = {
  queries: SlowQuery[];
  restricted: boolean;
};

export type ConnectionPoolStats = {
  active: number;
  idle: number;
  idle_in_transaction: number;
  waiting_on_lock: number;
  total: number;
  max_connections: number;
};

export type IndexRecommendation = {
  title: string;
  reason: string;
  impact: "high" | "medium" | "low";
  sql: string;
  table: string;
  affected_queries: string[];
};

export type RecommendationsResponse = {
  connection_id: string;
  schema: string;
  recommendation_count: number;
  recommendations: IndexRecommendation[];
};

export type ApplyRecommendationParams = {
  sql: string;
  label: string;
  apply_immediately?: boolean;
};

/**
 * Returned by GET /monitoring/{id}/locks
 *
 * Lists active PostgreSQL lock conflicts on the connection. The `restricted`
 * flag follows the same pattern as other monitoring endpoints — when true,
 * the DB role lacks pg_locks privileges and only partial data is returned.
 */
export type LockInfo = {
  pid: number;
  relation: string | null;
  mode: string;
  granted: boolean;
  query: string | null;
  query_start: string | null;
  wait_duration_ms: number | null;
  blocking_pid: number | null;
};

export type LocksResponse = {
  locks: LockInfo[];
  restricted: boolean;
};

/**
 * Returned by GET /monitoring/{id}/cache
 *
 * Buffer cache hit ratio and related stats. Restricted when pg_statio_*
 * privileges are missing.
 */
export type CacheStats = {
  heap_hit_ratio: number | null;
  index_hit_ratio: number | null;
  toast_hit_ratio: number | null;
  /** When true: DB role lacks pg_statio_user_tables privilege. */
  restricted: boolean;
};

/**
 * Returned by GET /monitoring/{id}/bloat
 *
 * Table and index bloat estimates. Expensive query — call at most once per
 * page mount. Restricted when pg_stat_user_tables privileges are missing.
 */
export type BloatEntry = {
  schema_name: string;
  table_name: string;
  bloat_bytes: number;
  bloat_ratio: number;
  real_size: string;
  extra_size: string;
};

export type BloatResponse = {
  tables: BloatEntry[];
  indexes: BloatEntry[];
  restricted: boolean;
};

// ─── §13 AI ───────────────────────────────────────────────────────────────────

export type AiStatus = {
  available: boolean;
  default_model: string;
  thinking_model: string;
};

export type AiQuota = {
  tier: UserTier;
  daily_limit: number;
  used_today: number;
  remaining: number;
  /** When true: unlimited requests for this tier. */
  unlimited: boolean;
  resets_at: ISODateString;
};

export type AiSqlParams = { natural_language: string; use_thinking_model?: boolean };
export type AiExplainParams = { sql: string; use_thinking_model?: boolean };
export type AiOptimizeParams = { sql: string; use_thinking_model?: boolean };

export type AiOptimizeResponse = {
  suggestions: {
    indexes: string[];
    rewrites: Array<{ original: string; improved: string; reason: string }>;
    warnings: string[];
  };
  model_used: string;
};

/**
 * SSE frames from POST /ai/{id}/sql and POST /ai/{id}/explain.
 * Parse: `data: {"type":"chunk","text":"..."}` lines.
 */
export type AiSseChunk = { type: "chunk"; text: string };
export type AiSseDone = { type: "done" };
export type AiSseError = { type: "error"; error: string };
export type AiSseFrame = AiSseChunk | AiSseDone | AiSseError;

// ─── §14 Billing ──────────────────────────────────────────────────────────────

export type BillingCurrency = "NGN" | "USD";

export type BillingPlanPrice = {
  amount_minor: number;
  display: string;
  currency: BillingCurrency;
};

export type BillingPlanLimits = {
  connections: number;
  backups: number;
  backup_retention_days: number;
  workspace_members: number;
  saved_queries: number;
  ai_requests_per_day: number;
  streaming_rows: number;
  query_timeout_seconds: number;
};

export type BillingPlan = {
  tier: UserTier;
  prices: Record<BillingCurrency, BillingPlanPrice>;
  limits: BillingPlanLimits;
  features: string[];
};

export type BillingPlansResponse = {
  supported_currencies: BillingCurrency[];
  plans: BillingPlan[];
};

export type BillingSubscription = {
  tier: UserTier;
  workspace_id: string;
  status: "active" | "cancelled" | "past_due";
  billing_currency: BillingCurrency;
  current_period_end: ISODateString;
  cancelled_at: ISODateString | null;
};

export type BillingLimits = {
  tier: UserTier;
  limits: BillingPlanLimits;
  features: string[];
};

export type CheckoutParams = {
  tier: UserTier;
  currency: BillingCurrency;
  /** Redirect URL after Flutterwave payment. Tier upgrade happens server-side via webhook. */
  redirect_url: string;
  workspace_id?: string | null;
};

export type CheckoutResponse = {
  /** Redirect user to this URL for payment. */
  payment_link: string;
  tx_ref: string;
  amount: number;
  amount_display: string;
  currency: BillingCurrency;
};

export type Invoice = {
  id: string;
  amount_minor: number;
  amount_display: string;
  currency: BillingCurrency;
  status: "successful" | "failed" | "pending";
  tier: UserTier;
  created_at: ISODateString;
};

export type InvoicesResponse = { invoices: Invoice[] };

/**
 * Response from GET /billing/contact-sales.
 * Use contact_email / calendly_url to render the "Talk to Sales" CTA.
 * No auth required.
 */
export type ContactSalesResponse = {
  contact_email: string;
  calendly_url: string | null;
  message: string;
};

// ─── §15 Notifications ────────────────────────────────────────────────────────

export type NotificationKind =
  | "user_signup"
  | "password_reset"
  | "security_new_login"
  | "team_invite_received"
  | "team_invite_accepted"
  | "team_role_changed"
  | "db_connection_success"
  | "db_connection_failed"
  | "schema_migration_success"
  | "schema_migration_failed"
  | "backup_completed"
  | "backup_failed"
  | "billing_plan_upgraded"
  | "platform_update";

export type Notification = {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string | null;
  action_url: string | null;
  read: boolean;
  /** Pinned notifications always sort to the top of the list. */
  is_pinned: boolean;
  created_at: ISODateString;
  deleted_at: ISODateString | null;
};

export type NotificationsListParams = {
  unread_only?: boolean;
  include_deleted?: boolean;
  limit?: number;
  offset?: number;
};

export type UnreadCountResponse = { unread: number };

// ─── §16 Admin ────────────────────────────────────────────────────────────────

export type AdminUserSummary = {
  id: string;
  email: string;
  full_name: string | null;
  tier: UserTier;
  is_active: boolean;
  is_verified: boolean;
  created_at: ISODateString;
};

export type AdminUsersResponse = {
  users: AdminUserSummary[];
  total: number;
  limit: number;
  offset: number;
};

export type PlatformStats = {
  users: {
    total: number;
    new_last_30_days: number;
    by_tier: Record<UserTier, number>;
  };
  connections: number;
  backups: number;
  migrations_applied: number;
};

export type AuditLogEntry = {
  id: string;
  user_id: string;
  action: string;
  resource_type: string;
  resource_id: string;
  diff: { before: unknown; after: unknown } | null;
  ip_address: string;
  created_at: ISODateString;
};

export type AuditLogsResponse = { logs: AuditLogEntry[] };

export type FeatureFlagParams = {
  flag_name: string;
  user_id: string;
  enabled: boolean;
  ttl_days?: number;
};

// ─── §17 System ───────────────────────────────────────────────────────────────

export type HealthResponse = {
  status: "ok" | "degraded";
  env?: string;
  checks?: { database: string; redis: string };
  version?: string;
  environment?: string;
};

// ─── §18 WebSocket ────────────────────────────────────────────────────────────

export type WsEventType =
  | "schema_changed"
  | "migration_applied"
  | "migration_failed"
  | "member_joined"
  | "member_left"
  | "row_lock_claimed"
  | "row_lock_released"
  | "index_created"
  | "workspace_deleted"
  | "share_link_revoked"
  | "ui_toast"
  | "billing_plan_upgraded" // FIX: was missing — fired by Flutterwave webhook on successful payment
  | "pong";

/**
 * Every event pushed from the server.
 * entity_id semantics per event:
 *   member_left       → the evicted user_id (check against your own user id)
 *   share_link_revoked → the revoked token (check against your share token if using one)
 *   row_lock_claimed/released → "tableName:pkValue"
 *   index_created     → the new index name
 *   ui_toast          → null (title carried in `meta`)
 *   billing_plan_upgraded → null (tier carried in `meta.new_tier`)
 */
export type SignalEvent = {
  event: WsEventType;
  workspace_id: string;
  entity_id: string | null;
  role: string | null;
  /** Present on ui_toast and billing_plan_upgraded events. */
  meta?: Record<string, unknown>;
};

/**
 * WS close codes.
 * 4001: missing token → redirect to login
 * 4003: access revoked / workspace deleted → DO NOT reconnect, redirect to workspace selector
 * 1008: rate limited → exponential backoff starting at ≥5s
 */
export type WsCloseCode = 4001 | 4003 | 1008;

export type WsConnectionState = "connecting" | "connected" | "disconnected" | "terminated";

/** Returned by createWsClient(). */
export type WsClient = {
  connect: () => void;
  disconnect: () => void;
  sendPing: () => void;
};

export type WsClientOptions = {
  workspaceId: string;
  token: string;
  /**
   * If the user is connected via a share link token (not a JWT),
   * pass it here so share_link_revoked events can self-check entity_id.
   */
  shareToken?: string;
  onEvent: (event: SignalEvent) => void;
  onConnectionChange: (state: WsConnectionState) => void;
  onTerminated?: (code: WsCloseCode) => void;
  maxBackoffMs?: number;
};

// ─── §19 Global Error Shape ───────────────────────────────────────────────────

export type ApiErrorCode =
  | "NOT_FOUND"
  | "CONFLICT"
  | "SCHEMA_CONFLICT"
  | "FORBIDDEN"
  | "UNAUTHENTICATED"
  | "VALIDATION_ERROR"
  | "DATABASE_UNREACHABLE"
  | "MIGRATION_FAILED"
  | "TIER_LIMIT_EXCEEDED"
  | "BACKUP_FAILED"
  | "AI_PROVIDER_ERROR"
  | "RATE_LIMITED"
  | "INSUFFICIENT_PRIVILEGES"
  | "READ_ONLY_CONNECTION"
  | "HTTP_ERROR"
  | "INTERNAL_ERROR"
  | "NETWORK_ERROR";

// §19 Global Error Shape

// We do NOT touch ApiErrorCode. We use the existing HTTP 403 status
// combined with the new detail shape as defined in your contract.

export type ValidationDetail = {
  field: string;
  message: string;
  type: string;
};

export type ApiError = {
  error: string;
  code: ApiErrorCode;
  // Detail is strictly typed to handle the standard array OR the new trap object
  detail: ValidationDetail[] | null;
  requestId: string | null;
  status: number;
};

// ─── §20 Transport result types ───────────────────────────────────────────────

export type ApiOk<T> = {
  ok: true;
  data: T;
  requestId: string | null;
  /** Server processing time in ms (from X-Process-Time header). */
  processingMs: number | null;
  /** HTTP status code — lets callers distinguish 200/201/202. */
  status: number;
};

export type ApiErr = { ok: false; error: ApiError };
export type ApiResult<T> = ApiOk<T> | ApiErr;

/**
 * Narrowed result for async operations (202 Accepted).
 * data.status will be "PENDING" — start polling the appropriate status endpoint.
 */
export type AsyncApiResult<T> = ApiOk<T> & { status: 202 };
