/**
 * src/lib/api/types.ts  — v2
 * Complete request/response types for every endpoint in the Calyphant API.
 */

// ─── Shared ───────────────────────────────────────────────────────────────────

export type ISODateString = string;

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
  kind: string;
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

export type UpdatePreferencesParams = { updates: Partial<UserPreferences> };

export type ApiKey = {
  id: string;
  name: string;
  preview: string;
  last_used_at: ISODateString | null;
  expires_at: ISODateString | null;
  created_at: ISODateString;
};

export type CreatedApiKey = ApiKey & { key: string; warning: string };
export type ApiKeysResponse = { api_keys: ApiKey[] };
export type CreateApiKeyParams = { name: string; expires_at?: ISODateString | null };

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

export type WorkspacesResponse = { workspaces: WorkspaceSummary[] };
export type CreateWorkspaceParams = { name: string };

export type WorkspaceMember = { user_id: string; role: WorkspaceRole; joined_at: ISODateString };
export type WorkspaceMembersResponse = { members: WorkspaceMember[] };

export type InviteMemberParams = { email: string; role: WorkspaceRole };
export type InviteResponse = { token: string; email: string; expires_at: ISODateString };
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
  expires_in_days?: number;
  max_uses?: number;
};

// ─── Connections ─────────────────────────────────────────────────────────────

export type CloudProvider =
  | "neon" | "supabase" | "railway" | "render"
  | "aws_rds" | "google_cloud_sql" | "azure" | "local" | "unknown";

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

// ─── Schema ───────────────────────────────────────────────────────────────────

export type TableKind = "table" | "view" | "materialized_view";

export type SchemaTableSummary = {
  name: string;
  schema: string;
  kind: TableKind;
  column_count: number;
  row_count_estimate: number;
};

export type SchemaTableListResponse = { tables: SchemaTableSummary[]; total: number };

export type CheckOperator = ">" | "<" | ">=" | "<=" | "=" | "!=" | "IS NOT NULL" | "IS NULL";
export type CheckConstraintDef = { operator: CheckOperator; value?: number | string };

export type ForeignKeyAction = "NO ACTION" | "RESTRICT" | "CASCADE" | "SET NULL" | "SET DEFAULT";

export type ColumnDefinition = {
  name: string;
  data_type: string;
  nullable?: boolean;
  default?: string | null;
  primary_key?: boolean;
  unique?: boolean;
  check?: CheckConstraintDef | null;
  references?: { table: string; column: string; on_delete?: ForeignKeyAction; on_update?: ForeignKeyAction } | null;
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

export type AddColumnParams = { table_name: string; schema_name?: string; column: ColumnDefinition; dry_run?: boolean };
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
  table: string; name: string; columns: string[];
  ref_table: string; ref_columns: string[];
  on_delete?: ForeignKeyAction; on_update?: ForeignKeyAction;
  schema_name?: string; ref_schema?: string | null; dry_run?: boolean;
};

export type AddCheckConstraintParams = {
  table: string; name: string; column_name: string;
  constraint: CheckConstraintDef; schema_name?: string; dry_run?: boolean;
};

export type AddUniqueConstraintParams = {
  table: string; name: string; columns: string[];
  schema_name?: string; dry_run?: boolean;
};

export type DropConstraintParams = {
  table: string; schema_name?: string; cascade?: boolean;
  dry_run?: boolean; confirmed?: boolean; confirm_token?: string | null;
};

export type IndexDefinition = {
  name: string; columns: string[]; unique?: boolean;
  method?: string; predicate?: string | null; concurrently?: boolean;
  vector_m?: number; vector_ef_construction?: number;
};

export type CreateIndexParams = {
  table_name: string; schema_name?: string;
  index: IndexDefinition; dry_run?: boolean; concurrently?: boolean;
};

export type EnumSummary = { name: string; schema: string; values: string[] };
export type EnumsResponse = { enums: EnumSummary[]; total: number };

export type SnapshotResponse = {
  snapshot_id: string;
  captured_at: ISODateString;
  table_count: number;
  redis_available: boolean;
};

export type AutoMigrateParams = { snapshot_id: string; label: string; schema_name?: string };

export type AutoMigrateResponse =
  | { created: true; migration_id: string; version: string; label: string; up_sql: string; down_sql: string | null; changes: DiffChange[]; message: string }
  | { created: false; message: string };

// ─── Migrations ───────────────────────────────────────────────────────────────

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
  syntax_valid: boolean;
  has_conflict: boolean;
  conflict_report: unknown | null;
  created_at: ISODateString;
};

export type MigrationConflictsResponse = {
  pending_count: number;
  conflicted_count: number;
  has_divergent_heads: boolean;
  divergent_head_versions: string[];
  conflicts: Array<{
    migration_id: string;
    migration_version: string;
    migration_label: string;
    blocker_id: string;
    conflict_type: string;
    affected_objects: string[];
  }>;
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

// ─── Query ────────────────────────────────────────────────────────────────────

export type QueryExecuteParams = { sql: string; requested_limit?: number };

export type QueryExecuteResponse = {
  columns: string[];
  rows: Record<string, unknown>[];
  row_count: number;
  duration_ms: number;
  truncated: boolean;
  error: string | null;
};

export type QueryStreamParams = { sql: string; chunk_size?: number };

export type QueryExplainParams = { sql: string; analyze?: boolean; buffers?: boolean };
export type QueryExplainResponse = { plan: unknown[]; text_plan: string; analyzed: boolean };

export type QueryDescribeParams = { sql: string };
export type QueryDescribeResponse = {
  columns: Array<{ name: string; pg_type: string; kind: "numeric" | "temporal" | "categorical"; nullable: boolean }>;
};

export type QueryHistoryItem = {
  id: string; sql: string; duration_ms: number;
  row_count: number; error: string | null;
  workspace_id: string; executed_at: ISODateString;
};
export type QueryHistoryResponse = { history: QueryHistoryItem[] };

export type SavedQuery = {
  id: string; name: string; sql: string;
  description: string | null; tags: string[];
  is_public: boolean; workspace_id: string;
};

export type SaveQueryParams = {
  name: string; sql: string;
  description?: string; tags?: string[]; is_public?: boolean;
};

// ─── Tables (Row CRUD) ────────────────────────────────────────────────────────

export type FilterOperator =
  | "eq" | "neq" | "gt" | "gte" | "lt" | "lte"
  | "like" | "ilike" | "is_null" | "is_not_null" | "in";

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
  row_version?: Record<string, unknown>;
};

export type BulkDeleteParams = {
  pk_column: string;
  pk_values: unknown[];
  confirmed: boolean;
  cascade?: boolean;
};

export type BulkUpdateRow = Record<string, unknown> & { __version__?: Record<string, unknown> };
export type BulkUpdateParams = {
  pk_column: string;
  rows: BulkUpdateRow[];
  confirmed: boolean;
};

export type RowLock = {
  user_id: string;
  user_email: string;
  claimed_at: ISODateString;
  ttl: number;
};

export type LockResponse = {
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
  status: string;
};

export type ImportChunkParams = {
  import_session_id: string;
  chunk_index: number;
  rows: Record<string, unknown>[];
};

export type TablePkResponse = { pk_column: string; columns: string[] };

// ─── Extensions ──────────────────────────────────────────────────────────────

export type ExtensionCategory =
  | "ai" | "data_types" | "geospatial" | "language" | "monitoring"
  | "performance" | "search" | "security" | "time_series" | "utility" | "other";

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

// ─── Backups ──────────────────────────────────────────────────────────────────

export type BackupStatus = "pending" | "running" | "completed" | "failed" | "restored";
export type BackupFormat = "calyph" | "sql";

export type Backup = {
  id: string;
  label: string;
  format: BackupFormat;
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

export type RestoreJobResponse = {
  job_id: string;
  status: "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";
  result: unknown | null;
  error: string | null;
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

// ─── Monitoring ───────────────────────────────────────────────────────────────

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

export type IndexStats = {
  index_name: string;
  table_name: string;
  size: string;
  scans: number;
  is_unique: boolean;
  is_primary: boolean;
  is_unused: boolean;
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

// ─── AI ───────────────────────────────────────────────────────────────────────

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

// ─── Billing ─────────────────────────────────────────────────────────────────

export type BillingCurrency = "NGN" | "USD";

export type BillingPlanPrice = {
  amount_minor: number;
  display: string;
  currency: BillingCurrency;
};

export type BillingPlan = {
  tier: UserTier;
  prices: Record<BillingCurrency, BillingPlanPrice>;
  limits: Record<string, number | boolean | string>;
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
  limits: {
    connections: number;
    backups: number;
    backup_retention_days: number;
    workspace_members: number;
    saved_queries: number;
    ai_requests_per_day: number;
    streaming_rows: number;
    query_timeout_seconds: number;
  };
  features: string[];
};

export type CheckoutParams = {
  tier: UserTier;
  currency: BillingCurrency;
  redirect_url: string;
  workspace_id?: string | null;
};

export type CheckoutResponse = {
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

// ─── Notifications ────────────────────────────────────────────────────────────

export type NotificationKind =
  | "user_signup" | "password_reset" | "security_new_login"
  | "team_invite_received" | "team_invite_accepted" | "team_role_changed"
  | "db_connection_success" | "db_connection_failed"
  | "schema_migration_success" | "schema_migration_failed"
  | "backup_completed" | "backup_failed"
  | "billing_plan_upgraded" | "platform_update";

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

export type UnreadCountResponse = { unread: number };

// ─── WebSocket ────────────────────────────────────────────────────────────────

export type WsEventType =
  | "schema_changed" | "migration_applied" | "migration_failed"
  | "member_joined" | "member_left" | "row_lock_claimed" | "row_lock_released"
  | "index_created" | "workspace_deleted" | "share_link_revoked"
  | "ui_toast" | "pong";

/** Every event the server pushes is a SignalEvent. */
export type SignalEvent = {
  event: WsEventType;
  workspace_id: string;
  entity_id: string | null;
  role: string | null;
};

/** Close codes that should NEVER trigger a reconnect. */
export type WsTerminalCode = 4003;
/** Close codes requiring exponential backoff starting at ≥5s. */
export type WsBackoffCode = 1008;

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
  users: { total: number; new_last_30_days: number; by_tier: Record<UserTier, number> };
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

// ─── System ───────────────────────────────────────────────────────────────────

export type HealthResponse = {
  status: "ok" | "degraded";
  env?: string;
  checks?: { database: string; redis: string };
  version?: string;
  environment?: string;
};