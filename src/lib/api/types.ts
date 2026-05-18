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

export interface AiStructuredSchemaChangeRequest extends SchemaChangeCompatibilityFields {
  intent: string;
  action?: string;
  schema_name?: string;
  migration_label?: string | null;
  payload?: Record<string, unknown>;
  context?: Record<string, unknown>;
  use_thinking_model?: boolean;
  [key: string]: unknown;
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

export interface SchemaChangeCompatibilityFields {
  apply_mode?: SchemaChangeApplyMode | null;
  base_schema_epoch?: number | null;
  base_table_epoch?: number | null;
  base_object_epochs?: ObjectSchemaEpoch[];
  confirmed?: boolean;
  confirm_token?: string | null;
  migration_label?: string | null;
  dry_run?: boolean;
  save_as_migration?: boolean | null;
}

export interface SchemaChangeAffectedObject {
  type: string;
  schema_name?: string | null;
  table_name?: string | null;
  name?: string | null;
  operation?: string | null;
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
  severity?: string;
  message?: string;
  affected_objects?: SchemaChangeAffectedObject[];
  options?: Array<Record<string, unknown>>;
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
  conflict_severity?: string | null;
  conflict_options?: Array<Record<string, unknown>>;
  conflict_codes?: string[];
  risk_level?: SchemaChangeRiskLevel | null;
  affected_objects?: SchemaChangeAffectedObject[];
  status?: SchemaChangeStatus | string | null;
  source_domain?: string | null;
  source_action?: string | null;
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
  conflict_severity?: string | null;
  conflict_options?: Array<Record<string, unknown>>;
  conflict_codes?: string[];
  warnings?: SchemaChangeWarning[];
  source_domain?: string | null;
  source_action?: string | null;
  next_actions?: SchemaChangeNextAction[];
  requires_confirmation?: boolean;
  confirm_token?: string | null;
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
  sql: string[];
  dry_run: boolean;
  error?: string | null;
  requires_confirmation?: boolean;
  confirm_token?: string | null;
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

export type VisualMigrationContractResponse = Partial<SchemaChangeResult & SqlPreviewResponse> &
  Record<string, unknown>;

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
  conflict_severity?: string | null;
  conflict_options?: Array<Record<string, unknown>>;
  conflict_codes?: string[];
  next_actions?: SchemaChangeNextAction[];
  schema_epoch?: number | null;
  object_schema_epochs?: ObjectSchemaEpoch[];
  current_schema_epoch?: number | null;
  client_schema_epoch?: number | null;
  restore_session_id?: UUID | string | null;
  restore_backup_id?: UUID | string | null;
  restore_migration_id?: UUID | string | null;
  rollback_unavailable_reason?: string | null;
  advisory_conflict_explanation?: string | null;
  advisory_only?: boolean | null;
  parser_fallback_objects?: SchemaChangeAffectedObject[];
  created_at: ISODateTime;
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
    description: string;
  }>;
  resolution_options: Array<"accept" | "rebase" | "skip" | "squash">;
  summary: string;
}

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

export interface BackupRecord {
  id: UUID;
  label: string;
  format: "calyph" | "sql";
  status: "pending" | "running" | "completed" | "failed" | "restored";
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
  audit_warning: boolean;
}

export type BackupRestoreResult = BackupRestorePhase1Result | BackupRestorePhase2Result;
export type BackupRestoreJob = AsyncJob<BackupRestoreResult>;

export interface BackupSchedule {
  id: UUID;
  connection_id?: UUID;
  cron: string;
  label_template: string;
  format: "calyph" | "sql";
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
