/**
 * src/lib/api/types.ts
 *
 * Canonical TypeScript interfaces for every request body and response shape
 * in the Calyphant API. Generated from the API reference — do not hand-edit
 * shapes; update here and let TypeScript propagate.
 *
 * Naming convention:
 *   - Response types end with `Response` or `Summary`.
 *   - Request bodies end with `Params` or `Body`.
 *   - Shared sub-shapes have no suffix.
 */

// ─── Shared Primitives ────────────────────────────────────────────────────────

export type ISODateString = string; // e.g. "2025-01-01T00:00:00+00:00"

export type SqlPreviewResponse = {
  sql: string[];
  dry_run: boolean;
  error: string | null;
  requires_confirmation: boolean;
  confirm_token: string | null;
  message: string;
  extensions_required: string[];
};

export type DiffChange = {
  kind: string; // e.g. "column_added", "table_dropped"
  object_type: string;
  object_name: string;
  table_name: string | null;
  detail: string | null;
  is_destructive: boolean;
  sql: string;
};

export type DiffJobStatus = "PENDING" | "PROCESSING" | "COMPLETED" | "TIMEOUT" | "FAILED";

export type DiffJobResponse = {
  job_id: string;
  status: DiffJobStatus;
  result: DiffChange[] | null;
  error: string | null;
};

// ─── Auth ─────────────────────────────────────────────────────────────────────

export type TokenPair = {
  access_token: string;
  refresh_token: string;
  token_type: "bearer";
};

// JWT access token claims (decoded client-side if needed)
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

export type LoginParams = {
  email: string;
  password: string;
};

export type RegisterParams = {
  email: string;
  password: string; // min 8 chars
  full_name?: string;
};

export type RefreshParams = {
  refresh_token: string;
  workspace_id?: string; // switch workspace context
};

export type ForgotPasswordParams = {
  email: string;
};

export type ResetPasswordParams = {
  token: string;
  new_password: string; // min 8 chars
};

// ─── Users ────────────────────────────────────────────────────────────────────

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

export type UpdateProfileParams = {
  full_name?: string;
  avatar_url?: string;
};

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

export type UpdatePreferencesParams = {
  updates: Partial<UserPreferences>;
};

export type ApiKey = {
  id: string;
  name: string;
  preview: string; // e.g. "caly_abcd1234..."
  last_used_at: ISODateString | null;
  expires_at: ISODateString | null;
  created_at: ISODateString;
};

/** Only returned on creation — raw key never shown again. */
export type CreatedApiKey = ApiKey & {
  key: string; // "caly_<raw_key>"
  warning: string;
};

export type ApiKeysResponse = {
  api_keys: ApiKey[];
};

export type CreateApiKeyParams = {
  name: string;
  expires_at?: ISODateString | null;
};

// ─── Teams & Workspaces ───────────────────────────────────────────────────────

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

export type WorkspacesResponse = {
  workspaces: WorkspaceSummary[];
};

export type CreateWorkspaceParams = {
  name: string;
};

export type WorkspaceMember = {
  user_id: string;
  role: WorkspaceRole;
  joined_at: ISODateString;
};

export type WorkspaceMembersResponse = {
  members: WorkspaceMember[];
};

export type InviteMemberParams = {
  email: string;
  role: WorkspaceRole;
};

export type InviteResponse = {
  token: string;
  email: string;
  expires_at: ISODateString;
};

export type AcceptInviteResponse = {
  workspace_id: string;
  role: WorkspaceRole;
};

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
  expires_in_days?: number; // 1–365
  max_uses?: number;
};

// ─── Connections ─────────────────────────────────────────────────────────────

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

export type ConnectionStatus = "active" | "sleeping" | "unreachable" | "degraded";

export type ConnectionPrivileges = {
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
  keep_alive_enabled: boolean;
  keep_alive_interval_seconds: number;
  capabilities: ConnectionCapabilities;
  created_at: ISODateString;
};

/** `success: false` is NOT an HTTP error — check the `error` string. */
export type ConnectionTestResponse = {
  success: boolean;
  host: string;
  port: number;
  database: string;
  pg_version: string;
  pg_version_num: number;
  cloud_provider: CloudProvider;
  capabilities: ConnectionCapabilities;
  was_sleeping: boolean;
  error: string | null;
};

export type ConnectionTestParams = {
  url: string;
};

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

// ─── Schema ───────────────────────────────────────────────────────────────────

export type TableKind = "table" | "view" | "materialized_view";

export type SchemaTableSummary = {
  name: string;
  schema: string;
  kind: TableKind;
  column_count: number;
  row_count_estimate: number;
};

export type SchemaTableListResponse = {
  tables: SchemaTableSummary[];
  total: number;
};

export type CheckOperator = ">" | "<" | ">=" | "<=" | "=" | "!=" | "IS NOT NULL" | "IS NULL";

export type CheckConstraintDef = {
  operator: CheckOperator;
  value?: number | string;
};

export type ColumnDefinition = {
  name: string;
  data_type: string; // see /schema/column-types for full list
  nullable?: boolean;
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

export type ForeignKeyAction = "NO ACTION" | "RESTRICT" | "CASCADE" | "SET NULL" | "SET DEFAULT";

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
  method?: string; // btree | hash | gin | gist | hnsw | ivfflat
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
  concurrently?: boolean;
};

export type EnumSummary = {
  name: string;
  schema: string;
  values: string[];
};

export type EnumsResponse = {
  enums: EnumSummary[];
  total: number;
};

export type SnapshotResponse = {
  snapshot_id: string;
  captured_at: ISODateString;
  table_count: number;
  redis_available: boolean;
};

export type AutoMigrateParams = {
  snapshot_id: string;
  label: string;
  schema_name?: string;
};

export type AutoMigrateResponse =
  | { created: true; migration_id: string; version: string; label: string; up_sql: string; down_sql: string | null; changes: DiffChange[]; message: string }
  | { created: false; message: string };

// ─── Migrations ───────────────────────────────────────────────────────────────

export type MigrationGeneratedBy = "manual" | "diff" | "ai" | "auto" | "restore";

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
  syntax_valid: boolean;
  has_conflict: boolean;
  conflict_report: unknown | null;
  created_at: ISODateString;
};

export type CreateMigrationParams = {
  label: string;
  up_sql: string;
  down_sql?: string;
};

export type ApplyMigrationParams = {
  dry_run?: boolean;
};

export type RollbackMigrationParams = {
  dry_run?: boolean;
};

// ─── Query ────────────────────────────────────────────────────────────────────

export type QueryExecuteParams = {
  sql: string;
  requested_limit?: number; // default 1000
};

export type QueryExecuteResponse = {
  columns: string[];
  rows: Record<string, unknown>[];
  row_count: number;
  duration_ms: number;
  truncated: boolean;
  error: string | null;
};

export type QueryExplainParams = {
  sql: string;
  analyze?: boolean;
  format?: "TEXT" | "JSON" | "XML" | "YAML";
};

// ─── Tables (Row CRUD) ────────────────────────────────────────────────────────

export type SortDirection = "asc" | "desc";

export type FilterOperator =
  | "eq" | "neq" | "gt" | "gte" | "lt" | "lte"
  | "like" | "ilike" | "is_null" | "is_not_null"
  | "in" | "not_in" | "between";

export type RowFilter = {
  column: string;
  operator: FilterOperator;
  value: unknown;
};

export type RowSort = {
  column: string;
  direction: SortDirection;
};

export type QueryRowsParams = {
  filters?: RowFilter[];
  sort?: RowSort[];
  limit?: number;
  offset?: number;
  columns?: string[] | null;
  /** Cursor-based pagination (preferred for live data). */
  after_id?: string | number | null;
};

export type TableSummary = {
  table_name: string;
  schema_name: string;
  row_count_estimate: number;
  size_pretty: string;
};

export type TableListResponse = {
  tables: TableSummary[];
  total: number;
};

export type TableRowsResponse = {
  columns: string[];
  rows: Record<string, unknown>[];
  row_count: number;
  total_estimate: number;
  truncated: boolean;
  next_cursor: string | null;
};

export type InsertRowParams = {
  row: Record<string, unknown>;
  schema_name?: string;
};

export type UpdateRowParams = {
  pk_values: Record<string, unknown>;
  updates: Record<string, unknown>;
  schema_name?: string;
};

export type DeleteRowParams = {
  pk_values: Record<string, unknown>;
  schema_name?: string;
};

// ─── Extensions ──────────────────────────────────────────────────────────────

export type Extension = {
  name: string;
  installed_version: string | null;
  default_version: string;
  installed: boolean;
  schema: string | null;
  comment: string | null;
  requires_superuser: boolean;
};

export type ExtensionsResponse = {
  extensions: Extension[];
  total: number;
};

export type ToggleExtensionParams = {
  schema_name?: string;
  dry_run?: boolean;
  cascade?: boolean;
};

// ─── Backups ──────────────────────────────────────────────────────────────────

export type BackupStatus = "pending" | "running" | "completed" | "failed";

export type Backup = {
  id: string;
  connection_id: string;
  status: BackupStatus;
  file_name: string | null;
  size_bytes: number | null;
  download_url: string | null;
  error: string | null;
  created_at: ISODateString;
  completed_at: ISODateString | null;
};

export type BackupsListResponse = {
  backups: Backup[];
  total: number;
};

export type CreateBackupParams = {
  include_data?: boolean;
  schema_name?: string;
};

// ─── Monitoring ───────────────────────────────────────────────────────────────

export type SlowQuery = {
  query: string;
  calls: number;
  mean_exec_time_ms: number;
  total_exec_time_ms: number;
  rows: number;
};

export type LockInfo = {
  pid: number;
  query: string;
  lock_type: string;
  relation: string | null;
  granted: boolean;
  wait_duration_ms: number | null;
};

export type ActiveConnection = {
  pid: number;
  usename: string;
  application_name: string;
  state: string;
  query: string;
  duration_ms: number | null;
};

// ─── AI ───────────────────────────────────────────────────────────────────────

export type AiChatMessage = {
  role: "user" | "assistant";
  content: string;
};

export type AiChatParams = {
  messages: AiChatMessage[];
  context?: {
    schema_snapshot?: unknown;
    current_table?: string;
    current_sql?: string;
  };
};

// ─── Billing ─────────────────────────────────────────────────────────────────

export type BillingPlan = {
  tier: UserTier;
  name: string;
  price_usd_month: number | null;
  features: string[];
  limits: Record<string, number | boolean | string>;
};

// ─── Notifications ────────────────────────────────────────────────────────────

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

export type UnreadCountResponse = {
  unread: number;
};

// ─── WebSocket ────────────────────────────────────────────────────────────────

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
  | "pong";

/** Every event the server pushes is a SignalEvent. */
export type SignalEvent = {
  event: WsEventType;
  workspace_id: string;
  entity_id: string | null;
  role: string | null;
};

export type WsCloseCode =
  | 4001 // Missing token → prompt login
  | 4003 // Access revoked / workspace deleted → DO NOT reconnect
  | 1008; // Rate limit exceeded → exponential backoff ≥5s

// ─── Admin ────────────────────────────────────────────────────────────────────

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

export type AuditLogsResponse = {
  logs: AuditLogEntry[];
};

export type FeatureFlagParams = {
  flag_name: string;
  user_id: string;
  enabled: boolean;
  ttl_days?: number;
};

// ─── System ───────────────────────────────────────────────────────────────────

export type HealthResponse = {
  status: "ok" | "degraded";
  env?: string;
  checks?: { database: string; redis: string };
  version?: string;
  environment?: string;
};
