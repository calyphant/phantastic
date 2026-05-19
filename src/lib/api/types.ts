export type UUID = string;
export type ISODateTime = string;

export type ApiContentType =
  | "application/json"
  | "text/plain"
  | "text/event-stream"
  | "application/octet-stream";

export interface ApiResponseHeaders {
  "X-Request-ID"?: string;
  "X-Process-Time"?: string;
  "Content-Type"?: string;
}

export type AuthMode = "api_key" | "jwt_access_token" | "share_link_token";

export type Tier = "explorer" | "builder" | "team" | "mega_team" | "enterprise";
export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
export type RetryableMethod = HttpMethod | "HEAD" | "OPTIONS";
export type ApiErrorCode =
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "UNAUTHENTICATED"
  | "CONFLICT"
  | "TIER_LIMIT_EXCEEDED"
  | "RATE_LIMITED"
  | "DATABASE_UNREACHABLE"
  | "INTERNAL_ERROR"
  | "READ_ONLY_CONNECTION"
  | "INSUFFICIENT_PRIVILEGES"
  | "HTTP_ERROR"
  | "TRANSPORT_ERROR"
  | "ABORTED"
  | string;

export interface ApiError {
  error: string;
  code: ApiErrorCode;
  detail?: unknown;
  request_id?: UUID;
}

export interface ResponseMeta {
  status: number;
  requestId?: string;
  processTimeMs?: string;
  contentType?: string | null;
  headers: Headers;
}

export type MessageLevel = "success" | "info" | "warning" | "error";

export type DiagnosticStatus = MessageLevel;

export interface AdminDiagnosticCheck {
  check_id: string;
  status: DiagnosticStatus;
  message: string;
  duration_ms: number;
  details: Record<string, unknown>;
}

export interface AdminDiagnosticsOverviewResponse {
  overall_status: DiagnosticStatus;
  generated_at: string;
  checks: AdminDiagnosticCheck[];
}

export type AdminDiagnosticsSingleResponse = AdminDiagnosticCheck;

export type AdminDiagnosticsFailureKind =
  | "not_found"
  | "insufficient_privileges"
  | "validation_error"
  | "unknown";

export type DiagnosticsHandshakeWarningCode =
  | "missing_generated_at"
  | "invalid_generated_at"
  | "missing_overall_status"
  | "invalid_overall_status"
  | "checks_not_array"
  | "invalid_check_id"
  | "invalid_check_status"
  | "invalid_check_message"
  | "invalid_check_duration"
  | "missing_check_details"
  | "non_object_check_details"
  | "content_type_mismatch"
  | "missing_content_type_header";

export interface DiagnosticsHandshakeWarning {
  code: DiagnosticsHandshakeWarningCode;
  message: string;
  path: string;
}

export interface DiagnosticsHandshakeReport {
  valid: boolean;
  warnings: DiagnosticsHandshakeWarning[];
}

export type AdminDiagnosticHealth = "healthy" | "degraded" | "failing";

export interface AdminUserSummary {
  id: UUID;
  email: string;
  full_name: string | null;
  tier: Tier;
  is_active: boolean;
  is_verified: boolean;
  is_superadmin: boolean;
  created_at: ISODateTime;
}

export interface AdminUserDetails extends AdminUserSummary {
  preferences: Record<string, unknown>;
}

export interface AdminUsersQuery {
  search?: string;
  tier?: Tier;
  is_active?: boolean;
  limit?: number;
  offset?: number;
}

export interface AdminUsersResponse {
  users: AdminUserSummary[];
  total: number;
  limit: number;
  offset: number;
}

export interface AdminSetTierRequest {
  tier: Tier;
}

export interface AdminSetTierResponse {
  tier: Tier;
}

export interface AdminBanRequest {
  ban: boolean;
}

export interface AdminBanResponse {
  banned: boolean;
}

export interface AdminVerifyResponse {
  verified: boolean;
}

export interface AdminStatsResponse {
  users: {
    total: number;
    new_last_30_days: number;
    by_tier: Partial<Record<Tier, number>>;
  };
  connections: number;
  backups: number;
  migrations_applied: number;
}

export interface AdminAuditQuery {
  filter_user_id?: string;
  action?: string;
  limit?: number;
  offset?: number;
}

export interface AdminAuditLog {
  id: UUID;
  user_id: UUID;
  action: string;
  resource_type: string;
  resource_id: string;
  diff: { before: Record<string, unknown>; after: Record<string, unknown> };
  ip_address: string;
  created_at: ISODateTime;
}

export interface AdminAuditResponse {
  logs: AdminAuditLog[];
}

export interface AdminSetFlagRequest {
  flag_name: string;
  user_id: UUID;
  enabled: boolean;
  ttl_days?: number;
}

export interface AdminSetFlagResponse {
  set: boolean;
  flag: string;
  user_id: UUID;
  enabled: boolean;
}

export interface AdminRemoveFlagResponse {
  removed: true;
}

export interface AdminValidationResult {
  valid: boolean;
  errors: string[];
}

export type AdminFailureKind =
  | "validation_error"
  | "not_found"
  | "insufficient_privileges"
  | "cannot_ban_superadmin"
  | "unknown";

export interface SystemHealthResponse {
  status: "ok";
  env: string;
}

export type SystemReadinessStatus = "ok" | "degraded";

export interface SystemReadinessChecks {
  database: string;
  redis: string;
  [checkName: string]: string;
}

export interface SystemReadinessResponse {
  status: SystemReadinessStatus;
  checks: SystemReadinessChecks;
  version: string;
  environment: string;
}

export type SystemReadinessHealth = "healthy" | "degraded";

export type SystemFailureKind = "service_unavailable" | "unknown";

export interface ApiSuccess<T> {
  ok: true;
  level: Exclude<MessageLevel, "error">;
  data: T;
  meta: ResponseMeta;
}

export interface ApiFailure {
  ok: false;
  level: "error";
  error: ApiError;
  meta: ResponseMeta;
}

export type ApiResult<T> = ApiSuccess<T> | ApiFailure;

export interface ExportStatsHeaders {
  database?: string;
  tables?: number;
  views?: number;
  matViews?: number;
  enums?: number;
}

export interface BlobDownloadAnalysis {
  ok: boolean;
  filename: string;
  usedFallbackFilename: boolean;
  contentType?: string | null;
  expectedContentTypes?: string[];
  warnings: string[];
  stats?: ExportStatsHeaders;
  requestId?: string;
}

export interface BlobDownloadOptions {
  expectedContentTypes?: string[];
  appendAnchorToDom?: boolean;
  onAnalysis?: (analysis: BlobDownloadAnalysis) => void;
}

export type SqlStatementType =
  | "select"
  | "insert"
  | "update"
  | "delete"
  | "merge"
  | "values"
  | "with"
  | "ddl"
  | "unknown";

export type AiTask =
  | "query_explain"
  | "query_optimize"
  | "table_explain"
  | "schema_assist"
  | "result_analyze"
  | "error_fix";

export type AiSurface = "query" | "table" | "schema" | "results" | "error" | "unknown";

export interface AiTaskSafety {
  mode: "read_only_assistant";
  allow_execution: false;
  allow_destructive_sql: false;
}

export interface AiTaskContext {
  sql?: string;
  schema_snapshot?: Record<string, unknown>;
  table_profile?: Record<string, unknown>;
  sample_rows?: unknown[];
  execution_plan?: Record<string, unknown>;
  runtime_metrics?: Record<string, unknown>;
  error_payload?: Record<string, unknown>;
  user_constraints?: Record<string, unknown>;
}

export interface AiTaskRequest {
  contract_version: "ai.v1";
  task: AiTask;
  intent: string;
  context: AiTaskContext;
  safety: AiTaskSafety;
  use_thinking_model?: boolean;
}

export type AiStructuredSchemaChangeAction =
  | "create_table"
  | "alter_table"
  | "add_column"
  | "alter_column"
  | "drop_column"
  | "create_index"
  | "drop_index"
  | "add_constraint"
  | "drop_constraint"
  | "create_policy"
  | "alter_policy"
  | "drop_policy"
  | "enable_rls"
  | "disable_rls"
  | "install_extension"
  | "create_enum"
  | "alter_enum"
  | "import_schema"
  | (string & {});

export type AiSchemaChangePayload = Record<string, unknown>;

export interface AiStructuredSchemaChangeRequest extends SchemaChangeCompatibilityFields {
  intent: string;
  action?: AiStructuredSchemaChangeAction;
  schema_name?: string;
  migration_label?: string | null;
  payload?: AiSchemaChangePayload;
  context?: AiSchemaChangePayload;
  use_thinking_model?: boolean;
}

export interface AiSqlMigrationRequest extends SchemaChangeCompatibilityFields {
  label: string;
  migration_label?: string | null;
  sql: string;
  up_sql?: string;
  down_sql?: string;
  original_prompt?: string;
  ai_explanation?: string;
  advisory_conflict_explanation?: string;
  conflict_explanation?: string;
}

export interface AiTaskResponseMeta {
  model_used?: string;
  request_id?: string;
  latency_ms?: number;
  workspace_id?: string;
  connection_id?: string;
  context_bytes?: number;
  task?: AiTask;
  surface?: AiSurface;
  parity_metric_key?: string;
  [key: string]: unknown;
}

export interface AiTaskResponse {
  contract_version: "ai.v1";
  task: AiTask;
  summary: string;
  analysis?: string;
  evidence?: unknown[];
  warnings?: string[];
  assumptions?: string[];
  suggested_actions?: Array<Record<string, unknown>>;
  confidence?: {
    level?: MessageLevel | "low" | "medium" | "high";
    reason?: string;
    [key: string]: unknown;
  };
  safety?: {
    execution_performed?: boolean;
    destructive_possible?: boolean;
    [key: string]: unknown;
  };
  meta?: AiTaskResponseMeta;
  [key: string]: unknown;
}

export interface AiTaskStreamOptions extends AiStreamOptions {
  strictContractVersion?: boolean;
}

export interface ExplainEligibility {
  statementType: SqlStatementType;
  isDmlExplainable: boolean;
  reason?: string;
}

export interface RetryPolicy {
  attempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  retryOnStatuses?: number[];
  retryOnMethods?: RetryableMethod[];
}

export interface AuthTokens {
  access_token: string;
  refresh_token: string;
  token_type: "bearer";
}

export interface AuthRegisterRequest {
  email: string;
  password: string;
  full_name?: string;
  plan?: string;
}

export interface AuthRegisterResponse {
  message: string;
  requires_verification: boolean;
}

export interface AuthVerifyEmailRequest {
  token: string;
}

export interface AuthResendVerificationRequest {
  email: string;
}

export interface AuthMessageResponse {
  message: string;
}

export interface AuthLoginRequest {
  email: string;
  password: string;
}

export interface AuthRefreshRequest {
  refresh_token?: string | null;
  workspace_id?: string;
}

export interface AuthForgotPasswordRequest {
  email: string;
}

export interface AuthResetPasswordRequest {
  token: string;
  new_password: string;
}

export interface AuthValidationResult {
  valid: boolean;
  errors: string[];
}

export type AuthFailureKind =
  | "invalid_credentials"
  | "requires_verification"
  | "inactive_account"
  | "invalid_refresh_token"
  | "token_invalid_or_expired"
  | "rate_limited"
  | "validation_error"
  | "unknown";

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface UserProfile {
  id: UUID;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  tier: Tier;
  is_verified: boolean;
  created_at: ISODateTime;
}

export interface NotificationSettings {
  email: boolean;
  in_app: boolean;
  security_alerts: boolean;
  team_activity: boolean;
  schema_migrations: boolean;
  backup_alerts: boolean;
  billing_alerts: boolean;
  platform_updates: boolean;
}

export interface UserPreferences {
  theme: "light" | "dark" | "system";
  default_schema: string;
  query_limit: number;
  auto_save_queries: boolean;
  show_row_counts: boolean;
  notifications: NotificationSettings;
}

export type UserProfileUpdateRequest = Partial<Pick<UserProfile, "full_name" | "avatar_url">>;

export type UserPreferencesPatch = Partial<UserPreferences>;

export interface UserPreferencesPatchRequest {
  updates: UserPreferencesPatch;
}

export interface UserApiKeysResponse {
  api_keys: ApiKeyPreview[];
}

export interface UserApiKeyCreateRequest {
  name: string;
  expires_at?: ISODateTime | null;
}

export interface UserValidationResult {
  valid: boolean;
  errors: string[];
}

export type UserFailureKind =
  | "unauthenticated"
  | "not_found"
  | "validation_error"
  | "rate_limited"
  | "forbidden"
  | "unknown";

export interface ApiKeyPreview {
  id: UUID;
  name: string;
  preview: string;
  last_used_at: ISODateTime | null;
  expires_at: ISODateTime | null;
  created_at: ISODateTime;
}

export interface ApiKeyCreated {
  id: UUID;
  name: string;
  key: string;
  preview: string;
  warning: string;
}

export type WorkspaceRole = "owner" | "admin" | "editor" | "viewer";

export interface Workspace {
  id: UUID;
  name: string;
  slug: string;
  subdomain: string | null;
  billing_tier: Tier;
  role?: WorkspaceRole;
  created_at?: ISODateTime;
}

export interface WorkspaceMember {
  user_id: UUID;
  role: WorkspaceRole;
  joined_at: ISODateTime;
}

export interface ShareLink {
  id: UUID;
  token: string;
  label: string;
  share_url: string;
  role: "viewer";
  expires_at: ISODateTime | null;
  max_uses: number | null;
  use_count: number;
  created_at: ISODateTime;
}

export interface TeamWorkspacesResponse {
  workspaces: Workspace[];
}

export interface TeamWorkspaceCreateRequest {
  name: string;
}

export interface TeamWorkspaceResolveResponse {
  workspace_id: UUID;
  subdomain: string;
  redirect_url: string;
}

export interface TeamWorkspaceSubdomainRequest {
  subdomain: string;
}

export interface TeamWorkspaceSubdomainResponse {
  updated: boolean;
  subdomain: string;
}

export interface TeamMembersResponse {
  members: WorkspaceMember[];
}

export interface TeamInviteRequest {
  email: string;
  role: WorkspaceRole;
}

export interface TeamInviteResponse {
  token: string;
  email: string;
  expires_at: ISODateTime;
}

export interface TeamAcceptInviteResponse {
  workspace_id: UUID;
  role: WorkspaceRole;
}

export interface TeamUpdateMemberRoleRequest {
  role: WorkspaceRole;
}

export interface TeamUpdateMemberRoleResponse {
  updated: boolean;
}

export interface TeamTransferOwnershipRequest {
  target_user_id: UUID;
}

export interface TeamTransferOwnershipResponse {
  transferred: boolean;
  workspace_id: UUID;
  new_owner: UUID;
}

export interface TeamShareLinkCreateRequest {
  label?: string;
  expires_in_days?: number | null;
  max_uses?: number | null;
}

export interface TeamShareLinksResponse {
  share_links: ShareLink[];
}

export interface TeamValidationResult {
  valid: boolean;
  errors: string[];
}

export type TeamFailureKind =
  | "not_found"
  | "insufficient_role"
  | "tier_limit"
  | "member_limit"
  | "rate_limited"
  | "invite_invalid"
  | "sole_owner_cannot_leave"
  | "validation_error"
  | "unknown";

export type CloudProvider =
  | "neon"
  | "supabase"
  | "railway"
  | "render"
  | "aws_rds"
  | "google_cloud_sql"
  | "azure"
  | "local"
  | "unknown"
  | (string & {});

export type ConnectionStatus = "active" | "sleeping" | "unreachable" | "error" | (string & {});

export interface ConnectionTestRequest {
  url: string;
}

export interface ConnectionCreateRequest {
  url: string;
  name: string;
  keep_alive_enabled?: boolean;
  keep_alive_interval_seconds?: number;
}

export interface ConnectionUpdateRequest {
  name?: string;
  keep_alive_enabled?: boolean;
  keep_alive_interval_seconds?: number;
}

export interface ConnectionListQuery {
  limit?: number;
  offset?: number;
}

export interface ConnectionPingResponse {
  success: boolean;
  message: string;
}

export interface ConnectionHeartbeatResponse {
  status: "acknowledged";
}

export type ConnectionFailureKind =
  | "not_found"
  | "keep_alive_forbidden"
  | "connection_conflict"
  | "invalid_connection_url"
  | "connection_test_failed"
  | "validation_error"
  | "rate_limited"
  | "unknown";

export interface ConnectionValidationResult {
  valid: boolean;
  errors: string[];
}

export interface ConnectionCapabilities {
  has_pgvector?: boolean;
  has_postgis?: boolean;
  has_pg_trgm?: boolean;
  has_uuid_ossp?: boolean;
  has_pg_stat_statements?: boolean;
  extensions?: string[];
  privileges?: {
    is_read_only: boolean;
    can_create_schema: boolean;
    can_manage_extensions: boolean;
    can_read_stats: boolean;
    current_role: string;
    missing_roles: string[];
    privilege_warnings: string[];
  };
}

export interface Connection {
  id: UUID;
  workspace_id: UUID;
  name: string;
  slug: string;
  host: string;
  port: number;
  database: string;
  pg_version: string;
  cloud_provider: CloudProvider;
  status: ConnectionStatus;
  last_connected_at: ISODateTime | null;
  keep_alive_enabled: boolean;
  keep_alive_interval_seconds: number;
  capabilities: ConnectionCapabilities;
  created_at: ISODateTime;
}

export interface ConnectionTestResultBase {
  success: boolean;
  cloud_provider?: CloudProvider;
  was_sleeping?: boolean;
  error: string | null;
}

export interface ConnectionTestResultSuccess extends ConnectionTestResultBase {
  success: true;
  host: string;
  port: number;
  database: string;
  pg_version: string;
  pg_version_num: number;
  capabilities: ConnectionCapabilities;
}

export interface ConnectionTestResultFailure extends ConnectionTestResultBase {
  success: false;
  host?: string;
  port?: number;
  database?: string;
  pg_version?: string;
  pg_version_num?: number;
  capabilities?: ConnectionCapabilities;
}

export type ConnectionTestResult = ConnectionTestResultSuccess | ConnectionTestResultFailure;

export type SchemaChangeApplyMode = "now" | "pending" | "review_required" | "background" | "queued";

export type SchemaChangeRiskBucket = "safe" | "normal" | "risky" | "destructive" | "security_sensitive";

export interface SchemaChangeConfirmationState {
  requires_confirmation: boolean;
  confirmed: boolean;
}

export interface SchemaChangeOperationContext {
  apply_mode?: SchemaChangeApplyMode | null;
  dry_run?: boolean;
}

export interface SchemaChangePolicyEvaluationInput extends SchemaChangeOperationContext {
  risk_bucket: SchemaChangeRiskBucket;
  confirmation: SchemaChangeConfirmationState;
}

export type SchemaChangePolicyDecisionStatus = "allow" | "warn" | "reject" | "requires_confirmation";

export interface SchemaChangePolicyDecision {
  status: SchemaChangePolicyDecisionStatus;
  reasons: string[];
  warnings: string[];
  requires_confirmation: boolean;
}

export type SchemaChangeStatus =
  | "applied"
  | "pending"
  | "queued"
  | "blocked"
  | "dependency-missing"
  | "needs-review"
  | "failed"
  | "applying"
  | "refresh-needed";

export type SchemaChangeRiskLevel =
  | "safe"
  | "normal"
  | "risky"
  | "destructive"
  | "security_sensitive"
  | (string & {});

export type SchemaChangeSourceDomain =
  | "schema"
  | "tables"
  | "policy"
  | "import"
  | "ai"
  | "diff"
  | "manual"
  | "backup"
  | "extension"
  | (string & {});

export type SchemaChangeConflictSeverity =
  | "informational"
  | "requires_ordering"
  | "requires_review"
  | "hard_block"
  | (string & {});

export interface SchemaChangeRegistrationMetadata {
  source_domain?: SchemaChangeSourceDomain | null;
  source_action?: string | null;
  intent?: Record<string, unknown> | null;
  affected_objects?: SchemaChangeAffectedObject[];
  risk_level?: SchemaChangeRiskLevel | null;
  risk_reasons?: string[];
  base_schema_epoch?: number | null;
  extensions_required?: string[];
  generated_sql_preview?: boolean;
  rollback_available?: boolean;
  confirmation_required?: boolean;
  created_from_visual_intent?: boolean;
  backup_id?: UUID | string | null;
}

export interface SchemaChangeCompatibilityFields {
  apply_mode?: SchemaChangeApplyMode | null;
  base_schema_epoch?: number | null;
  base_table_epoch?: number | null;
  base_object_epochs?: ObjectSchemaEpoch[];
  confirmed?: boolean;
  confirm_token?: string | null;
  migration_label?: string | null;
  dry_run?: boolean;
}

export interface SchemaChangeAffectedObject {
  type: string;
  schema_name?: string | null;
  table_name?: string | null;
  name?: string | null;
  operation?: string | null;
  [key: string]: unknown;
}

export interface SchemaChangeConfirmationChallenge {
  required: boolean;
  token: string | null;
  reason?: string | null;
  risk_level?: SchemaChangeRiskLevel | null;
  expires_at?: ISODateTime | null;
  preview_checksum?: string | null;
  required_phrase?: string | null;
  affected_objects?: SchemaChangeAffectedObject[];
  message?: string | null;
  action_identity?: string | null;
  [key: string]: unknown;
}

export interface SchemaChangeWarning {
  code: string;
  message?: string;
  extensions?: string[];
  [key: string]: unknown;
}

export interface SchemaChangeConflict {
  code?: string;
  severity?: SchemaChangeConflictSeverity | string;
  message?: string;
  affected_objects?: SchemaChangeAffectedObject[];
  options?: SchemaChangeConflictOption[];
  [key: string]: unknown;
}

export interface SchemaChangeNextAction {
  code: string;
  label?: string;
  message?: string;
  target?: string;
  [key: string]: unknown;
}

export interface ObjectSchemaEpoch {
  schema_name: string;
  table_name?: string | null;
  object_type: string;
  object_name: string;
  epoch: number;
}

export interface ApplyLeaseState {
  applying: boolean;
  migration_id: UUID | null;
  migration_version: string | null;
  migration_label?: string | null;
  started_at: ISODateTime | null;
  user_id: UUID | null;
  is_current_migration?: boolean;
  [key: string]: unknown;
}

export interface RowWriteEpochFields {
  base_schema_epoch?: number | null;
  base_table_epoch?: number | null;
  base_object_epochs?: ObjectSchemaEpoch[];
}

export interface SchemaEpochsResponse {
  schema_name?: string | null;
  table_name?: string | null;
  object_type?: string | null;
  object_name?: string | null;
  schema_epoch: number;
  object_schema_epochs: ObjectSchemaEpoch[];
  pending_schema_changes?: Array<Record<string, unknown>>;
  current_schema_epoch?: number | null;
  current_table_epoch?: number | null;
}

export interface SchemaEpochsQuery {
  schema_name?: string;
  table_name?: string;
  object_type?: string;
  object_name?: string;
}

export interface PendingSchemaChange {
  id?: UUID | string | null;
  migration_id?: UUID | string | null;
  migration_version?: string | null;
  migration_label?: string | null;
  predecessor_migration_id?: UUID | string | null;
  predecessor_migration_version?: string | null;
  predecessor_migration_label?: string | null;
  blocker_id?: UUID | string | null;
  blocker_version?: string | null;
  blocker_label?: string | null;
  schema_name?: string | null;
  table_name?: string | null;
  object_type?: string | null;
  object_name?: string | null;
  conflict_severity?: SchemaChangeConflictSeverity | string | null;
  conflict_options?: SchemaChangeConflictOption[];
  conflict_codes?: string[];
  risk_level?: SchemaChangeRiskLevel | null;
  affected_objects?: SchemaChangeAffectedObject[];
  status?: SchemaChangeStatus | string | null;
  source_domain?: string | null;
  source_action?: string | null;
  parent_id?: UUID | string | null;
  series_id?: UUID | string | null;
  base_schema_epoch?: number | null;
  extensions_required?: string[];
  extension_name?: string | null;
  message?: string | null;
  [key: string]: unknown;
}

export interface PendingSchemaChangesResponse {
  pending_schema_changes: PendingSchemaChange[];
  total?: number;
  risk_summary?: Record<string, unknown>;
  conflict_summary?: Record<string, unknown>;
}

export interface SchemaChangeResult {
  status: SchemaChangeStatus;
  code?: string | null;
  message?: string | null;
  migration_id?: UUID | null;
  migration_version?: string | null;
  migration_label?: string | null;
  parent_id?: UUID | null;
  series_id?: UUID | null;
  sql?: string[];
  affected_objects?: SchemaChangeAffectedObject[];
  risk_level?: SchemaChangeRiskLevel;
  risk_reasons?: string[];
  conflicts?: SchemaChangeConflict[];
  conflict_severity?: SchemaChangeConflictSeverity | string | null;
  conflict_options?: SchemaChangeConflictOption[];
  conflict_codes?: string[];
  warnings?: SchemaChangeWarning[];
  source_domain?: string | null;
  source_action?: string | null;
  intent?: Record<string, unknown> | null;
  generated_sql_preview?: boolean;
  rollback_available?: boolean;
  confirmation_required?: boolean;
  created_from_visual_intent?: boolean;
  backup_id?: UUID | string | null;
  next_actions?: SchemaChangeNextAction[];
  requires_confirmation?: boolean;
  confirm_token?: string | null;
  confirmation?: SchemaChangeConfirmationChallenge | null;
  extensions_required?: string[];
  applied?: boolean;
  schema_epoch?: number | null;
  object_schema_epochs?: ObjectSchemaEpoch[];
  pending_predecessor_count?: number;
  apply_lease_state?: ApplyLeaseState | null;
  current_schema_epoch?: number | null;
  client_schema_epoch?: number | null;
  [key: string]: unknown;
}

export interface MigrationValidationResponse {
  syntax_valid: boolean;
  validation_error: string | null;
}

export type MigrationApplyStatusResponse = ApplyLeaseState;

export type HttpMigrationGeneratedBy = "manual" | "diff" | "ai";

export interface SqlPreviewResponse extends Partial<SchemaChangeResult> {
  sql?: string[];
  dry_run?: boolean;
  error?: string | null;
  requires_confirmation?: boolean;
  confirm_token?: string | null;
  confirmation?: SchemaChangeConfirmationChallenge | null;
  message?: string | null;
  extensions_required?: string[];
  migration_id?: UUID | null;
  migration_version?: string | null;
  migration_label?: string | null;
}

export type ImportInitStatus = "ready_for_chunks" | "schema_changes_required";

export interface ImportSchemaChangeOffer {
  kind: string;
  label?: string;
  blocking: boolean;
  registration?: SchemaChangeResult | null;
  missing_column_definitions?: string[];
  [key: string]: unknown;
}

export interface ImportInitRequest extends SchemaChangeCompatibilityFields {
  table_name: string;
  schema_name?: string;
  columns: string[];
  total_expected_rows?: number;
  column_definitions?: CreateTableRequest["columns"];
  post_import_indexes?: CreateTableRequest["indexes"];
}

export interface ImportInitResponse {
  import_session_id: string | null;
  chunk_size_limit: number;
  status: ImportInitStatus;
  message?: string;
  required_schema_changes?: ImportSchemaChangeOffer[];
  optional_schema_changes?: ImportSchemaChangeOffer[];
  schema_epoch_metadata?: {
    schema_epoch: number;
    object_schema_epochs: Array<Record<string, unknown>>;
    pending_schema_changes: Array<Record<string, unknown>>;
  };
}

export interface ImportReadinessViewModel {
  status: ImportInitStatus | null;
  schemaChangesRequired: boolean;
  requiredSchemaChanges: ImportSchemaChangeOffer[];
  optionalSchemaChanges: ImportSchemaChangeOffer[];
  hasBlockingRequiredSchemaChanges: boolean;
  schemaEpochMetadata: ImportInitResponse["schema_epoch_metadata"] | null;
}

export type SchemaChangeWarningWire =
  | string
  | (Partial<SchemaChangeWarning> & Record<string, unknown>);

export type SchemaChangeNextActionWire =
  | SchemaChangeNextAction
  | (Partial<SchemaChangeNextAction> & Record<string, unknown>);

export type SchemaChangeAffectedObjectWire =
  | SchemaChangeAffectedObject
  | (Partial<SchemaChangeAffectedObject> & Record<string, unknown>);

export type SchemaChangeConflictWire =
  | SchemaChangeConflict
  | (Partial<SchemaChangeConflict> & Record<string, unknown>);

export type ObjectSchemaEpochWire =
  | ObjectSchemaEpoch
  | (Partial<ObjectSchemaEpoch> & Record<string, unknown>);

export type ApplyLeaseStateWire =
  | ApplyLeaseState
  | (Partial<ApplyLeaseState> & Record<string, unknown>);

export interface VisualMigrationContractResponse {
  status?: SchemaChangeStatus | string | null;
  code?: string | null;
  message?: string | null;
  sql?: string | string[] | null;
  dry_run?: boolean | null;
  error?: string | null;
  migration_id?: UUID | string | null;
  migration_version?: string | null;
  version?: string | null;
  migration_label?: string | null;
  label?: string | null;
  parent_id?: UUID | string | null;
  series_id?: UUID | string | null;
  pending_predecessor_count?: number | null;
  affected_objects?: SchemaChangeAffectedObjectWire[] | null;
  risk_level?: SchemaChangeRiskLevel | string | null;
  risk_reasons?: string[] | null;
  conflicts?: SchemaChangeConflictWire[] | null;
  warnings?: SchemaChangeWarningWire[] | null;
  health_checks?: SchemaChangeWarningWire[] | null;
  next_actions?: SchemaChangeNextActionWire[] | null;
  apply_lease_state?: ApplyLeaseStateWire | null;
  requires_confirmation?: boolean | null;
  confirm_token?: string | null;
  confirmation?: SchemaChangeConfirmationChallenge | null;
  extensions_required?: string[] | null;
  applied?: boolean | null;
  schema_epoch?: number | null;
  object_schema_epochs?: ObjectSchemaEpoch[] | null;
  current_schema_epoch?: number | null;
  client_schema_epoch?: number | null;
  current_table_epoch?: number | null;
  client_table_epoch?: number | null;
  changed_columns?: string[] | null;
  affected_columns?: string[] | null;
  changed_objects?: SchemaChangeAffectedObjectWire[] | null;
  stale_scope?: string | null;
  schema_epoch_metadata?: VisualMigrationEpochMetadataWire | null;
  required_schema_changes?: ImportSchemaChangeOfferWire[] | null;
  optional_schema_changes?: ImportSchemaChangeOfferWire[] | null;
  advisory_conflict_explanation?: string | null;
  advisory_only?: boolean | null;
  parser_fallback_objects?: SchemaChangeAffectedObjectWire[] | null;
  apply_mode?: SchemaChangeApplyMode | string | null;
  [key: string]: unknown;
}

export interface VisualMigrationEpochMetadataWire {
  schema_epoch?: number | null;
  object_schema_epochs?: ObjectSchemaEpochWire[] | null;
  pending_schema_changes?: Array<Record<string, unknown>> | null;
  [key: string]: unknown;
}

export type ImportSchemaChangeOfferWire =
  | ImportSchemaChangeOffer
  | (Partial<ImportSchemaChangeOffer> & {
      kind?: string;
      blocking?: boolean;
      registration?: SchemaChangeResult | null;
      missing_column_definitions?: string[];
      [key: string]: unknown;
    });

export interface VisualMigrationIdentityView {
  migration_id: UUID | null;
  migration_version: string | null;
  migration_label: string | null;
  parent_id: UUID | null;
  series_id: UUID | null;
  pending_predecessor_count: number | null;
}

export interface VisualMigrationRiskView {
  risk_level: SchemaChangeRiskLevel | null;
  risk_reasons: string[];
}

export interface VisualMigrationEpochMetadata {
  schema_epoch: number | null;
  object_schema_epochs: ObjectSchemaEpoch[];
  pending_schema_changes: Array<Record<string, unknown>>;
}

export interface VisualMigrationEpochState {
  schema_epoch: number | null;
  object_schema_epochs: ObjectSchemaEpoch[];
  current_schema_epoch: number | null;
  client_schema_epoch: number | null;
  current_table_epoch: number | null;
  client_table_epoch: number | null;
  changed_columns: string[];
  affected_columns: string[];
  changed_objects: SchemaChangeAffectedObject[];
  stale_scope: string | null;
  schema_epoch_metadata: VisualMigrationEpochMetadata | null;
}

export interface VisualMigrationImportOffersView {
  required_schema_changes: ImportSchemaChangeOffer[];
  optional_schema_changes: ImportSchemaChangeOffer[];
}

export interface VisualMigrationAiAdvisoryView {
  advisory_conflict_explanation: string | null;
  advisory_only: boolean | null;
  parser_fallback_objects: SchemaChangeAffectedObject[];
}

export interface CanonicalSchemaChangeResult {
  status: SchemaChangeStatus | null;
  code: string | null;
  message: string | null;
  sql: string[];
  dry_run: boolean | null;
  error: string | null;
  migration_id: UUID | null;
  migration_version: string | null;
  migration_label: string | null;
  parent_id: UUID | null;
  series_id: UUID | null;
  pending_predecessor_count: number | null;
  affected_objects: SchemaChangeAffectedObject[];
  risk_level: SchemaChangeRiskLevel | null;
  risk_reasons: string[];
  conflicts: SchemaChangeConflict[];
  warnings: SchemaChangeWarning[];
  next_actions: SchemaChangeNextAction[];
  apply_lease_state: ApplyLeaseState | null;
  requires_confirmation: boolean;
  confirm_token: string | null;
  confirmation: SchemaChangeConfirmationChallenge | null;
  extensions_required: string[];
  applied: boolean | null;
  epochs: VisualMigrationEpochState;
  required_schema_changes: ImportSchemaChangeOffer[];
  optional_schema_changes: ImportSchemaChangeOffer[];
  advisory_conflict_explanation: string | null;
  advisory_only: boolean | null;
  parser_fallback_objects: SchemaChangeAffectedObject[];
}

export type SchemaChangeDisposition =
  | "empty"
  | "preview"
  | "applied"
  | "registered"
  | "pending"
  | "queued"
  | "needs-review"
  | "blocked"
  | "applying"
  | "failed"
  | "refresh-needed";

export type SchemaChangeRenderer = "SchemaChangeStatePanel";

export interface VisualMigrationViewModel {
  status: SchemaChangeStatus | null;
  code: string | null;
  message: string | null;
  identity: VisualMigrationIdentityView;
  sql: string[];
  dry_run: boolean | null;
  error: string | null;
  risk: VisualMigrationRiskView;
  affected_objects: SchemaChangeAffectedObject[];
  conflicts: SchemaChangeConflict[];
  warnings: SchemaChangeWarning[];
  next_actions: SchemaChangeNextAction[];
  lease_state: ApplyLeaseState | null;
  requires_confirmation: boolean;
  confirm_token: string | null;
  confirmation: SchemaChangeConfirmationChallenge | null;
  extensions_required: string[];
  applied: boolean | null;
  epochs: VisualMigrationEpochState;
  stale_schema: {
    current_schema_epoch: number | null;
    client_schema_epoch: number | null;
    current_table_epoch: number | null;
    client_table_epoch: number | null;
    changed_columns: string[];
    affected_columns: string[];
    changed_objects: SchemaChangeAffectedObject[];
    stale_scope: string | null;
  };
  import_offers: VisualMigrationImportOffersView;
  ai_advisory: VisualMigrationAiAdvisoryView;
  state: {
    is_applied: boolean;
    is_blocked: boolean;
    is_queued_or_applying: boolean;
    must_not_treat_as_applied: boolean;
    schema_may_have_changed: boolean;
    should_render_state: boolean;
    requires_review: boolean;
    requires_schema_refresh: boolean;
  };
}

export interface SchemaChangeControllerState {
  raw: VisualMigrationContractResponse;
  canonical: CanonicalSchemaChangeResult;
  view: VisualMigrationViewModel;
  renderer: SchemaChangeRenderer;
  should_render: boolean;
  disposition: SchemaChangeDisposition;
  status: SchemaChangeStatus | null;
  code: string | null;
  migration_id: UUID | null;
  risk_level: SchemaChangeRiskLevel | null;
  conflicts: SchemaChangeConflict[];
  warnings: SchemaChangeWarning[];
  next_actions: SchemaChangeNextAction[];
  requires_confirmation: boolean;
  apply_lease_state: ApplyLeaseState | null;
  epochs: VisualMigrationEpochState;
  flags: {
    is_applied: boolean;
    must_not_treat_as_applied: boolean;
    is_registered: boolean;
    is_idempotent_replay: boolean;
    is_blocked: boolean;
    is_queued_or_applying: boolean;
    requires_review: boolean;
    requires_schema_refresh: boolean;
    schema_may_have_changed: boolean;
  };
}

export type SchemaPolicyCommand = "ALL" | "SELECT" | "INSERT" | "UPDATE" | "DELETE";

export type SchemaPolicyMode = "PERMISSIVE" | "RESTRICTIVE";

export type SchemaPolicyExpressionOperator =
  | "AND"
  | "OR"
  | "NOT"
  | "="
  | "!="
  | ">"
  | ">="
  | "<"
  | "<="
  | "IS NULL"
  | "IS NOT NULL"
  | "IN";

export type SchemaPolicyOperandKind =
  | "column"
  | "literal"
  | "auth_uid"
  | "auth_jwt_claim"
  | "current_user"
  | "current_role";

export type SchemaPolicySource = "visual_editor" | "database" | (string & {});

export type SchemaSecurityDecreasingOperation =
  | "DISABLE ROW LEVEL SECURITY"
  | "NO FORCE ROW LEVEL SECURITY"
  | "DROP POLICY"
  | (string & {});

export interface SchemaPolicyCapabilities {
  policy_commands: SchemaPolicyCommand[];
  policy_modes: SchemaPolicyMode[];
  expression_operators: SchemaPolicyExpressionOperator[];
  operand_kinds: SchemaPolicyOperandKind[];
  limits: {
    max_expression_depth: number;
    jwt_claim_max_length: number;
    literal_string_max_length: number;
  };
  features: {
    table_bundle_create: boolean;
    rls_toggle: boolean;
    policy_crud: boolean;
    visual_metadata_round_trip: boolean;
    save_as_migration: boolean;
    dry_run_preview: boolean;
    [feature: string]: boolean;
  };
  security_decreasing_operations_require_confirmation: SchemaSecurityDecreasingOperation[];
  routes: {
    create_table_bundle: string;
    list_policies: string;
    create_policy: string;
    alter_policy: string;
    drop_policy: string;
    enable_rls: string;
    disable_rls: string;
    force_rls: string;
    no_force_rls: string;
    [route: string]: string;
  };
}

export type SchemaPolicyOperand =
  | { kind: "column"; column: string }
  | { kind: "literal"; value: unknown }
  | { kind: "auth_uid" }
  | { kind: "auth_jwt_claim"; claim: string }
  | { kind: "current_user" }
  | { kind: "current_role" };

export type SchemaPolicyExpression =
  | SchemaPolicyOperand
  | {
      operator: Exclude<SchemaPolicyExpressionOperator, "NOT" | "IS NULL" | "IS NOT NULL" | "IN">;
      left: SchemaPolicyExpression;
      right: SchemaPolicyExpression;
    }
  | {
      operator: "NOT";
      expression: SchemaPolicyExpression;
    }
  | {
      operator: "IS NULL" | "IS NOT NULL";
      left: SchemaPolicyExpression;
    }
  | {
      operator: "IN";
      left: SchemaPolicyExpression;
      right: SchemaPolicyOperand[];
    };

export interface SchemaRlsState {
  enabled: boolean;
  forced: boolean;
}

export interface SchemaPolicyAst {
  name: string;
  command: SchemaPolicyCommand;
  mode?: SchemaPolicyMode;
  roles?: string[];
  using?: SchemaPolicyExpression | null;
  with_check?: SchemaPolicyExpression | null;
}

export interface SchemaPolicyDefinition {
  name: string;
  command: SchemaPolicyCommand;
  mode: SchemaPolicyMode;
  roles: string[];
  using?: SchemaPolicyExpression | null;
  with_check?: SchemaPolicyExpression | null;
}

export interface SchemaPolicy {
  name: string;
  command: SchemaPolicyCommand;
  roles: string[];
  permissive: SchemaPolicyMode;
  using: string | null;
  with_check: string | null;
  source: SchemaPolicySource;
  editable_visual: boolean;
  policy_ast?: SchemaPolicyAst | null;
  metadata_sql_hash?: string | null;
  metadata_updated_at?: ISODateTime | null;
}

export interface SchemaPoliciesResponse {
  rls: SchemaRlsState;
  policies: SchemaPolicy[];
  total: number;
}

export interface SchemaOperationOptions extends SchemaChangeCompatibilityFields {
  migration_label?: string | null;
}

export type SchemaConfirmableOperationOptions = SchemaOperationOptions;

export interface SchemaRlsOperationRequest extends SchemaConfirmableOperationOptions {
  schema_name?: string;
}

export interface SchemaPolicyCreateRequest extends SchemaOperationOptions {
  schema_name?: string;
  policy: SchemaPolicyDefinition;
}

export interface SchemaPolicyAlterRequest extends SchemaOperationOptions {
  schema_name?: string;
  new_name?: string;
  roles?: string[];
  using?: SchemaPolicyExpression | null;
  with_check?: SchemaPolicyExpression | null;
}

export interface SchemaPolicyDropRequest extends SchemaConfirmableOperationOptions {
  schema_name?: string;
}

export interface SchemaBundleColumn {
  name: string;
  data_type: string;
  nullable?: boolean;
  default?: string | null;
  primary_key?: boolean;
  unique?: boolean;
  check?: { operator: string; value?: unknown } | null;
  references?: string | null;
  comment?: string | null;
  vector_dimensions?: number | null;
}

export interface SchemaBundleForeignKey {
  name: string;
  columns: string[];
  ref_table: string;
  ref_columns: string[];
  on_delete?: "NO ACTION" | "RESTRICT" | "CASCADE" | "SET NULL" | "SET DEFAULT";
  on_update?: "NO ACTION" | "RESTRICT" | "CASCADE" | "SET NULL" | "SET DEFAULT";
  ref_schema?: string | null;
}

export interface SchemaBundleCheckConstraint {
  name: string;
  column_name: string;
  constraint: { operator: string; value?: unknown };
}

export interface SchemaBundleUniqueConstraint {
  name: string;
  columns: string[];
}

export interface SchemaBundleIndex {
  name: string;
  columns: string[];
  unique?: boolean;
  method?: string;
  predicate?: string | null;
  vector_lists?: number | null;
  vector_m?: number | null;
  vector_ef_construction?: number | null;
  concurrently?: boolean;
}

export interface SchemaBundleRls {
  enabled: boolean;
  forced?: boolean;
  policies?: SchemaPolicyDefinition[];
}

export interface CreateTableRequest extends SchemaOperationOptions {
  table_name: string;
  schema_name?: string;
  columns: SchemaBundleColumn[];
  if_not_exists?: boolean;
  composite_pk?: string[];
  foreign_keys?: SchemaBundleForeignKey[];
  check_constraints?: SchemaBundleCheckConstraint[];
  unique_constraints?: SchemaBundleUniqueConstraint[];
  indexes?: SchemaBundleIndex[];
  rls?: SchemaBundleRls | null;
}

export type SchemaMutationUiState = "success" | "info" | "warning" | "error";

export type SchemaOperationFields = SchemaChangeCompatibilityFields & {
  migration_label?: string | null;
};

export type SchemaConfirmableQuery = SchemaOperationFields & {
  schema_name?: string;
  confirm_token?: string | null;
};

export interface RenameTableRequest extends SchemaOperationFields {
  new_name: string;
  schema_name?: string;
}

export interface AddColumnRequest extends SchemaOperationFields {
  table_name: string;
  schema_name?: string;
  column: CreateTableRequest["columns"][number];
}

export interface AlterColumnRequest extends SchemaOperationFields {
  table_name: string;
  column_name: string;
  schema_name?: string;
  new_name?: string;
  new_type?: string;
  set_nullable?: boolean;
  set_default?: string | null;
  drop_default?: boolean;
}

export interface DropColumnRequest extends SchemaOperationFields {
  table_name: string;
  column_name: string;
  schema_name?: string;
  cascade?: boolean;
}

export interface CreateIndexRequest extends SchemaOperationFields {
  table_name: string;
  schema_name?: string;
  index: NonNullable<CreateTableRequest["indexes"]>[number];
  concurrently?: boolean;
}

export interface AddForeignKeyRequest extends SchemaOperationFields {
  table: string;
  name: string;
  columns: string[];
  ref_table: string;
  ref_columns: string[];
  on_delete?: "NO ACTION" | "RESTRICT" | "CASCADE" | "SET NULL" | "SET DEFAULT";
  on_update?: "NO ACTION" | "RESTRICT" | "CASCADE" | "SET NULL" | "SET DEFAULT";
  schema_name?: string;
  ref_schema?: string | null;
}

export interface AddCheckConstraintRequest extends SchemaOperationFields {
  table: string;
  name: string;
  column_name: string;
  constraint: { operator: string; value?: unknown };
  schema_name?: string;
}

export interface AddUniqueConstraintRequest extends SchemaOperationFields {
  table: string;
  name: string;
  columns: string[];
  schema_name?: string;
}

export interface AddPrimaryKeyRequest extends SchemaOperationFields {
  table: string;
  name?: string | null;
  columns: string[];
  schema_name?: string;
}

export interface AlterForeignKeyRequest extends SchemaOperationFields {
  table: string;
  schema_name?: string;
  on_delete?: "NO ACTION" | "RESTRICT" | "CASCADE" | "SET NULL" | "SET DEFAULT";
  on_update?: "NO ACTION" | "RESTRICT" | "CASCADE" | "SET NULL" | "SET DEFAULT";
}

export interface DropConstraintRequest extends SchemaOperationFields {
  table: string;
  schema_name?: string;
  cascade?: boolean;
}

export interface CreateEnumRequest extends SchemaOperationFields {
  name: string;
  values: string[];
  schema_name?: string;
}

export interface AddEnumValueRequest extends SchemaOperationFields {
  value: string;
  schema_name?: string;
  before?: string | null;
  after?: string | null;
}

export interface RenameEnumValueRequest extends SchemaOperationFields {
  old_value: string;
  new_value: string;
  schema_name?: string;
}

export interface DropEnumValueRequest extends SchemaOperationFields {
  schema_name?: string;
}

export interface DropEnumRequest extends SchemaOperationFields {
  schema_name?: string;
  cascade?: boolean;
}

export interface SetTableCommentRequest extends SchemaOperationFields {
  comment: string | null;
  schema_name?: string;
}

export interface SetColumnCommentRequest extends SchemaOperationFields {
  comment: string | null;
  schema_name?: string;
}

export interface SchemaExportStatsHeaders {
  database?: string;
  tables?: number;
  views?: number;
  matViews?: number;
  enums?: number;
}

export interface SchemaExportAnalysis {
  ok: boolean;
  filename: string;
  usedFallbackFilename: boolean;
  contentType?: string | null;
  expectedContentTypes: string[];
  warnings: string[];
  stats?: SchemaExportStatsHeaders;
  requestId?: string;
}

export interface SchemaColumnTypesResponse {
  column_types: Array<{
    type: string;
    name: string;
    requires_extension: string | null;
    smart_defaults?: Array<{ label: string; value: string }>;
    vector_dimension_presets?: Record<string, number>;
    vector_dimensions_min?: number;
    vector_dimensions_max?: number;
  }>;
}

export interface SchemaIndexMethodsResponse {
  index_methods: Array<{
    method: string;
    requires_extension: string | null;
    description: string;
    with_options: string[];
  }>;
}

export interface SchemaTablesResponse {
  tables: SchemaTableSummary[];
  total: number;
}

export interface SchemaEnumsResponse {
  enums: Array<{ name: string; schema: string; values: string[] }>;
  total: number;
}

export interface SchemaTableExportQuery {
  schema_name?: string;
  include_indexes?: boolean;
  include_constraints?: boolean;
  include_drop?: boolean;
}

export type SchemaTableExportResponse = SchemaTableDetails & { sql: string };

export interface SchemaSnapshotCreateResponse {
  snapshot_id: string;
  captured_at: string;
  table_count: number;
  redis_available: boolean;
}

export interface SchemaAutoMigrateRequest {
  snapshot_id: string;
  label: string;
  schema_name?: string;
}

export interface SchemaAutoMigrateResponse {
  created: boolean;
  migration_id?: UUID | string;
  version?: string;
  label?: string;
  up_sql?: string;
  down_sql?: string;
  changes?: Array<{
    kind: string;
    object_type: string;
    object_name: string;
    is_destructive: boolean;
  }>;
  message: string;
}

export interface SchemaHistoryDiffRequest {
  from_order_index: number;
  to_order_index: number;
  semantic?: boolean;
  scratch_url?: string | null;
}

export interface SchemaHistoryDiffResponse {
  from_version: string;
  to_version: string;
  migration_count: number;
  changes: Array<Record<string, unknown>>;
  up_sql: string;
  down_sql: string;
  has_destructive_changes: boolean;
  summary: string;
}

export interface SchemaDiffRequest {
  source_connection_id: string;
  target_connection_id: string;
  schema_name?: string;
}

export interface SchemaLiveDiffRequest {
  target_connection_id: string;
  source_label?: string;
  target_label?: string;
  schema_name?: string;
}

export interface SchemaDiffMigrationRequest extends SchemaChangeCompatibilityFields {
  label: string;
  up_sql: string;
  down_sql?: string;
  source?: string | null;
  schema_name?: string;
  migration_label?: string | null;
  backup_source_id?: UUID | string | null;
  backup_target_id?: UUID | string | null;
}

export interface SchemaDiffAgainstSqlRequest {
  schema_sql: string;
  live_label?: string;
  sql_label?: string;
  schema_name?: string;
}

export type SchemaFailureKind =
  | "validation_error"
  | "read_only"
  | "tier_limit"
  | "requires_confirmation"
  | "rate_limited"
  | "not_found"
  | "unknown";

export interface SchemaInputValidationResult {
  valid: boolean;
  errors: string[];
}

export type JobStatus = "PENDING" | "PROCESSING" | "COMPLETED" | "TIMEOUT" | "FAILED";

export interface AsyncJob<T> {
  job_id: UUID;
  status: JobStatus;
  result: T | null;
  error: string | null;
}

export interface SchemaDiffChange {
  kind: string;
  object_type: string;
  object_name: string;
  table_name: string | null;
  detail?: string | null;
  is_destructive: boolean;
  sql?: string;
}

export interface SchemaDiffResult {
  source_label: string;
  target_label: string;
  changes: SchemaDiffChange[];
  sql: string;
  has_destructive_changes: boolean;
  summary: string;
  diff_source: string;
}

export interface SchemaTableSummary {
  name: string;
  schema: string;
  kind: "table" | "view" | "materialized_view";
  row_count_estimate: number;
  comment: string | null;
}

export interface SchemaColumn {
  name: string;
  data_type: string;
  nullable: boolean;
  default: string | null;
  is_primary_key: boolean;
  comment: string | null;
  is_array: boolean;
  element_type: string | null;
}

export interface SchemaForeignKey {
  name: string;
  columns: string[];
  referred_schema: string;
  referred_table: string;
  referred_columns: string[];
  on_delete: string;
  on_update: string;
}

export interface SchemaIndex {
  name: string;
  columns: string[];
  unique: boolean;
  partial: boolean;
  predicate: string | null;
  method: string;
}

export interface SchemaTableDetails {
  name: string;
  schema: string;
  kind: "table" | "view" | "materialized_view";
  columns: SchemaColumn[];
  primary_key: string[];
  foreign_keys: SchemaForeignKey[];
  indexes: SchemaIndex[];
  unique_constraints: Array<{ name: string; columns: string[] }>;
  check_constraints: Array<{ name: string; expression: string }>;
  row_count_estimate: number;
  comment: string | null;
  view_definition: string | null;
  schema_epoch?: number | null;
  object_schema_epochs?: ObjectSchemaEpoch[];
  schema_epochs?: SchemaEpochsResponse | null;
  rls?: SchemaRlsState;
  policies?: SchemaPolicy[];
}

export interface SchemaSnapshot {
  database: string;
  pg_version: string;
  schemas: string[];
  tables: SchemaTableDetails[];
  enums: Array<{ name: string; schema: string; values: string[] }>;
  sequences: Array<Record<string, unknown>>;
  extensions: Array<Record<string, unknown>>;
}

export interface MigrationListQuery {
  applied?: boolean;
  limit?: number;
  offset?: number;
}

export type MigrationResolveStrategy = "accept" | "rebase" | "skip" | "squash";

export interface SchemaChangeConflictOption {
  strategy: MigrationResolveStrategy | (string & {});
  label: string;
  message?: string | null;
  requires_target_migration?: boolean;
  requires_confirmation?: boolean;
  requires_reason?: boolean;
  permission_required?: string | null;
  disabled_reason?: string | null;
  [key: string]: unknown;
}

export interface MigrationResolveRequest {
  strategy: MigrationResolveStrategy;
  target_migration_id?: UUID | string | null;
  reason?: string | null;
  confirmed?: boolean;
  confirm_token?: string | null;
}

export interface MigrationCreateRequest
  extends SchemaChangeCompatibilityFields, SchemaChangeRegistrationMetadata {
  label: string;
  up_sql: string;
  down_sql?: string;
  generated_by?: HttpMigrationGeneratedBy;
}

export type ManualMigrationCreateRequest = Omit<MigrationCreateRequest, "generated_by">;

export interface MigrationValidateRequest {
  up_sql: string;
}

export interface MigrationApplyRequest {
  force_apply?: boolean;
  force_reason?: string | null;
  confirmed?: boolean;
  confirm_token?: string | null;
  backup_id?: UUID | string | null;
  queue_if_blocked?: boolean;
  apply_all_before?: boolean;
}

export interface MigrationExportResponse {
  filename: string;
  content: string;
}

export type MigrationFailureKind =
  | "insufficient_privileges"
  | "conflict_blocking"
  | "apply_order_blocked"
  | "apply_lease_active"
  | "requires_confirmation"
  | "stale_schema"
  | "syntax_invalid"
  | "already_applied"
  | "rollback_not_allowed"
  | "not_found"
  | "execution_failed"
  | "invalid_request"
  | "rate_limited"
  | "unknown";

export interface MigrationInputValidationResult {
  valid: boolean;
  errors: string[];
}

export interface Migration {
  id: UUID;
  connection_id: UUID;
  parent_id: UUID | null;
  series_id: UUID;
  active_series_id: UUID;
  version: string;
  label: string;
  checksum: string;
  up_sql: string;
  down_sql: string | null;
  applied: boolean;
  applied_at: ISODateTime | null;
  rolled_back_at: ISODateTime | null;
  error: string | null;
  order_index: number;
  generated_by: "manual" | "diff" | "ai" | "auto" | "restore";
  syntax_valid: boolean;
  has_conflict: boolean;
  conflict_report: MigrationConflictReport | null;
  status_label: MigrationStatusLabel;
  status?: SchemaChangeStatus;
  code?: string | null;
  message?: string | null;
  pending_predecessor_count?: number;
  source_domain?: string | null;
  source_action?: string | null;
  apply_lease_state?: ApplyLeaseState | null;
  risk_level?: SchemaChangeRiskLevel;
  risk_reasons?: string[];
  affected_objects?: SchemaChangeAffectedObject[];
  warnings?: SchemaChangeWarning[];
  conflict_severity?: SchemaChangeConflictSeverity | string | null;
  conflict_options?: SchemaChangeConflictOption[];
  conflict_codes?: string[];
  next_actions?: SchemaChangeNextAction[];
  schema_epoch?: number | null;
  object_schema_epochs?: ObjectSchemaEpoch[];
  current_schema_epoch?: number | null;
  client_schema_epoch?: number | null;
  intent?: Record<string, unknown> | null;
  generated_sql_preview?: boolean;
  rollback_available?: boolean;
  confirmation_required?: boolean;
  created_from_visual_intent?: boolean;
  backup_id?: UUID | string | null;
  base_schema_epoch?: number | null;
  restore_session_id?: UUID | string | null;
  restore_backup_id?: UUID | string | null;
  restore_migration_id?: UUID | string | null;
  rollback_unavailable_reason?: string | null;
  advisory_conflict_explanation?: string | null;
  advisory_only?: boolean | null;
  parser_fallback_objects?: SchemaChangeAffectedObject[];
  created_at: ISODateTime;
}

export interface MigrationApplyResult extends SchemaChangeResult {
  migration?: Migration | null;
  updated_migration?: Migration | null;
  migration_record?: Migration | null;
}

export interface MigrationApplyAttemptResult extends Partial<SchemaChangeResult> {
  migration_id: UUID;
  migration_version?: string | null;
  migration_label?: string | null;
  status: SchemaChangeStatus;
  applied?: boolean;
  migration?: Migration | null;
  result?: MigrationApplyResult | null;
  blockers?: SchemaChangeNextAction[];
  conflicts?: SchemaChangeConflict[];
  next_actions?: SchemaChangeNextAction[];
  message?: string | null;
}

export interface MigrationApplyAllResult extends SchemaChangeResult {
  migrations: MigrationApplyResult[];
  results?: MigrationApplyAttemptResult[];
  preflight_blockers: SchemaChangeNextAction[];
  apply_lease_state: ApplyLeaseState | null;
  conflicts: SchemaChangeConflict[];
  next_actions: SchemaChangeNextAction[];
  applied_count?: number;
  blocked_count?: number;
  queued_count?: number;
  reviewed_count?: number;
  failed_count?: number;
}

export type MigrationStatusLabel = "Active/Applied" | "Unapplied/Active" | "Archived/Orphaned";

export type MigrationTimelineState = "applied_active" | "pending_active" | "pending_archived";

export interface MigrationConflictReport {
  pending_count: number;
  conflicted_count: number;
  active_pending_count?: number;
  archived_pending_count?: number;
  has_divergent_heads: boolean;
  divergent_head_versions: string[];
  conflicts: Array<{
    migration_id: UUID;
    migration_version: string;
    migration_label: string;
    blocker_id: UUID;
    blocker_version: string;
    blocker_label: string;
    conflict_type: string;
    affected_objects: string[];
    affected_object_details?: SchemaChangeAffectedObject[];
    description: string;
  }>;
  resolution_options: Array<"accept" | "rebase" | "skip" | "squash">;
  summary: string;
}

export interface ExecuteSqlRequest {
  sql: string;
  requested_limit?: number;
}

export interface StreamSqlRequest {
  sql: string;
  chunk_size?: number;
}

export interface QueryCancelRequest {
  pid: number;
}

export interface QueryCancelResponse {
  cancelled: boolean;
  pid: number;
  message: string;
}

export interface ExplainSqlRequest {
  sql: string;
  analyze?: boolean;
  buffers?: boolean;
}

export interface ExplainSqlResponse {
  plan: Record<string, unknown> | Array<Record<string, unknown>>;
  text_plan: string | null;
  analyzed: boolean;
}

export interface ExplainAiSqlRequest {
  sql: string;
  use_thinking_model?: boolean;
}

export interface ExplainAiSqlResponse {
  model: string;
  payload: Record<string, unknown> | null;
  explanation: string;
}

export interface DescribeSqlRequest {
  sql: string;
}

export interface DescribeSqlResponse {
  columns: Array<{
    name: string;
    pg_type: string;
    kind: "numeric" | "temporal" | "categorical";
    nullable: boolean;
  }>;
}

export interface QueryHistoryQuery {
  limit?: number;
  offset?: number;
}

export interface QueryHistoryResponse {
  history: QueryHistoryItem[];
}

export interface SavedQueriesResponse {
  saved: SavedQuery[];
}

export interface SaveQueryInput {
  name: string;
  sql: string;
  description?: string;
  tags?: string[];
  is_public?: boolean;
}

export interface SaveQueryResponse {
  id: UUID;
  name: string;
  workspace_id: UUID;
}

export interface QueryValidationResult {
  valid: boolean;
  errors: string[];
}

export interface QueryStreamOptions {
  signal?: AbortSignal;
  headers?: HeadersInit;
}

export interface QueryStreamSuccess {
  ok: true;
  level: Exclude<MessageLevel, "error">;
  stream: AsyncGenerator<SseChunkEvent>;
  response: Response;
  meta: ResponseMeta;
}

export type QueryStreamResult = QueryStreamSuccess | ApiFailure;

export type QueryFailureKind =
  | "query_execution_failed"
  | "timeout"
  | "insufficient_privileges"
  | "unauthenticated"
  | "rate_limited"
  | "unavailable"
  | "validation_error"
  | "not_found"
  | "unknown";

export interface QueryExecutionResult {
  columns: string[];
  rows: Record<string, unknown>[];
  row_count: number;
  truncated: boolean;
  duration_ms: number;
  error: string | null;
}

export interface QueryHistoryItem {
  id: UUID;
  sql: string;
  duration_ms: number;
  row_count: number;
  error: string | null;
  workspace_id: UUID;
  executed_at: ISODateTime;
}

export interface SavedQuery {
  id: UUID;
  name: string;
  description: string | null;
  sql: string;
  tags: string[];
  is_public: boolean;
  workspace_id: UUID;
  created_at: ISODateTime;
}

export interface TableInfo {
  table_name: string;
  table_type: string;
  size: string;
  row_estimate: number;
  column_count: number;
}

export interface TableRowsResponse {
  rows: Record<string, unknown>[];
  total: number;
  columns: string[];
  limit: number;
  offset: number;
}

export interface TablesListResponse {
  tables: TableInfo[];
}

export type TableFilterOperator =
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

export type TableSchemaShortcutOptions = SchemaChangeCompatibilityFields & {
  migration_label?: string | null;
  schema_name?: string;
};

export interface TableQueryFilter {
  column: string;
  operator: TableFilterOperator;
  value?: unknown;
}

export interface TableSort {
  column: string;
  direction?: "asc" | "desc";
}

export interface TableQueryRequest {
  filters?: TableQueryFilter[];
  sort?: TableSort[];
  limit?: number;
  offset?: number;
  columns?: string[] | null;
}

export interface TableStreamOptions {
  signal?: AbortSignal;
  headers?: HeadersInit;
}

export interface TableStreamSuccess {
  ok: true;
  level: Exclude<MessageLevel, "error">;
  stream: AsyncGenerator<SseChunkEvent>;
  response: Response;
  meta: ResponseMeta;
}

export type TableStreamResult = TableStreamSuccess | ApiFailure;

export interface TableSchemaQuery {
  schema_name?: string;
}

export interface TablePrimaryKeyQuery extends TableSchemaQuery {
  pk_column?: string;
}

export interface TableDeleteRowQuery extends TablePrimaryKeyQuery {
  confirmed?: boolean;
  cascade?: boolean;
}

export interface TableExportQuery extends TableSchemaQuery {
  limit?: number;
}

export type TableRowData = Record<string, unknown>;

export interface TableInsertRowRequest extends RowWriteEpochFields {
  data: TableRowData;
}

export type TableRowMutationResponse = TableRowData;

export interface TableUpdateRowRequest extends RowWriteEpochFields {
  data: TableRowData;
  row_version?: TableRowData;
}

export type TableDeleteRowResponse =
  | {
      confirmed: false;
      row: TableRowData;
      message: string;
    }
  | {
      confirmed: true;
      deleted: boolean;
      row: TableRowData;
    };

export interface TableBulkDeleteRequest {
  pk_column: string;
  pk_values: string[];
  confirmed?: boolean;
  cascade?: boolean;
}

export type TableBulkDeleteResponse =
  | { confirmed: false; would_delete: number; sample_pks: string[]; message: string }
  | { confirmed: true; deleted: number };

export interface TableBulkUpdateRequest extends RowWriteEpochFields {
  pk_column: string;
  rows: TableRowData[];
  confirmed?: boolean;
}

export type TableBulkUpdateResponse =
  | {
      confirmed: false;
      preview: Array<{
        pk: string;
        status: "would_update" | "not_found" | "locked" | "stale";
        current: TableRowData;
        proposed: TableRowData;
        changes: Record<string, { from: unknown; to: unknown }>;
        lock_holder: RowLockHolder | null;
        stale_conflicts: Array<{ column: string; expected: unknown; actual: unknown }>;
      }>;
      summary: { would_update: number; not_found: number; locked: number; stale: number };
    }
  | {
      updated: number;
      results: Array<{ pk: string; status: "updated" | "not_found" }>;
    };

export interface TableUndoRowResponse {
  undone: boolean;
  pk_column: string;
  pk_value: string;
  table: string;
  schema: string;
  restored_row: TableRowData;
}

export interface TablePrimaryKeyResponse {
  pk_column: string;
  columns: string[];
}

export interface TableClaimLockResponse {
  conflict: boolean;
  holder: RowLockHolder;
  lock_key: string;
  ttl: number;
  redis_available: boolean;
}

export interface TableRenewLockResponse {
  renewed: boolean;
}

export interface TableReleaseLockResponse {
  released: boolean;
}

export interface TableLocksResponse {
  locks: Array<RowLockHolder & { pk_value: string }>;
}

export interface TableAddSchemaColumnRequest extends TableSchemaShortcutOptions {
  column: CreateTableRequest["columns"][number];
}

export interface TableAddSchemaIndexRequest extends TableSchemaShortcutOptions {
  index: NonNullable<CreateTableRequest["indexes"]>[number];
}

export interface TableAddSchemaUniqueConstraintRequest extends TableSchemaShortcutOptions {
  constraint: NonNullable<CreateTableRequest["unique_constraints"]>[number];
}

export interface TableAddSchemaPolicyRequest extends TableSchemaShortcutOptions {
  policy: SchemaPolicyCreateRequest["policy"];
}

export interface TableAddImportMissingColumnsRequest extends SchemaChangeCompatibilityFields {
  table_name: string;
  schema_name?: string;
  columns: CreateTableRequest["columns"];
  migration_label?: string | null;
}

export type TableCreateImportTableRequest = SchemaChangeCompatibilityFields & CreateTableRequest;

export interface TableAddPostImportIndexesRequest extends SchemaChangeCompatibilityFields {
  table_name: string;
  schema_name?: string;
  indexes?: CreateTableRequest["indexes"];
  post_import_indexes?: CreateTableRequest["indexes"];
  migration_label?: string | null;
}

export interface TableImportChunkRequest extends RowWriteEpochFields {
  import_session_id: string;
  chunk_index: number;
  rows: TableRowData[];
}

export interface TableImportChunkResponse {
  chunk_index: number;
  inserted: number;
  status: "accepted";
}

export interface TableValidationResult {
  valid: boolean;
  errors: string[];
}

export type TableFailureKind =
  | "not_found"
  | "locked"
  | "stale"
  | "conflict"
  | "validation_error"
  | "rate_limited"
  | "tier_limited"
  | "insufficient_privileges"
  | "unknown";

export interface RowLockHolder {
  user_id: UUID;
  user_email: string;
  claimed_at: ISODateTime;
  ttl?: number;
}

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

export interface ExtensionInfo {
  name: string;
  default_version: string | null;
  installed_version: string | null;
  installed: boolean;
  display_name: string;
  description: string | null;
  category: ExtensionCategory;
  requires_superuser: boolean;
  docs_url: string | null;
  is_curated: boolean;
}

export interface ExtensionListResponse {
  extensions: ExtensionInfo[];
  installed_count: number;
  total_available: number;
}

export interface ExtensionEnableRequest extends SchemaChangeCompatibilityFields {
  name: string;
  schema_name?: string;
  migration_label?: string | null;
}

export interface ExtensionDisableRequest extends SchemaChangeCompatibilityFields {
  cascade?: boolean;
  migration_label?: string | null;
}

export interface ExtensionSchemaChangeResult extends SchemaChangeResult {
  source_domain?: "extension" | "extensions" | null;
  source_action?: "enable" | "install" | "disable" | "remove" | string | null;
  extension_name?: string | null;
  extension?: ExtensionInfo | null;
  extension_info?: ExtensionInfo | null;
  refreshed_extension?: ExtensionInfo | null;
}

export type ExtensionMutationResponse = ExtensionSchemaChangeResult;

export type ExtensionDisableMutationResponse = ExtensionSchemaChangeResult;

export type ExtensionFailureKind =
  | "invalid_request"
  | "not_available"
  | "requires_superuser"
  | "dependent_objects"
  | "dependency_missing"
  | "not_found"
  | "rate_limited"
  | "unknown";

export type ExtensionMetadataCompleteness = "complete" | "partial";

export interface ExtensionValidationResult {
  valid: boolean;
  errors: string[];
}

export interface InstalledExtensionsResponse {
  extensions: ExtensionInfo[];
  count: number;
}

export interface AdminExtensionsRecalculateRequest {
  force_refresh_external?: boolean;
}

export interface AdminExtensionsRecalculateResponse {
  ok: boolean;
  seeded_now: number;
  total_entries: number;
  refreshed: number;
  force_refresh_external: boolean;
}

export type BackupFormat = "calyph" | "sql";

export type BackupStatus = "pending" | "running" | "completed" | "failed" | "restored";

export interface BackupListResponse {
  backups: BackupRecord[];
}

export interface BackupCreateRequest {
  label: string;
  format: BackupFormat;
  schema_only?: boolean;
}

export interface BackupCreateResponse {
  id: UUID;
  status: "pending";
  size_bytes: null;
  part_count: number;
  schema_version: string | null;
  schema_order_index: number | null;
}

export type BackupRestoreStrategy = "skip" | "overwrite" | "review";

export interface BackupRestoreRequest {
  strategy: BackupRestoreStrategy | null;
  restore_session_id?: UUID | string;
  per_row_overrides?: Record<string, unknown> | null;
}

export interface BackupDownloadResponse {
  url: string;
  expires_in: number;
  part: number;
  total_parts: number;
}

export interface BackupDiffRequest {
  backup_a_id: UUID | string;
  backup_b_id: UUID | string;
}

export interface BackupScheduleRequest {
  cron: string;
  label_template: string;
  format: BackupFormat;
  schema_only?: boolean;
}

export type BackupFailureKind =
  | "invalid_request"
  | "storage_limit"
  | "concurrent_backup"
  | "concurrent_job_limit"
  | "tier_forbidden"
  | "not_found"
  | "rate_limited"
  | "unknown";

export interface BackupValidationResult {
  valid: boolean;
  errors: string[];
}

export interface BackupRecord {
  id: UUID;
  label: string;
  format: BackupFormat;
  status: BackupStatus;
  size_bytes: number | null;
  part_count: number;
  total_rows: number | null;
  schema_version: string | null;
  schema_order_index: number | null;
  error: string | null;
  created_at: ISODateTime;
  completed_at: ISODateTime | null;
}

export interface BackupRestorePhase1ConflictSummary {
  new_rows: number;
  conflicting_count: number;
  conflicting_pks: string[];
}

export interface BackupRestorePhase1Result {
  phase: 1;
  restore_session_id: UUID;
  has_conflicts: boolean;
  conflict_report: Record<string, BackupRestorePhase1ConflictSummary>;
  message: string;
}

export interface BackupRestorePhase2Result {
  phase: 2;
  strategy: "skip" | "overwrite" | "review";
  restored_tables: string[];
  skipped_rows: Record<string, number>;
  schema_version: string;
  restore_migration_id: UUID | null;
  restore_session_id?: UUID | string | null;
  restore_backup_id?: UUID | string | null;
  backup_id?: UUID | string | null;
  migration_id?: UUID | null;
  migration_version?: string | null;
  migration_label?: string | null;
  parent_id?: UUID | null;
  series_id?: UUID | null;
  pending_predecessor_count?: number | null;
  generated_by?: "restore" | string | null;
  down_sql?: string | null;
  rollback_unavailable_reason?: string | null;
  advisory_conflict_explanation?: string | null;
  advisory_only?: boolean | null;
  parser_fallback_objects?: SchemaChangeAffectedObject[];
  schema_change?: SchemaChangeResult | null;
  audit_warning: boolean;
}

export type BackupRestoreResult = BackupRestorePhase1Result | BackupRestorePhase2Result;
export type BackupRestoreJob = AsyncJob<BackupRestoreResult>;

export interface BackupSchedule {
  id: UUID;
  connection_id?: UUID;
  cron: string;
  label_template: string;
  format: BackupFormat;
  schema_only: boolean;
  enabled: boolean;
  next_run: ISODateTime;
  last_run?: ISODateTime | null;
  last_backup_id?: UUID | null;
}

export interface PlanPrice {
  amount_minor: number;
  display: string;
  currency: "NGN" | "USD";
}

export interface BillingPlan {
  tier: Tier;
  prices: Record<"NGN" | "USD", PlanPrice>;
  limits: Record<string, number>;
  features: string[];
}

export type BillingCurrency = "NGN" | "USD";

export type BillingCheckoutTier = "builder" | "team" | "mega_team";

export interface BillingPlansResponse {
  supported_currencies: BillingCurrency[];
  plans: BillingPlan[];
}

export interface BillingMeResponse {
  tier: Tier;
  workspace_id: UUID;
  status: string;
  billing_currency: BillingCurrency;
  current_period_end: ISODateTime;
  cancelled_at: ISODateTime | null;
}

export interface BillingCheckoutRequest {
  tier: BillingCheckoutTier;
  currency: BillingCurrency;
  redirect_url: string;
  workspace_id?: UUID;
}

export interface BillingCheckoutResponse {
  payment_link: string;
  tx_ref: string;
  amount: number;
  amount_display: string;
  currency: BillingCurrency;
}

export interface BillingLimitsResponse {
  tier: Tier;
  limits: Record<string, number>;
  features: string[];
}

export interface BillingInvoice {
  id: UUID;
  amount_minor: number;
  amount_display: string;
  currency: BillingCurrency;
  status: string;
  tier: Tier;
  created_at: ISODateTime;
}

export interface BillingInvoicesResponse {
  invoices: BillingInvoice[];
}

export interface BillingContactSalesResponse {
  tier: "enterprise";
  checkout_enabled: false;
  message: string;
  email: string;
}

export interface BillingValidationResult {
  valid: boolean;
  errors: string[];
}

export type BillingFailureKind =
  | "contact_sales_required"
  | "insufficient_workspace_role"
  | "validation_error"
  | "rate_limited"
  | "unauthenticated"
  | "unknown";

export interface MonitoringSchemaQuery {
  schema_name?: string;
}

export interface MonitoringOverviewResponse {
  total_size: string;
  total_bytes?: number;
  active_connections?: number;
  max_connections?: number;
  tables?: number;
  indexes?: number;
  cache_hit_ratio?: number;
  database_name?: string;
  pg_version?: string;
  monitoring_available: boolean;
  restricted_features?: string[];
  restriction_message?: string;
}

export interface MonitoringTableMetric {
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
  tables: MonitoringTableMetric[];
  restricted: boolean;
  restriction_message?: string;
}

export interface MonitoringIndexMetric {
  index_name: string;
  table_name: string;
  size: string;
  size_bytes: number;
  scans: number;
  tuples_read: number;
  tuples_fetched: number;
  is_unique: boolean;
  is_primary: boolean;
  is_unused: boolean;
}

export interface MonitoringIndexesResponse {
  indexes: MonitoringIndexMetric[];
  restricted: boolean;
  restriction_message?: string;
}

export interface MonitoringQueriesQuery {
  min_ms?: number;
  limit?: number;
}

export interface MonitoringQueryMetric {
  query: string;
  calls: number;
  avg_ms: number;
  total_ms: number;
  min_ms: number;
  max_ms: number;
  rows: number;
  cache_hit_pct: number;
}

export interface MonitoringQueriesResponse {
  queries: MonitoringQueryMetric[];
  restricted: boolean;
  restriction_message?: string;
}

export interface MonitoringLockMetric {
  pid: number;
  mode: string;
  granted: boolean;
  locktype: string;
  table_name: string | null;
  query: string | null;
  state: string | null;
  duration: string;
  wait_event_type: string | null;
  wait_event: string | null;
}

export interface MonitoringLocksResponse {
  locks: MonitoringLockMetric[];
  restricted?: boolean;
  restriction_message?: string;
}

export interface MonitoringConnectionsResponse {
  active: number;
  idle: number;
  idle_in_transaction: number;
  waiting_on_lock: number;
  total: number;
  max_connections: number;
}

export interface MonitoringCacheResponse {
  heap_read: number;
  heap_hit: number;
  table_cache_hit_ratio: number;
  idx_read: number;
  idx_hit: number;
  index_cache_hit_ratio: number;
}

export interface MonitoringBloatMetric {
  schemaname: string;
  tablename: string;
  real_size: string;
  bloat_size: string;
  bloat_ratio_pct: number;
}

export interface MonitoringBloatResponse {
  bloat: MonitoringBloatMetric[];
  restricted: boolean;
  restriction_message?: string;
}

export interface MonitoringRecommendationsQuery extends MonitoringSchemaQuery {
  min_ms?: number;
}

export interface MonitoringRecommendation {
  title: string;
  reason: string;
  impact: "low" | "medium" | "high";
  sql: string;
  table: string;
  affected_queries: string[];
}

export interface MonitoringRecommendationsResponse {
  connection_id: UUID | string;
  schema: string;
  recommendation_count: number;
  recommendations: MonitoringRecommendation[];
  note: string;
}

export interface MonitoringApplyRecommendationRequest {
  sql: string;
  label: string;
  apply_immediately?: boolean;
}

export interface MonitoringApplyRecommendationResponse {
  migration_id: UUID | string;
  version: string;
  label: string;
  sql: string;
  syntax_valid: boolean;
  applied: boolean;
  apply_error: string | null;
  message: string;
}

export interface MonitoringAvailabilityInput {
  restricted?: boolean;
  monitoring_available?: boolean;
}

export type MonitoringAvailabilityState = "success" | "warning";

export interface MonitoringValidationResult {
  valid: boolean;
  errors: string[];
}

export type MonitoringFailureKind =
  | "rate_limited"
  | "validation_error"
  | "insufficient_privileges"
  | "not_found"
  | "unknown";

export interface NotificationsListQuery {
  unread_only?: boolean;
  include_deleted?: boolean;
  limit?: number;
  offset?: number;
}

export type NotificationsListResponse = PlatformNotification[];

export interface NotificationsUnreadCountResponse {
  unread: number;
}

export interface NotificationMarkReadResponse {
  read: true;
}

export interface NotificationPinQuery {
  pin_state: boolean;
}

export interface NotificationPinResponse {
  is_pinned: boolean;
}

export interface NotificationArchiveResponse {
  archived: true;
}

export interface NotificationRestoreResponse {
  restored: true;
}

export interface NotificationsValidationResult {
  valid: boolean;
  errors: string[];
}

export type NotificationsFailureKind =
  | "not_found"
  | "validation_error"
  | "unauthenticated"
  | "rate_limited"
  | "unknown";

export interface PlatformNotification {
  id: UUID;
  kind: string;
  title: string;
  body: string;
  action_url: string | null;
  read: boolean;
  is_pinned: boolean;
  created_at: ISODateTime;
  deleted_at: ISODateTime | null;
}

export type AiStreamEvent =
  | { type: "chunk"; text: string }
  | { type: "done" }
  | { type: "error"; error: string };

export interface AiStreamHooks {
  onStart?: (meta: ResponseMeta) => void;
  onChunk?: (event: Extract<AiStreamEvent, { type: "chunk" }>) => void;
  onDone?: (event: Extract<AiStreamEvent, { type: "done" }>) => void;
  onError?: (event: Extract<AiStreamEvent, { type: "error" }>, meta?: ResponseMeta) => void;
  onAbort?: (reason: string) => void;
}

export interface AiStreamOptions extends AiStreamHooks {
  headers?: HeadersInit;
  signal?: AbortSignal;
  strictSseHeaders?: boolean;
}

export interface AiStreamDiagnostics {
  missingRecommendedHeaders: string[];
}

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

export interface AiGenerateSqlRequest {
  natural_language: string;
  use_thinking_model?: boolean;
}

export interface AiExplainRequest {
  sql: string;
  use_thinking_model?: boolean;
}

export interface AiOptimizeRequest {
  sql: string;
  use_thinking_model?: boolean;
}

export interface AiOptimizeResponse {
  suggestions: {
    indexes: string[];
    rewrites: Array<{ original: string; improved: string; reason: string }>;
    warnings: string[];
  };
  model_used: string;
}

export interface AiStreamSuccess {
  ok: true;
  level: Exclude<MessageLevel, "error">;
  stream: AsyncGenerator<AiStreamEvent>;
  meta: ResponseMeta;
  diagnostics: AiStreamDiagnostics;
}

export type AiStreamResult = AiStreamSuccess | ApiFailure;

export type SseChunkEvent =
  | { type: "meta"; pid: number }
  | {
      type: "chunk";
      chunk?: number;
      columns?: string[];
      rows?: Record<string, unknown>[];
      count?: number;
      text?: string;
    }
  | { type: "done" }
  | { type: "error"; error: string }
  | { done: true }
  | { error: string }
  | {
      chunk: number;
      rows: Record<string, unknown>[];
      count: number;
    };

export interface WorkspaceSocketOptions {
  baseWsUrl: string;
  workspaceId: string;
  token: string;
  onEvent?: (event: SignalEvent) => void;
  onClose?: (ev: CloseEvent) => void;
  onOpen?: () => void;
  onError?: (error: unknown) => void;
  onReconnectScheduled?: (delayMs: number, attempt: number, code: number) => void;
  autoReconnect?: boolean;
  reconnectMinDelayMs?: number;
  reconnectMaxDelayMs?: number;
  schemaChangedDebounceMs?: number;
}

export type WorkspaceSocketControlMessage = { type: "ping" } | { type: "pong" };

export type WorkspaceSocketInboundMessage = SignalEvent | WorkspaceSocketControlMessage;

export type WorkspaceSocketSendPayload = Record<string, unknown>;

export type SignalEvent =
  | {
      event: "schema_changed";
      workspace_id: UUID;
      connection_id: UUID;
      change_kind: string;
      object_name: string;
      table_name?: string | null;
    }
  | {
      event: "table_schema_epoch_changed";
      workspace_id: UUID;
      connection_id: UUID;
      schema_name?: string | null;
      table_name: string;
      object_name?: string | null;
      schema_epoch?: number | null;
      table_epoch?: number | null;
    }
  | {
      event: "policy_metadata_refresh_required";
      workspace_id: UUID;
      connection_id: UUID;
      schema_name?: string | null;
      table_name?: string | null;
      policy_name?: string | null;
    }
  | {
      event: "connection_capabilities_changed";
      workspace_id: UUID;
      connection_id: UUID;
      capabilities?: ConnectionCapabilities;
    }
  | {
      event:
        | "migration_registered"
        | "migration_apply_started"
        | "migration_applied"
        | "migration_failed"
        | "migration_rolled_back";
      workspace_id: UUID;
      connection_id: UUID;
      migration_id?: UUID | null;
      migration_version?: string | null;
      migration_label?: string | null;
      status?: SchemaChangeStatus | "queued" | "applying" | "failed" | "rolled_back" | string;
      apply_lease_state?: ApplyLeaseState | null;
      error?: string;
    }
  | {
      event: "member_joined";
      workspace_id: UUID;
      entity_id: UUID;
      role: WorkspaceRole;
    }
  | {
      event: "member_left" | "workspace_deleted";
      workspace_id: UUID;
      entity_id?: UUID;
    }
  | {
      event: "row_lock_claimed";
      workspace_id: UUID;
      connection_id: UUID;
      schema: string;
      table: string;
      pk_value: string;
      holder: RowLockHolder;
    }
  | {
      event: "row_lock_released";
      workspace_id: UUID;
      connection_id: UUID;
      schema: string;
      table: string;
      pk_value: string;
    }
  | {
      event: "share_link_revoked";
      workspace_id: UUID;
      entity_id: string;
    }
  | {
      event: "ui_toast";
      workspace_id: UUID;
      meta?: {
        title?: string;
        body?: string;
        kind?: string;
        priority?: string;
      };
    }
  | {
      event: string;
      workspace_id: UUID;
      entity_id?: string;
      role?: string;
      [key: string]: unknown;
    };
