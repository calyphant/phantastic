// src/lib/types/domains.ts
// ── Extensions ────────────────────────────────────────────────────────────────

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

export interface ExtensionEntry {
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
}

export interface ExtensionsListResponse {
  extensions: ExtensionEntry[];
  installed_count: number;
  total_available: number;
}

export interface InstalledExtensionsResponse {
  extensions: ExtensionEntry[];
  count: number;
}

export interface EnableExtensionRequest {
  name: string;
  schema_name: string;
}

export interface DisableExtensionRequest {
  cascade: boolean;
}

export interface DisableExtensionResponse {
  message: string;
}

// ── Backups ───────────────────────────────────────────────────────────────────

export type BackupStatus =
  | "pending"
  | "running"
  | "completed"
  | "failed"
  | "restored";

export type BackupFormat = "calyph" | "sql";

export type RestoreJobStatus = "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";

export type RestoreStrategy = "skip" | "overwrite" | "review";

export interface BackupEntry {
  id: string;
  label: string;
  format: BackupFormat;
  /** UI: Disable "Trigger Backup" if any backup has status pending or running */
  status: BackupStatus;
  size_bytes: number | null;
  part_count: number;
  total_rows: number | null;
  schema_version: string;
  schema_order_index: number;
  error: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface BackupsListResponse {
  backups: BackupEntry[];
}

export interface TriggerBackupRequest {
  label: string;
  format: BackupFormat;
  schema_only: boolean;
}

export interface TriggerBackupResponse {
  id: string;
  status: "pending";
  size_bytes: null;
  part_count: number;
  schema_version: string;
  schema_order_index: number;
}

/**
 * Two-phase restore for .calyph format.
 * Phase 1: empty body → returns job_id, poll /backups/restore/{job_id}/status
 * Phase 2: include strategy + restore_session_id from Phase 1 result
 */
export interface RestoreRequest {
  strategy?: RestoreStrategy;
  restore_session_id?: string;
  per_row_overrides?: unknown | null;
}

export interface RestoreJobResponse {
  job_id: string;
  status: RestoreJobStatus;
  result: RestorePhase1Result | RestorePhase2Result | null;
  error: string | null;
}

export interface RestorePhase1Result {
  phase: 1;
  restore_session_id: string;
  has_conflicts: boolean;
  conflict_report: Record<
    string,
    { new_rows: number; conflicting_count: number; conflicting_pks: unknown[] }
  >;
  message: string;
}

export interface RestorePhase2Result {
  phase: 2;
  strategy: RestoreStrategy;
  restored_tables: string[];
  skipped_rows: Record<string, number>;
  schema_version: string;
  restore_migration_id: string;
  audit_warning: boolean;
}

export interface BackupDownloadResponse {
  url: string; // presigned R2 URL
  expires_in: number; // seconds
  part: number;
  total_parts: number;
}

export interface BackupScheduleRequest {
  cron: string;
  label_template: string;
  format: BackupFormat;
  schema_only: boolean;
}

export interface BackupScheduleResponse {
  id: string;
  connection_id: string;
  cron: string;
  next_run: string;
  enabled: boolean;
}

// ── Monitoring ────────────────────────────────────────────────────────────────
// All endpoints fail gracefully — returns restricted: true with a message instead of 403.

export interface MonitoringOverviewResponse {
  total_size: string;
  total_bytes: number;
  active_connections: number | null;
  max_connections: number | null;
  tables: number;
  indexes: number;
  cache_hit_ratio: number | null;
  database_name: string;
  pg_version: string;
  monitoring_available: boolean;
  restricted_features: string[];
  restriction_message?: string;
}

export interface TableSizeEntry {
  table_name: string;
  total_size: string;
  table_size: string;
  index_size: string;
  total_bytes: number;
  row_estimate: number;
  has_indexes: boolean;
  xid_age: number;
}

export interface MonitoringTablesResponse {
  tables: TableSizeEntry[];
  restricted: boolean;
}

export interface IndexStatEntry {
  index_name: string;
  table_name: string;
  size: string;
  scans: number;
  is_unique: boolean;
  is_primary: boolean;
  is_unused: boolean;
}

export interface MonitoringIndexesResponse {
  indexes: IndexStatEntry[];
  restricted: boolean;
}

export interface SlowQueryEntry {
  query: string;
  calls: number;
  avg_ms: number;
  total_ms: number;
  min_ms: number;
  max_ms: number;
  rows: number;
  cache_hit_pct: number;
}

/** restricted=true when pg_stat_statements not installed or role lacks access */
export interface MonitoringQueriesResponse {
  queries: SlowQueryEntry[];
  restricted: boolean;
}

export interface ConnectionPoolStats {
  active: number;
  idle: number;
  idle_in_transaction: number;
  waiting_on_lock: number;
  total: number;
  max_connections: number;
}

export interface IndexRecommendation {
  title: string;
  reason: string;
  impact: "high" | "medium" | "low";
  sql: string;
  table: string;
  affected_queries: string[];
}

export interface RecommendationsResponse {
  connection_id: string;
  schema: string;
  recommendation_count: number;
  recommendations: IndexRecommendation[];
}

export interface ApplyRecommendationRequest {
  sql: string;
  label: string;
  apply_immediately: boolean;
}

// ── AI ────────────────────────────────────────────────────────────────────────

export interface AiStatusResponse {
  available: boolean;
  default_model: string;
  thinking_model: string;
}

export interface AiQuotaResponse {
  tier: string;
  daily_limit: number;
  used_today: number;
  remaining: number;
  unlimited: boolean;
  resets_at: string;
}

/**
 * SSE event types for /ai/{id}/sql and /ai/{id}/explain
 * Schema must be synced first — returns 400 if cache not ready.
 */
export type AiStreamEvent =
  | { type: "chunk"; text: string }
  | { type: "done" }
  | { type: "error"; error: string };

export interface AiSqlRequest {
  natural_language: string;
  use_thinking_model: boolean;
}

export interface AiExplainRequest {
  sql: string;
  use_thinking_model: boolean;
}

export interface AiOptimizeRequest {
  sql: string;
  use_thinking_model: boolean;
}

export interface AiOptimizeSuggestions {
  indexes: string[];
  rewrites: Array<{
    original: string;
    improved: string;
    reason: string;
  }>;
  warnings: string[];
}

export interface AiOptimizeResponse {
  suggestions: AiOptimizeSuggestions;
  model_used: string;
}

// ── Billing ───────────────────────────────────────────────────────────────────

export type BillingCurrency = "NGN" | "USD";

export type BillingTier =
  | "explorer"
  | "builder"
  | "team"
  | "mega_team"
  | "enterprise";

export interface PlanPrice {
  amount_minor: number; // smallest unit (kobo / cents)
  display: string; // e.g. "₦17,000" / "$12.00"
  currency: BillingCurrency;
}

export interface PlanLimits {
  connections: number;
  backups: number;
  backup_retention_days: number;
  workspace_members: number;
  saved_queries: number;
  ai_requests_per_day: number;
  streaming_rows: number;
  query_timeout_seconds: number;
  [key: string]: number;
}

export interface Plan {
  tier: BillingTier;
  prices: Record<BillingCurrency, PlanPrice>;
  limits: PlanLimits;
  features: string[];
}

export interface PlansResponse {
  supported_currencies: BillingCurrency[];
  plans: Plan[];
}

export interface BillingStatusResponse {
  tier: BillingTier;
  workspace_id: string;
  status: "active" | "cancelled" | "past_due";
  billing_currency: BillingCurrency;
  current_period_end: string;
  cancelled_at: string | null;
}

export interface CheckoutRequest {
  tier: BillingTier;
  currency: BillingCurrency;
  redirect_url: string;
  /** Required for team/mega_team/enterprise — actor must be owner/admin */
  workspace_id?: string | null;
}

export interface CheckoutResponse {
  payment_link: string;
  tx_ref: string;
  amount: number;
  amount_display: string;
  currency: BillingCurrency;
}

export interface BillingLimitsResponse {
  tier: BillingTier;
  limits: PlanLimits;
  features: string[];
}

export interface InvoiceEntry {
  id: string;
  amount_minor: number;
  amount_display: string;
  currency: BillingCurrency;
  status: "successful" | "failed" | "pending";
  tier: BillingTier;
  created_at: string;
}

export interface InvoicesResponse {
  invoices: InvoiceEntry[];
}

// ── Notifications ─────────────────────────────────────────────────────────────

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

export interface NotificationEntry {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  action_url: string | null;
  read: boolean;
  /** Pinned items always sort to top */
  is_pinned: boolean;
  created_at: string;
  deleted_at: string | null;
}

export interface NotificationsListResponse
  extends Array<NotificationEntry> {}

export interface UnreadCountResponse {
  unread: number;
}

export interface MarkReadResponse {
  read: true;
}

export interface PinResponse {
  is_pinned: boolean;
}

/**
 * Soft-delete (archive). Reversible.
 * UI: Show toast with "Undo" button that calls /restore within ~5s.
 */
export interface ArchiveNotificationResponse {
  archived: true;
}

export interface RestoreNotificationResponse {
  restored: true;
}

// ── Admin ─────────────────────────────────────────────────────────────────────

export interface AdminUserEntry {
  id: string;
  email: string;
  tier: string;
  is_active: boolean;
  created_at: string;
  [key: string]: unknown;
}

export interface AdminUsersListResponse {
  users: AdminUserEntry[];
  total: number;
  limit: number;
  offset: number;
}

export interface AdminPlatformStats {
  users: {
    total: number;
    new_last_30_days: number;
    by_tier: Record<string, number>;
  };
  connections: number;
  backups: number;
  migrations_applied: number;
}

export interface AuditLogEntry {
  id: string;
  user_id: string;
  action: string; // e.g. "table_row.update"
  resource_type: string;
  resource_id: string;
  diff: { before: unknown; after: unknown };
  ip_address: string;
  created_at: string;
}

export interface AuditLogResponse {
  logs: AuditLogEntry[];
}

export interface AdminSetTierRequest {
  tier: string;
}

export interface AdminBanRequest {
  ban: boolean;
}

export interface AdminSetFlagRequest {
  flag_name: string;
  user_id: string;
  enabled: boolean;
  ttl_days: number;
}

// ── System ────────────────────────────────────────────────────────────────────

export interface HealthResponse {
  status: "ok";
  env: string;
}

export interface ReadinessResponse {
  status: "ok" | "degraded";
  checks: {
    database: string;
    redis: string;
  };
  version?: string;
  environment?: string;
}
