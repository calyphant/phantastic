export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface RequestOptions {
  method?: HttpMethod;
  body?: unknown;
  headers?: HeadersInit;
  token?: string | null;
  auth?: boolean;
  signal?: AbortSignal;
  expectedStatuses?: readonly number[];
}

export interface ResponseMeta {
  status: number;
  headers: Headers;
  contentType: string;
}

export type ApiResult<T> = ApiSuccess<T> | ApiFailure;

export interface ApiSuccess<T> {
  ok: true;
  data: T;
  meta: ResponseMeta;
}

export interface ApiFailure {
  ok: false;
  error: ApiError;
  meta: ResponseMeta;
}

export type ApiErrorDetail =
  | string
  | FastApiValidationError[]
  | RequiresVerificationDetail
  | BillingStructuredErrorDetail
  | DomainErrorDetail
  | StructuredApiErrorDetail
  | null;

export interface DomainErrorDetail {
  code: string;
  message: string;
  next_actions?: string[];
  hint?: string;
  current_role?: string;
  missing_privileges?: string[];
  field?: string | null;
  meta?: Record<string, unknown>;
  /** POST /connections SSL_MODE_UNSPECIFIED — the sslmode the backend recommends re-submitting with. */
  recommended_sslmode?: string;
}

export interface StructuredApiErrorDetail {
  message: string;
  code?: string;
  meta?: Record<string, unknown>;
  holder?: Record<string, unknown> | null;
  conflicts?: Array<Record<string, unknown>>;
  constraint?: string;
  db_detail?: string;
  column?: string;
}

export interface ApiError {
  error: string;
  detail: ApiErrorDetail;
  status: number;
  code?: string;
  request_id?: string;
}

export interface FastApiValidationError {
  type: string;
  loc: Array<string | number>;
  msg: string;
  field?: string;
  message?: string;
  input?: unknown;
  ctx?: Record<string, unknown>;
}

export interface RequiresVerificationDetail {
  message: string;
  requires_verification: true;
}

// ─── Auth ─────────────────────────────────────────────────────────────────

export interface AuthTokens {
  access_token: string;
  refresh_token: string;
  token_type: "bearer";
}

export interface AuthRegisterRequest {
  email: string;
  password: string;
  full_name: string;
}

export interface AuthRegisterResponse {
  message: string;
  requires_verification: true;
}

export interface AuthVerifyEmailRequest {
  token: string;
}

export interface AuthResendVerificationRequest {
  email: string;
}

export interface AuthResendVerificationResponse {
  message: string;
}

export interface AuthLoginRequest {
  email: string;
  password: string;
}

export interface AuthChangePasswordRequest {
  old_password: string;
  new_password: string;
}

export interface AuthChangeEmailRequest {
  current_password: string;
  new_email: string;
}

export interface AuthChangeEmailResponse {
  message: string;
}

export interface AuthChangeEmailConfirmRequest {
  token: string;
}

export interface AuthRefreshRequest {
  refresh_token: string;
  workspace_id?: string | null;
}

export interface AuthForgotPasswordRequest {
  email: string;
}

export interface AuthResetPasswordRequest {
  token: string;
  new_password: string;
}

// ─── Teams ─────────────────────────────────────────────────────────────────

export type TeamsWorkspaceRole = "owner" | "admin" | "editor" | "viewer";

export interface TeamsWorkspace {
  id: string;
  name: string;
  slug: string;
  subdomain: string | null;
  billing_tier: string;
  role: TeamsWorkspaceRole;
  created_at: string;
}

export interface TeamsListWorkspacesResponse {
  workspaces: TeamsWorkspace[];
}

export interface TeamsWorkspaceMember {
  user_id: string;
  name: string;
  role: TeamsWorkspaceRole;
  joined_at: string;
}

export interface TeamsListWorkspaceMembersResponse {
  members: TeamsWorkspaceMember[];
}

export interface TeamsInviteWorkspaceMemberRequest {
  email: string;
  role?: TeamsWorkspaceRole;
}

export interface TeamsInviteWorkspaceMemberResponse {
  token: string;
  email: string;
  expires_at: string;
}

export interface TeamsAcceptInviteResponse {
  workspace_id: string;
  role: TeamsWorkspaceRole;
}

export interface TeamsCreateWorkspaceShareLinkRequest {
  label?: string;
  expires_in_days?: number | null;
  max_uses?: number | null;
}

export interface TeamsWorkspaceShareLink {
  id: string;
  workspace_id: string;
  token: string;
  share_url: string;
  label: string;
  role: "viewer";
  expires_at: string | null;
  max_uses: number | null;
  use_count: number;
  created_at: string;
}

export interface TeamsListWorkspaceShareLinksResponse {
  share_links: TeamsWorkspaceShareLink[];
}

export interface TeamsCreateWorkspaceShareLinkResponse extends TeamsWorkspaceShareLink {
  is_active: true;
}

export interface TeamsRedeemShareLinkRequest {
  guest_session_token?: string | null;
}

export interface TeamsShareLinkRedemption {
  id: string;
  idempotency_key: string | null;
  redeemed_at: string;
  expires_at: string | null;
  idempotent_replay: boolean;
  resumed_session: boolean;
}

export interface TeamsRedeemShareLinkResponse extends TeamsWorkspaceShareLink {
  guest_session_token: string;
  token_type: "bearer";
  redemption: TeamsShareLinkRedemption;
}

export interface TeamsWorkspaceWebSocketPingMessage {
  type: "ping";
}

export interface TeamsWorkspaceWebSocketPongMessage {
  type: "pong";
}

export interface TeamsWorkspaceSignalEvent {
  event: string;
  workspace_id: string;
  entity_id: string | null;
  role: string | null;
  [key: string]: unknown;
}

export type TeamsWorkspaceWebSocketClientMessage = TeamsWorkspaceWebSocketPingMessage;

export type TeamsWorkspaceWebSocketServerMessage =
  | TeamsWorkspaceWebSocketPingMessage
  | TeamsWorkspaceWebSocketPongMessage
  | TeamsWorkspaceSignalEvent;

export type TeamsWorkspaceWebSocketCloseCode = 4001 | 4003 | 1008;

export type TeamsWorkspaceWebSocketCloseType =
  "missing_token" | "access_revoked_or_invalid" | "rate_limited" | "unknown";

export interface TeamsUpdateWorkspaceMemberRoleRequest {
  role: TeamsWorkspaceRole;
}

export interface TeamsUpdateWorkspaceMemberRoleResponse {
  updated: true;
}

export interface TeamsTransferWorkspaceOwnershipRequest {
  target_user_id: string;
}

export interface TeamsTransferWorkspaceOwnershipResponse {
  transferred: true;
  workspace_id: string;
  new_owner: string;
}

export interface TeamsCreateWorkspaceRequest {
  name: string;
}

export interface TeamsCreateWorkspaceResponse {
  id: string;
  name: string;
  slug: string;
  subdomain: string | null;
  billing_tier: string;
}

export interface TeamsResolveWorkspaceResponse {
  workspace_id: string;
  subdomain: string | null;
  redirect_url: string | null;
}

export interface TeamsUpdateWorkspaceSubdomainRequest {
  subdomain?: string | null;
}

export interface TeamsUpdateWorkspaceSubdomainResponse {
  updated: true;
  subdomain: string;
}

export type TeamsAccountAuthFailureType =
  | "auth_missing"
  | "token_expired"
  | "invalid_token"
  | "invalid_token_type"
  | "account_inactive"
  | "token_revoked"
  | "api_key_invalid_or_expired"
  | "share_guest_session_invalid"
  | "api_key_database_not_ready"
  | "auth_database_not_ready";

export type TeamsListWorkspacesFailureType =
  | TeamsAccountAuthFailureType
  | "interactive_account_access_required"
  | "share_guest_forbidden"
  | "unknown";

export type TeamsCreateWorkspaceFailureType =
  | TeamsAccountAuthFailureType
  | "interactive_account_access_required"
  | "share_guest_forbidden"
  | "validation"
  | "unknown";

export type TeamsResolveWorkspaceFailureType =
  | TeamsAccountAuthFailureType
  | "workspace_scope_mismatch"
  | "share_guest_workspace_scope_mismatch"
  | "workspace_membership_missing"
  | "workspace_not_found"
  | "validation"
  | "unknown";

export type TeamsUpdateWorkspaceSubdomainFailureType =
  | TeamsAccountAuthFailureType
  | "workspace_scope_mismatch"
  | "share_guest_workspace_forbidden"
  | "workspace_membership_missing"
  | "owner_role_required"
  | "subdomain_tier_unavailable"
  | "workspace_not_found"
  | "subdomain_unavailable"
  | "validation"
  | "unknown";

export interface TeamsWorkspaceSecurityPolicyResponse {
  workspace_id: string;
  require_verify_full_on_connections: boolean;
  require_ca_bundle_pinned: boolean;
  ca_bundle_fingerprint: string | null;
}

export interface TeamsUpdateWorkspaceSecurityPolicyRequest {
  require_verify_full_on_connections?: boolean | null;
  require_ca_bundle_pinned?: boolean | null;
}

export interface TeamsUpdateWorkspaceSecurityPolicyResponse
  extends TeamsWorkspaceSecurityPolicyResponse {
  changed_fields: string[];
}

export interface TeamsWorkspaceCaBundleUploadRequest {
  pem: string;
}

export interface TeamsWorkspaceCaBundleResponse {
  workspace_id: string;
  ca_bundle_fingerprint: string | null;
}

export type TeamsGetWorkspaceSecurityPolicyFailureType =
  | TeamsAccountAuthFailureType
  | "workspace_scope_mismatch"
  | "share_guest_workspace_forbidden"
  | "workspace_membership_missing"
  | "owner_role_required"
  | "workspace_not_found"
  | "validation"
  | "unknown";

export type TeamsUpdateWorkspaceSecurityPolicyFailureType =
  | TeamsGetWorkspaceSecurityPolicyFailureType
  | "commit_conflict";

export type TeamsWorkspaceCaBundleUploadFailureType =
  | TeamsAccountAuthFailureType
  | "share_guest_workspace_forbidden"
  | "owner_role_required"
  | "workspace_not_found"
  | "ca_bundle_invalid_pem"
  | "ca_bundle_too_large"
  | "unknown";

export type TeamsWorkspaceCaBundleDeleteFailureType =
  | TeamsAccountAuthFailureType
  | "share_guest_workspace_forbidden"
  | "owner_role_required"
  | "workspace_not_found"
  | "unknown";

export type TeamsDeleteWorkspaceFailureType =
  | TeamsAccountAuthFailureType
  | "workspace_scope_mismatch"
  | "share_guest_workspace_forbidden"
  | "workspace_membership_missing"
  | "owner_role_required"
  | "current_owner_required"
  | "workspace_not_found"
  | "validation"
  | "unknown";

export type TeamsListWorkspaceMembersFailureType =
  | TeamsAccountAuthFailureType
  | "workspace_scope_mismatch"
  | "workspace_membership_missing"
  | "workspace_not_found"
  | "validation"
  | "unknown";

export type TeamsInviteWorkspaceMemberFailureType =
  | TeamsAccountAuthFailureType
  | "workspace_scope_mismatch"
  | "share_guest_workspace_forbidden"
  | "workspace_membership_missing"
  | "admin_role_required"
  | "invite_role_hierarchy_violation"
  | "workspace_member_limit_reached"
  | "workspace_not_found"
  | "invite_rate_limited"
  | "invite_rate_limit_unavailable"
  | "validation"
  | "unknown";

export type TeamsAcceptInviteFailureType =
  | TeamsAccountAuthFailureType
  | "invite_not_found_or_accepted"
  | "invite_expired"
  | "invite_email_mismatch"
  | "already_workspace_member"
  | "workspace_member_limit_reached"
  | "interactive_account_access_required"
  | "share_guest_forbidden"
  | "workspace_not_found"
  | "validation"
  | "unknown";

export type TeamsUpdateWorkspaceMemberRoleFailureType =
  | TeamsAccountAuthFailureType
  | "workspace_scope_mismatch"
  | "share_guest_workspace_forbidden"
  | "workspace_membership_missing"
  | "admin_role_required"
  | "target_role_not_manageable"
  | "assigned_role_not_allowed"
  | "member_not_found"
  | "validation"
  | "unknown";

export type TeamsRemoveWorkspaceMemberFailureType =
  | TeamsAccountAuthFailureType
  | "workspace_scope_mismatch"
  | "share_guest_workspace_forbidden"
  | "workspace_membership_missing"
  | "admin_role_required"
  | "target_role_not_removable"
  | "member_not_found"
  | "validation"
  | "unknown";

export type TeamsTransferWorkspaceOwnershipFailureType =
  | TeamsAccountAuthFailureType
  | "workspace_inactive"
  | "target_not_workspace_member"
  | "workspace_scope_mismatch"
  | "share_guest_workspace_forbidden"
  | "current_owner_required"
  | "workspace_not_found"
  | "validation"
  | "unknown";

export type TeamsLeaveWorkspaceFailureType =
  | TeamsAccountAuthFailureType
  | "sole_owner_cannot_leave"
  | "workspace_scope_mismatch"
  | "share_guest_workspace_forbidden"
  | "workspace_membership_missing"
  | "validation"
  | "unknown";

export type TeamsCreateWorkspaceShareLinkFailureType =
  | TeamsAccountAuthFailureType
  | "workspace_scope_mismatch"
  | "share_guest_workspace_forbidden"
  | "admin_role_required"
  | "workspace_not_found"
  | "validation"
  | "unknown";

export type TeamsListWorkspaceShareLinksFailureType =
  | TeamsAccountAuthFailureType
  | "workspace_scope_mismatch"
  | "share_guest_workspace_forbidden"
  | "admin_role_required"
  | "workspace_not_found"
  | "validation"
  | "unknown";

export type TeamsRevokeWorkspaceShareLinkFailureType =
  | TeamsAccountAuthFailureType
  | "workspace_scope_mismatch"
  | "share_guest_workspace_forbidden"
  | "admin_role_required"
  | "workspace_not_found"
  | "share_link_not_found"
  | "validation"
  | "unknown";

export type TeamsRedeemShareLinkFailureType =
  "share_link_not_found_or_exhausted" | "validation" | "unknown";

export type TeamsRedeemWorkspaceShareLinkFailureType =
  "share_link_not_found_or_exhausted" | "validation" | "unknown";

// ─── User ─────────────────────────────────────────────────────────────────

export type UserAvatarSource = "custom" | "platform";

export type UserAvatar =
  | {
      source: "custom";
      url: string;
      platform_avatar_slug: null;
    }
  | {
      source: "platform";
      url: string;
      platform_avatar_slug: string;
    };

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  avatar_url: string | null;
  avatar: UserAvatar | null;
  is_verified: boolean;
  created_at: string;
}

export type UserPatchMeRequest =
  | {
      full_name: string;
      platform_avatar_slug?: string;
    }
  | {
      full_name?: string;
      platform_avatar_slug: string;
    };

export interface UserPlatformAvatarOption {
  slug: string;
  display_name: string;
  avatar_url: string;
}

export interface UserAvatarOptionsResponse {
  avatars: UserPlatformAvatarOption[];
}

export interface UserAvatarUploadRequest {
  file: File;
}

export type UserPreferencesTheme = "light" | "dark" | "system";

export interface UserNotificationPreferences {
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
  theme: UserPreferencesTheme;
  default_schema: string;
  query_limit: number;
  auto_save_queries: boolean;
  show_row_counts: boolean;
  notifications: UserNotificationPreferences;
}

export type UserNotificationPreferenceUpdates = Partial<UserNotificationPreferences>;

export interface UserPreferenceUpdates {
  theme?: UserPreferencesTheme;
  default_schema?: string;
  auto_save_queries?: boolean;
  show_row_counts?: boolean;
  notifications?: UserNotificationPreferenceUpdates;
}

export interface UserPatchPreferencesRequest {
  updates: UserPreferenceUpdates;
}

export interface UserApiKey {
  id: string;
  name: string;
  preview: string;
  workspace_id: string;
  last_used_at: string | null;
  expires_at: string | null;
  created_at: string;
}

export interface UserApiKeysResponse {
  api_keys: UserApiKey[];
}

export interface UserCreateApiKeyRequest {
  name: string;
  expires_at?: string | null;
  workspace_id?: string;
}

export interface UserCreateApiKeyResponse {
  id: string;
  name: string;
  workspace_id: string;
  key: string;
  preview: string;
  warning: string;
}

export type UserAccountAuthFailureType =
  | "auth_missing"
  | "token_expired"
  | "invalid_token"
  | "invalid_token_type"
  | "account_inactive"
  | "workspace_membership_inactive"
  | "token_revoked"
  | "workspace_inactive"
  | "workspace_token_revoked"
  | "share_guest_session_invalid"
  | "api_key_invalid_or_expired"
  | "api_access_suspended"
  | "share_guest_forbidden"
  | "api_key_database_not_ready"
  | "auth_database_not_ready";

export type UserGetMeFailureType = UserAccountAuthFailureType | "user_not_found" | "unknown";

export type UserDeleteMeFailureType =
  | UserAccountAuthFailureType
  | "interactive_access_token_required"
  | "custom_avatar_cleanup_failed"
  | "unknown";

export type UserPatchMeFailureType =
  UserAccountAuthFailureType | "user_not_found" | "validation" | "unknown";

export type UserAvatarOptionsFailureType =
  "auth_missing" | "auth_invalid" | "share_guest_forbidden" | "unknown";

export type UserAvatarUploadFailureType =
  | "auth_missing"
  | "auth_invalid"
  | "share_guest_forbidden"
  | "user_not_found"
  | "file_too_large"
  | "unsupported_media_type"
  | "invalid_image"
  | "avatar_service_unavailable"
  | "validation"
  | "unknown";

export type UserAvatarDeleteFailureType =
  | "auth_missing"
  | "auth_invalid"
  | "share_guest_forbidden"
  | "user_not_found"
  | "custom_avatar_cleanup_failed"
  | "unknown";

export type UserPreferencesFailureType =
  "auth_missing" | "auth_invalid" | "share_guest_forbidden" | "user_not_found" | "unknown";

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

export type UserPatchPreferencesFailureType = UserPreferencesFailureType | "validation";

export type UserApiKeysFailureType = UserAccountAuthFailureType | "unknown";

export type UserCreateApiKeyFailureType =
  | UserAccountAuthFailureType
  | "workspace_context_required"
  | "workspace_scope_mismatch"
  | "workspace_membership_missing"
  | "validation"
  | "unknown";

// Auth
export type UserDeleteApiKeyFailureType =
  UserAccountAuthFailureType | "api_key_not_found" | "validation" | "unknown";

export type AuthRegisterFailureType =
  "validation" | "rate_limited" | "temporarily_unavailable" | "unknown";

export type AuthVerifyEmailFailureType =
  | "validation"
  | "token_invalid_or_expired"
  | "verification_in_progress"
  | "rate_limited"
  | "temporarily_unavailable"
  | "unknown";

export type AuthResendVerificationFailureType =
  "validation" | "rate_limited" | "temporarily_unavailable" | "unknown";

export type AuthForgotPasswordFailureType =
  "validation" | "rate_limited" | "temporarily_unavailable" | "unknown";

export type AuthResetPasswordFailureType =
  | "validation"
  | "token_invalid_or_expired"
  | "user_not_found"
  | "rate_limited"
  | "temporarily_unavailable"
  | "unknown";

export type AuthLoginFailureType =
  | "validation"
  | "invalid_credentials"
  | "requires_verification"
  | "account_inactive"
  | "account_blocked"
  | "rate_limited"
  | "temporarily_unavailable"
  | "unknown";

export type AuthChangePasswordFailureType =
  | "validation"
  | "password_reused"
  | "invalid_current_password"
  | "auth_invalid"
  | "forbidden"
  | "rate_limited"
  | "temporarily_unavailable"
  | "unknown";

export type AuthChangeEmailRequestFailureType =
  | "validation"
  | "invalid_current_password"
  | "auth_invalid"
  | "forbidden"
  | "rate_limited"
  | "temporarily_unavailable"
  | "unknown";

export type AuthChangeEmailConfirmFailureType =
  | "validation"
  | "token_invalid_or_expired"
  | "rate_limited"
  | "temporarily_unavailable"
  | "unknown";

export type AuthRefreshFailureType =
  | "validation"
  | "invalid_token_type"
  | "session_invalid"
  | "workspace_forbidden"
  | "rate_limited"
  | "temporarily_unavailable"
  | "unknown";

export interface AuthLogoutRequest {
  refresh_token: string;
}

export type AuthLogoutFailureType =
  | "validation"
  | "invalid_or_expired_token"
  | "invalid_token_type"
  | "token_not_owned"
  | "token_not_revocable"
  | "share_guest"
  | "rate_limited"
  | "temporarily_unavailable"
  | "unknown";

export type AuthLogoutAllFailureType =
  "share_guest" | "rate_limited" | "temporarily_unavailable" | "unknown";

export type AuthFailureType =
  | AuthRegisterFailureType
  | AuthVerifyEmailFailureType
  | AuthResendVerificationFailureType
  | AuthForgotPasswordFailureType
  | AuthResetPasswordFailureType
  | AuthLoginFailureType
  | AuthChangePasswordFailureType
  | AuthChangeEmailRequestFailureType
  | AuthChangeEmailConfirmFailureType
  | AuthRefreshFailureType
  | AuthLogoutFailureType
  | AuthLogoutAllFailureType
  | "requires_verification"
  | "invalid_credentials"
  | "invalid_current_password"
  | "token_invalid_or_expired"
  | "workspace_forbidden"
  | "rate_limited"
  | "temporarily_unavailable"
  | "forbidden"
  | "not_found"
  | "unknown";

// ─── Migration ─────────────────────────────────────────────────────────────────

export type MigrationLifecycleState =
  "pending" | "applied" | "failed" | "rolled_back" | "superseded";
// `rolled_back` is a lifecycle state in the API doc but NOT a value the backend
// puts on this enum — rollback is signalled by `rolled_back_at` (timestamp) on
// `MigrationResponse`. Row-status logic that needs `rolled_back` as a first-class
// state derives it from that timestamp (see `timelineRowStatus`).
export type MigrationExecutionStatus = "pending" | "applied" | "failed" | "skipped" | "superseded";
export type MigrationGeneratedBy = "manual" | "diff" | "ai" | "auto_migration" | "restore";
export type MigrationCreateGeneratedBy = "manual" | "diff" | "ai";
export type MigrationRiskLevel = "normal" | "elevated" | "high" | "critical";
export type MigrationConflictStrategy =
  "accept" | "rebase" | "skip" | "squash" | "split" | "convert_to_rename";
export type MigrationSeriesStatus = "active" | "archived" | "merged" | "abandoned";

export interface MigrationApplyLeaseState {
  holder_id?: string;
  operation?: string;
  expires_at?: string;
  [key: string]: unknown;
}

export interface MigrationAffectedObject {
  kind: string;
  name: string;
  schema?: string | null;
}

export interface MigrationResponse {
  id: string;
  parent_id: string | null;
  series_id: string | null;
  series_name?: string | null;
  series_status?: MigrationSeriesStatus | null;
  active_series_id?: string | null;
  is_active_series?: boolean;
  is_archived_series?: boolean;
  connection_id: string;
  version: string;
  label: string;
  checksum?: string | null;
  up_sql?: string;
  down_sql?: string | null;
  applied: boolean;
  applied_at?: string | null;
  rolled_back_at?: string | null;
  error?: string | null;
  order_index: number;
  generated_by?: MigrationGeneratedBy;
  syntax_valid?: boolean | null;
  has_conflict?: boolean;
  conflict_report?: unknown | null;
  status: string;
  derived_status?: string;
  execution_status?: MigrationExecutionStatus;
  pending_predecessor_count?: number;
  apply_lease_state?: MigrationApplyLeaseState | null;
  risk_level?: MigrationRiskLevel | null;
  affected_objects?: MigrationAffectedObject[];
  requires_confirmation?: boolean;
  approval_status?: string | null;
  force_apply_allowed?: boolean;
  created_at: string;
}

export interface ListMigrationsParams {
  applied?: boolean;
  limit?: number;
  offset?: number;
  table_name?: string;
}
export interface MigrationApplyStatusResponse {
  applying: boolean;
  migration_id: string | null;
  migration_version: string | null;
  started_at: string | null;
  user_id: string | null;
}
export interface ValidateMigrationRequest {
  up_sql: string;
}
export interface ValidateMigrationResponse {
  syntax_valid: boolean;
  validation_error: string | null;
}
export interface MigrationConflict {
  migration_id: string;
  migration_version: string;
  migration_label: string;
  code: string;
  severity: string;
  message: string;
}
export interface MigrationConflictsResponse {
  pending_count: number;
  conflicted_count: number;
  has_divergent_heads: boolean;
  divergent_head_versions: string[];
  conflicts: MigrationConflict[];
  resolution_options: MigrationConflictStrategy[];
  summary: string;
}
export interface CreateMigrationRequest {
  label: string;
  up_sql: string;
  down_sql?: string | null;
  generated_by?: MigrationCreateGeneratedBy;
}
export interface ApplyMigrationRequest {
  force_apply?: boolean;
  force_reason?: string | null;
  confirmed?: boolean;
  confirm_token?: string | null;
  backup_id?: string | null;
  idempotency_key?: string | null;
}
export interface ResolveMigrationRequest {
  strategy: MigrationConflictStrategy;
  target_migration_id?: string | null;
  comment?: string | null;
  split_groups?: MigrationSplitGroup[] | null;
  rename_suggestion_index?: number;
}
export type ResolveMigrationResponse = MigrationResponse | MigrationSplitDetail;
export type ApplyAllMigrationsRequest = ApplyMigrationRequest;
export interface ExportMigrationResponse {
  filename: string;
  content: string;
  content_type?: string;
}

// ─── Migration: governance / approval ──────────────────────────────────────

export type MigrationApprovalRequestStatus =
  "pending" | "approved" | "rejected" | "cancelled" | "expired";
export type MigrationApprovalDecision = "approved" | "rejected";
export type MigrationApprovalPolicyRiskLevel =
  "safe" | "normal" | "risky" | "destructive" | "security_sensitive";

export interface MigrationApprovalRequest {
  idempotency_key: string;
  reason: string;
  expires_at?: string | null;
  backup_id?: string | null;
  requested_reviewer_ids?: string[];
}
export interface MigrationApprovalReviewRequest {
  idempotency_key: string;
  decision: MigrationApprovalDecision;
  comment?: string;
}
export interface MigrationApprovalCancelRequest {
  idempotency_key: string;
  reason: string;
}
export interface MigrationApprovalCommentRequest {
  idempotency_key: string;
  comment: string;
}

export interface MigrationReviewerDecision {
  id: string;
  reviewer_id: string;
  decision: MigrationApprovalDecision;
  comment: string | null;
  created_at: string;
}

export interface MigrationApprovalRequestResponse {
  id: string;
  workspace_id: string;
  connection_id: string;
  migration_id: string;
  status: MigrationApprovalRequestStatus;
  risk_level: MigrationApprovalPolicyRiskLevel;
  reason: string;
  required_approvals: number;
  received_approvals: number;
  created_by: string;
  backup_id: string | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
  reviewers: MigrationReviewerDecision[];
}

export type MigrationApprovalStatus =
  "pending" | "approved" | "rejected" | "cancelled" | "expired" | "not_required" | "missing";

export interface MigrationApprovalStatusResponse {
  migration_id: string;
  approval_required: boolean;
  status: MigrationApprovalStatus;
  approval_request_id: string | null;
  required_approvals: number;
  received_approvals: number;
  reviewers: MigrationReviewerDecision[];
  rejection_reason: string | null;
  expires_at: string | null;
}

export interface MigrationApprovalCommentResponse {
  id: string;
  workspace_id: string;
  connection_id: string;
  approval_request_id: string;
  migration_id: string;
  author_id: string | null;
  comment: string;
  created_at: string;
}

export interface MigrationPaginatedList<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export type MigrationApprovalCommentListResponse =
  MigrationPaginatedList<MigrationApprovalCommentResponse>;
export type MigrationApprovalRequestListResponse =
  MigrationPaginatedList<MigrationApprovalRequestResponse>;

export interface ListApprovalRequestsParams {
  status?: MigrationApprovalRequestStatus;
  risk_level?: MigrationApprovalPolicyRiskLevel;
  migration_id?: string;
  created_by?: string;
  expires_before?: string;
  expires_after?: string;
  sort_by?: "created_at" | "updated_at" | "expires_at" | "status" | "risk_level";
  sort_direction?: "asc" | "desc";
  limit?: number;
  offset?: number;
}

export interface ListApprovalCommentsParams {
  approval_request_id?: string;
  author_id?: string;
  sort_by?: "created_at";
  sort_direction?: "asc" | "desc";
  limit?: number;
  offset?: number;
}

// ─── Migration: apply windows ──────────────────────────────────────────────

export interface MigrationApplyWindowRequest {
  idempotency_key: string;
  connection_scope?: "connection" | "workspace";
  name: string;
  timezone?: string;
  days_of_week: number[];
  start_time: string;
  end_time: string;
  applies_to_risk_levels?: MigrationApprovalPolicyRiskLevel[];
  is_active?: boolean;
}
export interface MigrationApplyWindowPatchRequest {
  idempotency_key: string;
  name?: string;
  timezone?: string;
  days_of_week?: number[];
  start_time?: string;
  end_time?: string;
  applies_to_risk_levels?: MigrationApprovalPolicyRiskLevel[];
  is_active?: boolean;
}
export interface MigrationApplyWindowDeleteRequest {
  idempotency_key: string;
  confirm_delete: true;
}

export interface MigrationApplyWindowResponse {
  id: string;
  workspace_id: string;
  connection_id: string | null;
  name: string;
  timezone: string;
  days_of_week: number[];
  start_time: string;
  end_time: string;
  applies_to_risk_levels: MigrationApprovalPolicyRiskLevel[];
  is_active: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
}
export type MigrationApplyWindowListResponse = MigrationPaginatedList<MigrationApplyWindowResponse>;
export interface MigrationApplyWindowDeleteResponse {
  id: string;
  deleted: true;
}

// ─── Migration: force-apply audits & governance events ─────────────────────

export interface MigrationRetentionRequest {
  idempotency_key: string;
  retention_hold?: boolean;
  retained_until?: string | null;
  reason: string;
}
export interface MigrationRetentionResponse {
  id: string;
  retention_hold: boolean;
  retained_until: string | null;
  updated: boolean;
}

export interface MigrationForceAuditResponse {
  id: string;
  workspace_id: string;
  connection_id: string;
  migration_id: string;
  forced_by: string | null;
  reason: string;
  risk_level: MigrationApprovalPolicyRiskLevel | null;
  conflict_snapshot: Record<string, unknown>;
  approval_snapshot: Record<string, unknown>;
  backup_id: string | null;
  created_at: string;
}
export type MigrationForceAuditListResponse = MigrationPaginatedList<MigrationForceAuditResponse>;

export interface MigrationEventResponse {
  id: string;
  workspace_id: string;
  connection_id: string;
  migration_id: string | null;
  event_type: string;
  actor_id: string | null;
  payload: Record<string, unknown>;
  payload_hash: string;
  previous_event_hash: string | null;
  redacted_fields: string[];
  created_at: string;
}
export type MigrationEventListResponse = MigrationPaginatedList<MigrationEventResponse>;

// ─── Migration: governance policy ──────────────────────────────────────────

export type MigrationGovernancePolicyScopeKind =
  "workspace" | "connection" | "environment" | "connection_environment";

export interface MigrationGovernancePolicyResponse {
  id: string;
  workspace_id: string;
  connection_id: string | null;
  environment_id: string | null;
  scope_kind: MigrationGovernancePolicyScopeKind;
  min_approvals_by_risk: Record<string, number>;
  review_required_risk_levels: MigrationApprovalPolicyRiskLevel[];
  backup_required_risk_levels: MigrationApprovalPolicyRiskLevel[];
  backup_freshness_minutes: number | null;
  apply_window_required_risk_levels: MigrationApprovalPolicyRiskLevel[];
  force_apply_allowed_roles: string[];
  active_series_switch_allowed_roles: string[];
  self_approval_allowed: boolean;
  version: number;
  emergency_force_apply_allowed: boolean;
  force_apply_bypass_apply_windows: boolean;
  event_retention_days: number | null;
  bundle_retention_days: number | null;
  ai_advisory_retention_days: number | null;
  sql_preview_redaction_policy: Record<string, unknown>;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface MigrationGovernancePolicyScope {
  workspace_id: string;
  connection_id: string | null;
  environment_id: string | null;
  scope_kind: MigrationGovernancePolicyScopeKind;
}

export interface MigrationGovernancePolicyGetResponse {
  requested_scope: MigrationGovernancePolicyScope;
  policy: MigrationGovernancePolicyResponse | null;
  effective_policy: MigrationGovernancePolicyResponse | null;
}

export interface MigrationGovernancePolicyRequest {
  idempotency_key: string;
  expected_version: number;
  min_approvals_by_risk?: Record<string, number>;
  review_required_risk_levels?: MigrationApprovalPolicyRiskLevel[];
  backup_required_risk_levels?: MigrationApprovalPolicyRiskLevel[];
  backup_freshness_minutes?: number;
  apply_window_required_risk_levels?: MigrationApprovalPolicyRiskLevel[];
  force_apply_allowed_roles?: string[];
  active_series_switch_allowed_roles?: string[];
  self_approval_allowed?: boolean;
  emergency_force_apply_allowed?: boolean;
  force_apply_bypass_apply_windows?: boolean;
  event_retention_days?: number;
  bundle_retention_days?: number;
  ai_advisory_retention_days?: number;
  sql_preview_redaction_policy?: Record<string, unknown>;
}
export interface GetGovernancePolicyParams {
  environment_id?: string;
  include_effective?: boolean;
}
export interface UpdateGovernancePolicyParams {
  environment_id?: string;
}

// ─── Migration: notifications outbox ───────────────────────────────────────

export type MigrationNotificationStatus =
  "pending" | "sent" | "failed" | "dead_lettered" | "cancelled";

export interface MigrationNotificationResponse {
  id: string;
  workspace_id: string;
  connection_id: string;
  migration_id: string;
  event_id: string;
  notification_type: string;
  recipient_user_id: string | null;
  channel: string;
  payload: Record<string, unknown>;
  status: MigrationNotificationStatus;
  attempt_count: number;
  next_attempt_at: string;
  last_error: string | null;
  dispatch_token: string | null;
  dispatch_locked_until: string | null;
  claimed_at: string | null;
  created_at: string;
  sent_at: string | null;
}
export type MigrationNotificationListResponse =
  MigrationPaginatedList<MigrationNotificationResponse>;

export interface MigrationNotificationDispatchRequest {
  channel?: string;
  limit?: number;
  lock_seconds?: number;
  max_attempts?: number;
}
export interface MigrationNotificationDispatchResponse {
  dispatch_token: string;
  claimed_count: number;
  sent_count: number;
  failed_count: number;
  dead_lettered_count: number;
  items: MigrationNotificationResponse[];
}

export interface MigrationNotificationRetryRequest {
  idempotency_key: string;
  next_attempt_at: string;
}
export interface MigrationNotificationDeadLetterRequest {
  idempotency_key: string;
  reason: string;
}
export interface MigrationNotificationCancelRequest {
  idempotency_key: string;
  reason: string;
}

// ─── Migration: promotion environments ─────────────────────────────────────

export type MigrationEnvironmentKind = "development" | "staging" | "production" | "custom";

export interface MigrationEnvironmentResponse {
  id: string;
  workspace_id: string;
  connection_id: string;
  name: string;
  kind: MigrationEnvironmentKind;
  promotion_order: number;
  requires_approval: boolean;
  requires_backup: boolean;
  created_by: string | null;
  created_at: string | null;
  updated_at: string | null;
}
export interface MigrationEnvironmentListResponse {
  items: MigrationEnvironmentResponse[];
  total: number;
}
export interface MigrationEnvironmentRequest {
  connection_id: string;
  name: string;
  kind?: MigrationEnvironmentKind;
  promotion_order?: number;
  requires_approval?: boolean;
  requires_backup?: boolean;
}
export type MigrationEnvironmentPatchRequest = Partial<
  Omit<MigrationEnvironmentRequest, "connection_id">
>;

// ─── Migration: promotion runs ─────────────────────────────────────────────

export interface MigrationPromotionRunItem {
  id: string;
  source_migration_id: string;
  target_migration_id: string | null;
  order_index: number;
  status: string;
  created_at: string;
}

export interface MigrationPromotionRunResponse {
  id: string;
  workspace_id: string;
  source_connection_id: string;
  target_connection_id: string;
  source_series_id: string;
  status: string;
  bundle_checksum: string;
  drift_report: Record<string, unknown>;
  created_by: string | null;
  created_at: string | null;
  updated_at: string | null;
  items: MigrationPromotionRunItem[];
  bundle_export_id: string | null;
}

export interface MigrationPromotionRunRequest {
  target_connection_id: string;
  migration_ids?: string[] | null;
  base_migration_id?: string | null;
  retention_days?: number;
  source_schema?: string;
}
export interface MigrationPromotionDriftCheckRequest {
  expected_base_schema?: Record<string, unknown>;
  target_live_schema?: Record<string, unknown>;
  target_schema?: string;
}
export interface MigrationPromotionImportRequest {
  target_environment_id?: string;
  target_schema?: string;
}
export interface MigrationPromotionApplyRequest {
  current_target_schema_epoch?: number;
  current_target_schema_checksum?: string;
  target_schema?: string;
  force_apply?: boolean;
  force_reason?: string;
  confirmed?: boolean;
  confirm_token?: string;
  backup_id?: string;
  idempotency_key?: string;
}
export type MigrationPromotionActionRequest =
  | MigrationPromotionDriftCheckRequest
  | MigrationPromotionImportRequest
  | MigrationPromotionApplyRequest
  | Record<string, never>;

export interface MigrationPromotionBundleResponse {
  export_id: string;
  bundle_checksum: string;
  signature: string | null;
  expires_at: string | null;
  encryption_key_id: string | null;
  redaction_summary: Record<string, unknown>;
  bundle: { migrations: unknown[]; metadata: Record<string, unknown> };
}

// ─── Migration: series ─────────────────────────────────────────────────────

export interface MigrationSeriesResponse {
  id: string;
  workspace_id: string;
  connection_id: string;
  name: string;
  description: string | null;
  status: MigrationSeriesStatus;
  base_migration_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
  merged_at: string | null;
  retention_hold: boolean;
  is_active: boolean;
  retention_policy_state: Record<string, unknown>;
  deletion_policy_state: Record<string, unknown>;
  pending_count: number;
  applied_count: number;
  failed_count: number;
  head_migration: MigrationResponse | null;
  tail_migration: MigrationResponse | null;
  conflict_summary: Record<string, unknown>;
  approval_summary: Record<string, unknown>;
  last_activity_at: string | null;
  migrations: MigrationResponse[];
  /**
   * Populated only when `status === "merged"`. The target series this
   * branch merged into, per `migrations.md` §GET /series/tree.
   */
  merged_into_series_id: string | null;
  /**
   * The target migration id when recoverable (squashed migration id, else
   * the last moved migration id). May be null for legacy merges predating
   * the audit payload.
   */
  merged_into_migration_id: string | null;
}
export interface ListMigrationSeriesParams {
  status?: MigrationSeriesStatus;
  is_active?: boolean;
  sort_by?: "created_at" | "updated_at" | "name" | "status" | "last_activity_at" | "pending_count";
  sort_direction?: "asc" | "desc";
  limit?: number;
  offset?: number;
}
export type MigrationSeriesListResponse = MigrationPaginatedList<MigrationSeriesResponse>;

/**
 * Severity scale for `MigrationConflictEdge`. Ordered by weight, highest first,
 * per `migrations-frontend-guide.md` §6.2.
 *
 * Exhaustive on purpose: an unknown severity from the backend must not
 * silently downgrade to a generic "info" render. `toSeriesTreeViewModel`
 * relies on this union being complete via an exhaustive switch — add a new
 * severity here and the switch fails to compile until every render site
 * decides how to draw it.
 */
export type MigrationConflictEdgeSeverity =
  | "hard_block"
  | "review_required"
  | "ordering"
  | "info";

/**
 * One unordered, cross-migration conflict edge from `GET /series/tree`.
 * Pairs are already deduped server-side — a single edge represents both
 * sides of the collision regardless of which migration reported it.
 */
export interface MigrationConflictEdge {
  migration_id: string;
  blocker_migration_id: string;
  severity: MigrationConflictEdgeSeverity;
  code: string;
  conflict_type: string;
}

export interface MigrationSeriesTreeResponse {
  items: MigrationSeriesResponse[];
  total: number;
  limit: number;
  offset: number;
  active_series_id: string | null;
  /**
   * Top-level array of conflict edges across every migration in `items`.
   * Bounded to 5000 entries server-side. Order is not part of the
   * contract — sort in the view model if display order matters.
   */
  conflict_edges: MigrationConflictEdge[];
  contract: "migration_series_tree.v1";
}

export interface MigrationSeriesRequest {
  name: string;
  description?: string | null;
  base_migration_id?: string | null;
  copy_pending_changes?: boolean;
  activate?: boolean;
  idempotency_key?: string;
}
export interface MigrationSeriesPatchRequest {
  name?: string;
  description?: string | null;
  retention_hold?: boolean;
  idempotency_key?: string;
}

export interface MigrationSeriesActivateResponse {
  previous_series: MigrationSeriesResponse | null;
  new_series: MigrationSeriesResponse;
  pending_count: number;
  warnings: string[];
}

export type MigrationSeriesMergeStatus = "clean" | "conflicts" | "blocked";

export interface MigrationSeriesCompareResponse {
  source_series_id: string;
  target_series_id: string;
  common_ancestor: MigrationResponse | null;
  common_ancestor_status: string;
  migrations_only_in_source: MigrationResponse[];
  migrations_only_in_target: MigrationResponse[];
  affected_object_overlap: unknown[];
  sql_checksum_overlap: unknown[];
  conflict_severity_summary: Record<string, unknown>;
  projected_validation: Record<string, unknown>;
  projection_uncertainty: Record<string, unknown>;
  merge_status: MigrationSeriesMergeStatus;
  warnings: string[];
}

export interface MigrationSeriesOperationRequest {
  target_series_id: string;
  target_migration_id?: string | null;
  idempotency_key?: string;
}
export interface MigrationSeriesMergeRequest {
  target_series_id: string;
  mode?: "move" | "squash";
  squash_label?: string;
  idempotency_key?: string;
}

export interface MigrationSeriesOperationResponse {
  source_series: MigrationSeriesResponse;
  target_series: MigrationSeriesResponse;
  comparison: MigrationSeriesCompareResponse;
  moved_migration_ids: string[];
  squashed_migration_id: string | null;
  warnings: string[];
}

export interface MigrationSimulationRequest {
  schema_name?: string;
  target_kind?: "schema" | "table" | "column" | "index" | "enum_type" | "extension";
  table_name?: string;
  object_name?: string;
}

export interface MigrationExplainConflictsRequest {
  use_thinking_model?: boolean;
}
export interface MigrationSplitGroup {
  label: string;
  statement_indexes: number[];
}
export interface MigrationSplitRequest {
  groups: MigrationSplitGroup[];
  idempotency_key?: string;
  comment?: string;
}
export type MigrationSeriesSimulationResponse = MigrationSeriesSimulationDetail;
export type MigrationDiagnosticsResponse = MigrationDiagnosticsDetail;
export type MigrationConflictDiffResponse = MigrationConflictDiffDetail;
export type MigrationExplainConflictsResponse = MigrationExplainConflictsDetail;
export type MigrationSuggestRenameResolutionResponse = MigrationSuggestRenameResolutionDetail;
export type MigrationSplitResponse = MigrationSplitDetail;

export type MigrationApiObject = Record<string, unknown>;
export type MigrationApiList<T = MigrationApiObject> = T[];

export interface MigrationSeriesSimulationDetail {
  contract: "migration_series_simulation.v1";
  live_state: { base_schema_epoch: number };
  pending_projected_state: Record<string, unknown>;
  source_mappings: unknown[];
  unsupported_sql_fragments: unknown[];
  warnings: unknown[];
  simulation_errors: unknown[];
  validation_summary: Record<string, unknown>;
  dependency_graph: Record<string, unknown>;
  projection_complete: boolean;
  projection_confidence: "full" | "partial" | "low";
  projection_completeness: Record<string, unknown>;
  unsupported_or_uncertain_state: boolean;
  base_schema_epoch_used: number;
  pending_head_migration_used: string | null;
  projected_schema_epoch_marker: string;
  ordered_migrations_included: unknown[];
}

export interface MigrationDiagnosticsDetail {
  contract: "migration_rollout_diagnostics.v1";
  workspace_id: string;
  connection_id: string | null;
  generated_at: string;
  status: "pass" | "warning";
  total_findings: number;
  checks: Record<string, unknown>;
  backfill_safety: Record<string, unknown>;
}

export interface MigrationConflictDiffDetail {
  contract: "migration_conflict_diff.v1";
  migration_id: string;
  connection_id: string;
  series_id: string;
  projection_complete: boolean;
  unsupported_sql_fragments: unknown[];
  before_live_object_summary: Record<string, unknown>;
  incoming_projected_object_summary: Record<string, unknown>;
  pending_projected_object_summary: Record<string, unknown>;
  final_projected_object_if_applied_in_current_order: Record<string, unknown>;
  conflicts_by_object: unknown[];
  sql_preview: Record<string, unknown>;
  recommended_actions: Array<{ code: string; label: string }>;
}

export interface MigrationExplainConflictsDetail {
  contract: "migration_conflict_ai_explanation.v1";
  migration_id: string;
  connection_id: string;
  advisory: {
    summary: string;
    explanation: string;
    recommended_resolution: string;
  };
  safety: {
    risk_level: string;
    concerns: unknown[];
  };
}

export interface MigrationRenameSuggestion {
  old_name: string;
  new_name: string;
  object_type: string;
  sql: string;
}

export interface MigrationSuggestRenameResolutionDetail {
  contract: "migration_rename_resolution_suggestion.v1";
  migration_id: string;
  connection_id: string;
  suggestions: MigrationRenameSuggestion[];
  risks: string[];
  required_approval: boolean;
  required_confirmation: boolean;
  auto_applied: boolean;
}

export interface MigrationSplitDetail {
  contract: "migration_split.v1";
  original_migration_id: string;
  superseded_by_migration_ids: string[];
  migrations: MigrationResponse[];
  idempotent_replay: boolean;
}

export type MigrationFailureType =
  | "validation"
  | "insufficient_role"
  | "insufficient_privileges"
  | "connection_not_found"
  | "not_found"
  | "apply_lock_contention"
  | "series_operation_lock_contention"
  | "stale_idempotency_key"
  | "concurrent_state_transition_conflict"
  | "unresolved_conflicts"
  | "pending_predecessors"
  | "parent_not_applied"
  | "syntax_validation_failed"
  | "outside_apply_window"
  | "confirmation_required"
  | "backup_required"
  | "projected_chain_validation_failed"
  | "batch_governance_input_required"
  | "baseline_rollback_forbidden"
  | "unsupported_generated_by"
  | "migration_safety_checks_required"
  | "migration_not_found"
  | "approval_not_required"
  | "approval_already_resolved"
  | "approval_request_not_found"
  | "self_approval_forbidden"
  | "duplicate_reviewer_decision"
  | "expired_approval_request"
  | "reviewer_required"
  | "rejection_comment_required"
  | "apply_window_not_found"
  | "governance_policy_malformed"
  | "force_audit_not_found"
  | "migration_event_not_found"
  | "optimistic_concurrency_version_mismatch"
  | "notification_not_found"
  | "notification_dispatch_permanently_failed"
  | "promotion_environment_conflict"
  | "promotion_environment_not_found"
  | "promotion_bundle_invalid"
  | "promotion_bundle_not_found"
  | "promotion_import_invalid"
  | "promotion_drift_stale"
  | "invalid_migration_series_request"
  // 409 on POST /{connection_id}/series — MAX_SERIES_PER_CONNECTION reached (added 2026-07-17).
  | "series_limit_reached"
  | "unknown";

// Optional hint for MigrationsApi.classifyFailure: when a 404 arrives without
// a domain code in `detail.code` (doc allows the bare `{"detail": "..."}`
// envelope, § Domain-Wide Error Envelope), the classifier collapses to
// `"not_found"`. A caller that knows the route it hit passes one of these
// values so the classifier can return the specific `*_not_found` failure
// type instead. Never overrides an explicit `detail.code`.
export type MigrationNotFoundDomain =
  | "migration"
  | "approval_request"
  | "apply_window"
  | "force_audit"
  | "migration_event"
  | "notification"
  | "promotion_environment"
  | "promotion_bundle";

// ─── AI ─────────────────────────────────────────────────────────────────

export interface AiStatusResponse {
  available: boolean;
  default_model: string;
  thinking_model: string;
  // Chat routes return 503 unless this is true — gate chat UI on it (added 2026-07-17).
  chat_enabled: boolean;
  // Task names that run free (rate-capped only); every other task debits credit.
  free_tasks: string[];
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

export interface AiOptimizeRequest {
  sql: string;
  use_thinking_model?: boolean;
}

export interface AiRewriteSuggestion {
  original: string;
  improved: string;
  reason: string;
}

export interface AiOptimizeSuggestions {
  indexes: string[];
  rewrites: AiRewriteSuggestion[];
  warnings: string[];
}

export interface AiOptimizeResponse {
  suggestions: AiOptimizeSuggestions;
  model_used: string;
}

export type AiTaskType =
  | "query_explain"
  | "query_optimize"
  | "table_explain"
  | "schema_assist"
  | "result_analyze"
  | "error_fix";

export type AiSafetyMode = "read_only_assistant";

export interface AiTaskSafety {
  mode: AiSafetyMode;
  allow_execution: false;
  allow_destructive_sql: false;
}

export interface AiTaskContext {
  sql?: string;
  schema_snapshot?: Record<string, unknown>;
  table_profile?: Record<string, unknown>;
  sample_rows?: Record<string, unknown>[];
  execution_plan?: Record<string, unknown>;
  runtime_metrics?: Record<string, unknown>;
  error_payload?: Record<string, unknown>;
  user_constraints?: Record<string, unknown>;
}

export interface AiTaskRequest {
  contract_version?: "ai.v1";
  task: AiTaskType;
  intent: string;
  context?: AiTaskContext;
  safety: AiTaskSafety;
  use_thinking_model?: boolean;
}

export interface AiTaskEvidence {
  type: string;
  value: Record<string, unknown>;
}

export interface AiSuggestedAction {
  type: string;
  payload: Record<string, unknown>;
  rationale: string;
  risk_level: string;
}

export interface AiTaskConfidence {
  level: "low" | "medium" | "high";
  reason: string;
}

export interface AiTaskResponseSafety {
  destructive_possible: boolean;
  execution_performed: false;
}

export interface AiTaskMeta {
  model_used: string;
  request_id: string;
  latency_ms: number;
  workspace_id: string;
  connection_id: string;
  context_bytes: number;
  task: AiTaskType;
  surface: string;
  parity_metric_key: string;
}

export interface AiTaskResponse {
  contract_version: "ai.v1";
  task: AiTaskType;
  summary: string;
  analysis: string;
  evidence: AiTaskEvidence[];
  warnings: string[];
  assumptions: string[];
  suggested_actions: AiSuggestedAction[];
  confidence: AiTaskConfidence;
  safety: AiTaskResponseSafety;
  meta: AiTaskMeta;
}

export type AiSchemaChangeAction =
  "add_column" | "create_index" | "add_unique_constraint" | "create_policy";

export interface AiSchemaChangeColumn {
  name: string;
  data_type: string;
  nullable?: boolean;
  default?: string | null;
}

export interface AiSchemaChangeIndex {
  name: string;
  columns: string[];
  unique?: boolean;
}

export interface AiSchemaChangeConstraint {
  name: string;
  columns: string[];
}

export interface AiSchemaChangePolicy {
  name: string;
  command: string;
  roles: string[];
  using?: string | null;
  with_check?: string | null;
}

export interface AiSchemaChangeRequest {
  action: AiSchemaChangeAction;
  schema_name?: string;
  table_name: string;
  column?: AiSchemaChangeColumn;
  index?: AiSchemaChangeIndex;
  constraint?: AiSchemaChangeConstraint;
  policy?: AiSchemaChangePolicy;
  dry_run?: boolean;
  apply_mode?: "pending";
  base_schema_epoch?: number;
  confirmed?: boolean;
  confirm_token?: string;
}

export interface AiSchemaChangeDryRunResponse {
  sql: string[];
  dry_run: true;
  status: null;
  error: null;
}

export type AiSchemaChangeResponse = AiSchemaChangeDryRunResponse | Record<string, unknown>;

export interface AiRegisterSqlMigrationRequest {
  label: string;
  sql: string;
  down_sql?: string;
  advisory_conflict_explanation?: string;
}

export interface AiParserFallbackObject {
  type: string;
  name: string;
  table?: string;
}

export interface AiRegisterSqlMigrationResponse {
  migration_id: string;
  version: string;
  label: string;
  generated_by: "ai";
  syntax_valid: boolean | null;
  has_conflict: boolean;
  conflict_report: Record<string, unknown> | null;
  advisory_conflict_explanation: string | null;
  advisory_only: true;
  parser_fallback_objects: AiParserFallbackObject[];
  parent_id: string | null;
  series_id: string;
}

// Terminal structured frame on chat turn streams (ai.chat.v1). `suggested_actions`
// is advisory (chat has no apply path); `safety.execution_performed` is always false.
export interface AiChatEnvelope {
  suggested_actions: AiSuggestedAction[];
  confidence: AiTaskConfidence;
  warnings: string[];
  safety: AiTaskResponseSafety;
}

// ─── AI multi-turn chat (ai.chat.v1) ────────────────────────────────────
// Dark-launched behind AI_CHAT_ENABLED — every route returns 503 until enabled.
// Check AiStatusResponse.chat_enabled before mounting chat UI.

export interface AiChatSessionCreateRequest {
  // Same keys as AiTaskContext — governed and denylist-masked once at create.
  scope?: AiTaskContext;
  safety: AiTaskSafety;
}

export interface AiChatSessionCreateResponse {
  contract_version: "ai.chat.v1";
  session_id: string;
  connection_id: string;
  scope_summary: { keys: string[] };
  expires_at: string;
}

export interface AiChatTurnRequest {
  message: string;
  safety: AiTaskSafety;
  use_thinking_model?: boolean;
}

export type AiChatTurnRole = "user" | "model";

export interface AiChatTurn {
  role: AiChatTurnRole;
  text: string;
  ts: string;
}

export interface AiChatSessionResponse {
  contract_version: "ai.chat.v1";
  session_id: string;
  connection_id: string;
  turns: AiChatTurn[];
  created_at: string;
  updated_at: string;
  expires_at: string;
}

export interface AiChatSessionSummary {
  session_id: string;
  connection_id: string;
  turn_count: number;
  created_at: string;
  updated_at: string;
}

export interface AiChatSessionListResponse {
  contract_version: "ai.chat.v1";
  sessions: AiChatSessionSummary[];
}

export type AiStreamEvent =
  | { type: "chunk"; text: string }
  | { type: "envelope"; envelope: AiChatEnvelope }
  | { type: "done" }
  | { type: "error"; error: string; status?: number };

export interface AiStreamOptions {
  signal?: AbortSignal;
  onStart?: (meta: ResponseMeta) => void;
  onChunk?: (event: Extract<AiStreamEvent, { type: "chunk" }>) => void;
  onEnvelope?: (event: Extract<AiStreamEvent, { type: "envelope" }>) => void;
  onDone?: () => void;
  onError?: (event: Extract<AiStreamEvent, { type: "error" }>) => void;
  onAbort?: () => void;
}

export type AiStreamResult =
  { ok: true; stream: AsyncIterable<AiStreamEvent>; meta: ResponseMeta } | ApiFailure;

export type AiFailureType =
  | "schema_cache_not_ready"
  | "sql_validation_failed"
  | "unauthorized"
  | "workspace_forbidden"
  | "insufficient_privileges"
  | "connection_not_found"
  | "context_too_large"
  | "validation"
  // 402 — workspace has no AI credit; surface an "add AI credits" prompt (added 2026-07-17).
  | "payment_required"
  // 409 on chat session create — user hit AI_CHAT_MAX_SESSIONS_PER_USER.
  | "chat_session_limit"
  | "quota_exhausted"
  | "rate_limited"
  | "upstream_ai_error"
  | "ai_unavailable"
  | "unknown";

// ─── Extension ─────────────────────────────────────────────────────────────────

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

export type ExtensionApplyMode = "now" | "pending" | "review_required" | "background" | "queued";

export type ExtensionSchemaChangeStatus =
  | "applied"
  | "pending"
  | "queued"
  | "blocked"
  | "needs-review"
  | "failed"
  | "applying"
  | "refresh-needed";

export type ExtensionRiskLevel = "security_sensitive";
export type ExtensionOperation = "install" | "uninstall";

export interface ExtensionInfo {
  name: string;
  default_version: string | null;
  installed_version: string | null;
  installed: boolean;
  display_name: string;
  description: string;
  category: ExtensionCategory;
  requires_superuser: boolean;
  docs_url: string | null;
  is_curated: boolean;
}

export type ExtensionDetail = ExtensionInfo;

export interface ExtensionListResponse {
  extensions: ExtensionInfo[];
  installed_count: number;
  total_available: number;
}

export interface InstalledExtensionListResponse {
  extensions: ExtensionInfo[];
  count: number;
}

export interface ExtensionEnableRequest {
  name: string;
  schema_name?: string;
  extension_dependencies?: string[];
  dry_run?: boolean;
  apply_mode?: ExtensionApplyMode | null;
  base_schema_epoch?: number | null;
  confirmed?: boolean;
  confirm_token?: string | null;
}

export interface ExtensionUninstallRequest {
  cascade?: boolean;
  extension_dependencies?: string[];
  dry_run?: boolean;
  apply_mode?: ExtensionApplyMode | null;
  base_schema_epoch?: number | null;
  confirmed?: boolean;
  confirm_token?: string | null;
}

export interface ExtensionAffectedObject {
  type: "extension";
  schema_name?: string;
  name: string;
  operation: ExtensionOperation;
}

export interface ExtensionNextAction {
  code: string;
  label: string;
}

export interface ExtensionObjectSchemaEpoch {
  object_type?: string;
  object_name?: string;
  schema_name?: string | null;
  schema_epoch?: number | null;
  current_schema_epoch?: number | null;
  client_schema_epoch?: number | null;
}

export interface ExtensionInstallResult {
  sql: string[];
  dry_run: boolean;
  status: ExtensionSchemaChangeStatus | null;
  error: string | null;
  code: string | null;
  message: string | null;
  affected_objects: ExtensionAffectedObject[];
  risk_level: ExtensionRiskLevel;
  risk_reasons: string[];
  conflicts: unknown[];
  warnings: unknown[];
  next_actions?: ExtensionNextAction[];
  requires_confirmation: boolean;
  extensions_required: string[];
  migration_id: string | null;
  migration_version: string | null;
  migration_label: string | null;
  parent_id?: string | null;
  series_id?: string | null;
  applied?: boolean;
  schema_epoch?: number | null;
  current_schema_epoch?: number | null;
  client_schema_epoch?: number | null;
  object_schema_epochs?: ExtensionObjectSchemaEpoch[];
}

export type ExtensionFailureType =
  | "unauthenticated"
  | "workspace_required"
  | "connection_not_found"
  | "extension_not_found"
  | "database_pool_unreachable"
  | "validation"
  | "internal_error"
  | "unknown";

// ─── Connection ─────────────────────────────────────────────────────────────────

export type ConnectionLifecycleState = "baseline_required" | "ready";
export type ConnectionStatus = "active" | "sleeping" | "unreachable" | "degraded";
export type ConnectionCloudProvider =
  | "neon"
  | "supabase"
  | "railway"
  | "render"
  | "aws_rds"
  | "google_cloud_sql"
  | "azure"
  | "aiven"
  | "local"
  | "unknown";

export interface ConnectionExtensionCapability {
  name: string;
  default_version: string | null;
  installed_version: string | null;
}

export interface ConnectionPrivilegeReport {
  is_read_only: boolean;
  can_create_schema: boolean;
  can_manage_extensions: boolean;
  can_read_stats: boolean;
  current_role: string | null;
  missing_roles: string[];
  privilege_warnings: string[];
}

export type ConnectionSslAdvisoryCode =
  | "SSL_REQUIRE_NO_CA_VERIFY"
  | "SSL_VERIFY_CA_NO_HOSTNAME_CHECK";

export interface ConnectionSslAdvisory {
  code: ConnectionSslAdvisoryCode;
  severity: "warning" | "info" | "critical";
  sslmode: string;
  // Display only — not a stable string, do not parse.
  message: string;
  // Display only — not a stable string, do not parse.
  recommended_action: string;
}

export interface ConnectionCapabilities {
  has_pgvector?: boolean;
  has_postgis?: boolean;
  has_pg_trgm?: boolean;
  has_uuid_ossp?: boolean;
  has_pg_stat_statements?: boolean;
  extensions?: ConnectionExtensionCapability[];
  privileges?: ConnectionPrivilegeReport;
  ssl_advisory?: ConnectionSslAdvisory;
  [key: string]: unknown;
}

export interface ConnectionBaselineState {
  lifecycle_state: ConnectionLifecycleState;
  is_ready: boolean;
  retry_available: boolean;
  last_attempt_status: "valid_snapshot" | "failed" | null;
  last_error_code:
    | "INTROSPECTION_TIMEOUT"
    | "INTROSPECTION_UNAVAILABLE"
    | "TARGET_SCHEMA_MISSING"
    | "INTROSPECTION_INCOMPLETE"
    | "INTROSPECTION_INCONSISTENT"
    | "MISSING_EXPLICIT_BASELINE_MARKER"
    | "LINEAGE_BASELINE_INVARIANT_VIOLATION"
    | "CONNECTION_NOT_FOUND"
    | "CONNECTION_BASELINE_REQUIRED"
    | null;
  last_error: string | null;
  migration_id: string | null;
  migration_version: string | null;
}

export interface ConnectionResponse {
  id: string;
  workspace_id: string;
  name: string;
  slug: string;
  host: string | null;
  port: number | null;
  database: string | null;
  pg_version: string | null;
  cloud_provider: ConnectionCloudProvider;
  status: ConnectionStatus;
  lifecycle_state: ConnectionLifecycleState;
  last_connected_at: string | null;
  keep_alive_enabled: boolean;
  keep_alive_interval_seconds: number;
  default_schema: string;
  capabilities: ConnectionCapabilities;
  baseline_state: ConnectionBaselineState;
  ca_bundle_fingerprint: string | null;
  created_at: string;
}

export interface ConnectionTestRequest {
  url: string;
}

export type ConnectionTestResult = ConnectionTestResponse;

// Values reachable via POST /{connection_id}/ssl-mode. disable/allow/prefer exist in the
// backend SSLMode enum but are only reachable by recreating the connection with an explicit URL.
export type ConnectionSwitchableSslMode = "verify-full" | "verify-ca" | "require";

// Full backend SSLMode enum — used for acknowledged_sslmode on POST /connections.
export type ConnectionSslMode =
  | "disable"
  | "allow"
  | "prefer"
  | "require"
  | "verify-ca"
  | "verify-full";

export interface ConnectionTestResponse {
  success: boolean;
  host: string | null;
  port: number | null;
  database: string | null;
  pg_version: string | null;
  pg_version_num: number | null;
  cloud_provider: ConnectionCloudProvider | null;
  capabilities: ConnectionCapabilities | null;
  was_sleeping: boolean;
  error: string | null;
  effective_sslmode: string | null;
  error_code: "SSL_VERIFY_FULL_FAILED" | null;
  available_fallbacks: ConnectionSwitchableSslMode[] | null;
  ca_bundle_upload_supported: boolean | null;
}

export interface ConnectionCreateRequest {
  url: string;
  name: string;
  keep_alive_enabled?: boolean;
  keep_alive_interval_seconds?: number;
  acknowledged_sslmode?: ConnectionSslMode | null;
  default_schema?: string | null;
}

export interface ConnectionListParams {
  limit?: number;
  offset?: number;
}

export interface ConnectionListResponse {
  items: ConnectionResponse[];
  total: number;
  limit: number;
  offset: number;
}

export interface ConnectionUpdateRequest {
  name?: string;
  keep_alive_enabled?: boolean;
  keep_alive_interval_seconds?: number;
  // Never null — omit the field to leave it unchanged; the backend rejects an explicit null.
  default_schema?: string;
}

export interface ConnectionPingResponse {
  success: boolean;
  message: string;
}

export interface ConnectionHeartbeatResponse {
  status: "acknowledged";
}

export interface ConnectionReonboardBaselineRequest {
  reason: string;
}

export interface ConnectionSslModeUpdateRequest {
  sslmode: ConnectionSwitchableSslMode;
}

export interface ConnectionCaBundleUploadRequest {
  pem: string;
}

export interface ConnectionCaBundleResponse {
  connection_id: string;
  ca_bundle_fingerprint: string | null;
}

export type ConnectionAuthFailureType =
  "auth_missing" | "token_expired" | "auth_invalid" | "share_guest_forbidden";

export type ConnectionTestFailureType = ConnectionAuthFailureType | "validation" | "unknown";
export type ConnectionCreateFailureType =
  | ConnectionAuthFailureType
  | "keep_alive_tier_required"
  | "duplicate_connection"
  | "connection_test_failed"
  | "ssl_mode_unspecified"
  | "ssl_mode_invalid_acknowledgment"
  | "workspace_policy_verify_full_required"
  | "validation"
  | "unknown";
export type ConnectionListFailureType =
  | Exclude<ConnectionAuthFailureType, "share_guest_forbidden">
  | "workspace_context_required"
  | "validation"
  | "unknown";
export type ConnectionGetFailureType =
  Exclude<ConnectionAuthFailureType, "share_guest_forbidden"> | "connection_not_found" | "unknown";
export type ConnectionUpdateFailureType =
  | ConnectionAuthFailureType
  | "insufficient_role"
  | "keep_alive_tier_required"
  | "connection_not_found"
  | "duplicate_connection"
  | "validation"
  | "unknown";
export type ConnectionDeleteFailureType =
  ConnectionAuthFailureType | "insufficient_role" | "connection_not_found" | "unknown";
export type ConnectionPingFailureType =
  ConnectionAuthFailureType | "connection_not_found" | "unknown";
export type ConnectionHeartbeatFailureType =
  Exclude<ConnectionAuthFailureType, "share_guest_forbidden"> | "connection_not_found" | "unknown";
export type ConnectionRefreshFailureType = ConnectionPingFailureType;
export type ConnectionRetryBaselineFailureType = ConnectionDeleteFailureType;
export type ConnectionReonboardBaselineFailureType = ConnectionDeleteFailureType | "validation";
export type ConnectionSslModeFailureType =
  | ConnectionAuthFailureType
  | "insufficient_role"
  | "connection_not_found"
  | "workspace_policy_verify_full_required"
  | "workspace_policy_ca_bundle_pinning_required"
  | "connection_test_failed"
  | "invariant_violation"
  | "unknown";
export type ConnectionCaBundleUploadFailureType =
  | ConnectionAuthFailureType
  | "insufficient_role"
  | "connection_not_found"
  | "ca_bundle_too_large"
  | "ca_bundle_invalid_pem"
  | "connection_test_failed"
  | "unknown";
export type ConnectionCaBundleDeleteFailureType =
  | ConnectionAuthFailureType
  | "insufficient_role"
  | "connection_not_found"
  | "workspace_policy_ca_bundle_pinning_required"
  | "unknown";
export type ConnectionFailureType =
  | ConnectionTestFailureType
  | ConnectionCreateFailureType
  | ConnectionListFailureType
  | ConnectionGetFailureType
  | ConnectionUpdateFailureType
  | ConnectionDeleteFailureType
  | ConnectionPingFailureType
  | ConnectionHeartbeatFailureType
  | ConnectionRefreshFailureType
  | ConnectionRetryBaselineFailureType
  | ConnectionReonboardBaselineFailureType
  | ConnectionSslModeFailureType
  | ConnectionCaBundleUploadFailureType
  | ConnectionCaBundleDeleteFailureType;

// ─── Backups ─────────────────────────────────────────────────────────────────

export type BackupsFormat = "calyph" | "sql";

export type BackupsStatus = "pending" | "running" | "completed" | "failed" | "restored";

export type BackupsRestoreStrategy = "skip" | "overwrite" | "review";

export type BackupsRestoreJobStatus = "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";

export interface BackupsListBackupsParams {
  limit?: number;
  offset?: number;
}

export interface BackupsBackupRecord {
  id: string;
  label: string;
  format: BackupsFormat;
  status: BackupsStatus;
  size_bytes: number | null;
  part_count: number;
  total_rows: number | null;
  schema_version: string | null;
  // Non-null, defaults to 0 (BackupRecord.schema_order_index nullable=False).
  schema_order_index: number;
  // Anchor migration / series at backup time; null when unanchored.
  head_migration_id: string | null;
  series_id: string | null;
  // Canonical hash of the embedded schema block; null when absent.
  schema_fingerprint: string | null;
  // Set on completion; immutable — sealed backups reject all other mutation.
  sealed_at: string | null;
  error: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface BackupsListBackupsResponse {
  backups: BackupsBackupRecord[];
  total: number;
  limit: number;
  offset: number;
}

export interface BackupsCreateBackupRequest {
  label: string;
  format?: BackupsFormat;
  schema_only?: boolean;
}

export interface BackupsCreateBackupResponse {
  id: string;
  status: "pending";
  size_bytes: null;
  part_count: number;
  schema_version: string | null;
  schema_order_index: number;
  head_migration_id: string | null;
  series_id: string | null;
}

export type BackupsPerRowOverrides = Record<string, Record<string, BackupsRestoreStrategy>>;

export interface BackupsRestoreBackupRequest {
  strategy?: BackupsRestoreStrategy | null;
  restore_session_id?: string | null;
  per_row_overrides?: BackupsPerRowOverrides | null;
}

export interface BackupsConflictTableReport {
  new_rows: number;
  conflicting_count: number;
  conflicting_pks: string[];
}

export type BackupsConflictReport = Record<string, BackupsConflictTableReport>;

export interface BackupsRestorePhaseOneResult {
  phase: 1;
  restore_session_id: string;
  has_conflicts: boolean;
  conflict_report: BackupsConflictReport;
  message: string;
}

export interface BackupsRestorePhaseTwoResult {
  phase: 2;
  strategy: BackupsRestoreStrategy;
  restored_tables: string[];
  skipped_rows: Record<string, number>;
  schema_version: string | null;
  schema_order_index: number;
  restore_migration_id: string | null;
  audit_warning: boolean;
}

export type BackupsRestoreJobResult = BackupsRestorePhaseOneResult | BackupsRestorePhaseTwoResult;

export interface BackupsRestoreJobStatusResponse {
  job_id: string;
  status: BackupsRestoreJobStatus;
  result: BackupsRestoreJobResult | null;
  error: string | null;
}

export interface BackupsDownloadResponse {
  url: string;
  expires_in: number;
  part: number;
  total_parts: number;
}

export interface BackupsDiffBackupsRequest {
  backup_a_id: string;
  backup_b_id: string;
}

export interface BackupsSchemaChange {
  kind: string;
  table: string;
  column?: string;
  data_type?: string;
  is_destructive: boolean;
}

export interface BackupsDiffBackupSummary {
  id: string;
  label: string;
  schema_version: string | null;
  schema_order_index: number;
  part_count: number;
  created_at: string;
}

export interface BackupsDiffBackupsResponse {
  diff_source: "schema_only";
  from_version: string | null;
  to_version: string | null;
  from_index: number;
  to_index: number;
  migration_count: number;
  changes: BackupsSchemaChange[];
  up_sql: string;
  down_sql: string;
  has_destructive_changes: boolean;
  summary: string;
  backup_a: BackupsDiffBackupSummary;
  backup_b: BackupsDiffBackupSummary;
}

export type BackupsDeleteBackupResponse = void;

export interface BackupsScheduleRequest {
  cron: string;
  label_template?: string;
  format?: BackupsFormat;
  schema_only?: boolean;
}

export interface BackupsScheduleSummaryResponse {
  id: string;
  connection_id: string;
  cron: string;
  next_run: string | null;
  enabled: boolean;
}

export interface BackupsScheduleResponse {
  id: string;
  cron: string;
  label_template: string;
  format: BackupsFormat;
  schema_only: boolean;
  enabled: boolean;
  next_run: string | null;
  last_run: string | null;
  last_backup_id: string | null;
}

export type BackupsDeleteScheduleResponse = void;

// ─── Backups: create preflight admission payload (POST /{connection_id} 409) ──
// Doc § Backup Admission Payload. Only the fields relevant to the refusal are
// populated: physical gate sets estimated_size_bytes + max_object_size_bytes;
// policy gate sets current_usage_bytes + limit_bytes + suggested_deletions +
// recovery_window_after. Never auto-accept suggestions on the user's behalf.
export interface BackupsSuggestedDeletion {
  backup_id: string;
  label: string;
  size_bytes: number;
  created_at: string;
}

export interface BackupsRecoveryWindowAfter {
  oldest: string;
  newest: string;
}

export interface BackupsAdmissionPayload {
  message: string;
  estimated_size_bytes?: number;
  max_object_size_bytes?: number;
  current_usage_bytes?: number;
  limit_bytes?: number;
  suggested_deletions?: BackupsSuggestedDeletion[];
  recovery_window_after?: BackupsRecoveryWindowAfter;
}

// ─── Backups: restore proposal (POST /{connection_id}/{backup_id}/restore-proposal) ──
// Read-only preflight. Forward schema_delta.fingerprint_sha256 verbatim as the
// proposal_fingerprint on session creation — never recompute it client-side.
export type BackupsRestoreProposalActionName =
  "handpick" | "diff_and_reconcile" | "rewind_then_restore";

export type BackupsRestoreProposalActionStatus =
  "ready" | "requires_reconciliation" | "blocked" | "blocked_by_plan";

export type BackupsSchemaDeltaSeverity = "safe" | "lossy" | "destructive";

export type BackupsSchemaDeltaOperation =
  | "add_column"
  | "drop_column"
  | "change_type"
  | "add_table"
  | "drop_table"
  | "add_constraint"
  | "drop_constraint";

export interface BackupsSchemaDeltaOperationEntry {
  op: BackupsSchemaDeltaOperation;
  table: string;
  // Shape varies per op (e.g. { column: { name, data_type?, nullable?, default? } }).
  // preview_sql is human-readable only — some ops render as a comment, not runnable SQL.
  target: Record<string, unknown>;
  severity: BackupsSchemaDeltaSeverity;
  reversible: boolean;
  preview_sql: string;
  // Non-empty entries require a matching key in the reconciliation body on start.
  requires_input: string[];
}

export interface BackupsSchemaDeltaSummary {
  added_tables: string[];
  dropped_tables: string[];
  changed_tables: string[];
  unchanged_tables: string[];
  table_fingerprints: Record<string, { backup: string; live: string }>;
}

export interface BackupsSchemaDelta {
  version: number;
  fingerprint_sha256: string;
  summary: BackupsSchemaDeltaSummary;
  operations: BackupsSchemaDeltaOperationEntry[];
}

export interface BackupsRestoreProposalAction {
  action: BackupsRestoreProposalActionName;
  status: BackupsRestoreProposalActionStatus;
  reason: string | null;
  code: string | null;
  // Always null on rewind_then_restore (severity does not apply to rewind).
  max_severity: BackupsSchemaDeltaSeverity | null;
}

export interface BackupsRestoreProposalResponse {
  schema_delta: BackupsSchemaDelta;
  // Always exactly [handpick, diff_and_reconcile, rewind_then_restore], in order.
  actions: BackupsRestoreProposalAction[];
}

// ─── Backups: restore sessions (durable FSM, no GET-by-id — track state from ──
// the response of the last mutating call against a restore_session_id) ─────────

export type BackupsRestoreSessionStrategy =
  "handpick" | "diff_and_reconcile" | "rewind_then_restore";

export type BackupsRestoreSessionState =
  | "proposed"
  | "preflighted"
  | "snapshot_staged"
  | "snapshot_downloaded"
  | "applying"
  | "applied"
  | "needs_decision"
  | "committed"
  | "aborted"
  | "aborted_snapshot_expired"
  | "recovery_required";

export interface BackupsCreateRestoreSessionRequest {
  strategy: BackupsRestoreSessionStrategy;
  // Must equal the live schema_delta.fingerprint_sha256 from restore-proposal.
  proposal_fingerprint: string;
  // Generate client-side once per restore attempt (e.g. a UUID); reuse the same
  // value on retry after a network failure for idempotent return (still 201).
  idempotency_key: string;
}

// requires_input value → bucket: default_value → defaults; cast_expression →
// casts; every other delta value currently resolves into renames. Keys are
// "{table}.{column_or_target_name}".
export interface BackupsSessionReconciliation {
  defaults?: Record<string, string>;
  casts?: Record<string, string>;
  renames?: Record<string, string>;
}

export interface BackupsRestoreSessionChoices {
  selected_tables?: string[];
  reconciliation?: BackupsSessionReconciliation;
  per_row_overrides?: BackupsPerRowOverrides;
}

export interface BackupsRestoreSessionResponse {
  id: string;
  source_backup_id: string;
  strategy: BackupsRestoreSessionStrategy;
  state: BackupsRestoreSessionState;
  proposal_fingerprint: string;
  // Empty until POST .../start persists the caller's choices.
  choices: BackupsRestoreSessionChoices;
  failure_code: string | null;
  failure_detail: string | null;
  created_at: string;
  updated_at: string;
  // Set only once the session reaches a terminal state.
  completed_at: string | null;
}

// Shared polling envelope for preflight and start (both 202). Poll
// GET /restore/{job_id}/status every 3-5s; job state has a 1-hour Redis TTL.
export interface BackupsRestoreSessionJobResponse {
  job_id: string;
}

export interface BackupsStartRestoreSessionRequest {
  // Required for every strategy, including rewind_then_restore.
  conflict_strategy: BackupsRestoreStrategy;
  // Only meaningful with conflict_strategy "review".
  per_row_overrides?: BackupsPerRowOverrides | null;
  // handpick only: required and non-empty; rejected on any other strategy.
  selected_tables?: string[];
  // Required whenever the proposal has an operation with non-empty
  // requires_input. Ignored for rewind_then_restore.
  reconciliation?: BackupsSessionReconciliation;
}

export interface BackupsAcknowledgeRestoreSnapshotRequest {
  // SHA-256 computed over the downloaded snapshot bytes (proof-of-download:
  // the server compares against what it uploaded; the checksum is never
  // exposed by the API, so it cannot be fetched — it must be computed).
  sha256: string;
  size_bytes: number;
  downloaded_at: string;
}

// ─── Backups: rewind simulation (POST /restore-sessions/{id}/simulate-rewind) ──
// Pure schema-projection simulation, read-only, no session state transition.
// A 500 here means the compensating plan itself is invalid — fall back to
// diff_and_reconcile or handpick rather than retrying.
export type BackupsRewindDataLossRisk = "none" | "lossy";

export interface BackupsRewindDataLossEstimate {
  risk: BackupsRewindDataLossRisk;
  snapshot_required_hops: number;
  // Always null today — row-level estimation is not implemented.
  estimated_rows_at_risk: null;
  reason: string | null;
}

export interface BackupsSimulateRewindResponse {
  // Diffs the target backup's schema against the simulated post-rewind schema.
  schema_delta: BackupsSchemaDelta;
  rewind_hops: number;
  data_loss_estimate: BackupsRewindDataLossEstimate;
  projection_complete: boolean;
  reason_codes: string[];
}

// ─── Backups: import (POST /import, multipart, ≤ 5 MiB .calyph) ───────────────

export interface BackupsImportBackupParams {
  // The connection the imported backup is attributed to (form field, UUID).
  connection_id: string;
  // Raw .calyph bytes, exactly as downloaded (file upload).
  file: Blob;
}

export interface BackupsImportBackupResponse {
  backup_id: string;
}

// ─── Backups: workspace storage configuration / BYO-S3 ───────────────────────
// Each backup pins its storage location at creation (BackupRecord.storage_id)
// and never re-derives it. Quota, retention, and egress limits apply only to
// the Calyphant-managed pool; the external pool is capped only by the
// workspace's self-imposed storage_limit_bytes.

export type BackupsStorageProvider = "aws" | "r2" | "b2" | "minio" | "wasabi" | "self_hosted";

export interface BackupsStorageCapabilities {
  checksum_mode: string;
  multipart_supported: boolean;
  non_uniform_middle_parts_supported: boolean;
  multipart_min_part_bytes: number;
  max_parts: number;
  // Measured ceiling from the on-save probe — not a per-provider constant.
  // presigned_downloads_supported=false tells the frontend that downloads for
  // this target stream through the backend (see downloadBackupBytes).
  max_object_size_bytes: number;
  presigned_downloads_supported: boolean;
  download_must_proxy_through_backend: boolean;
}

export interface BackupsStorageConfig {
  id: string;
  provider: BackupsStorageProvider;
  region: string | null;
  endpoint: string | null;
  bucket: string;
  force_path_style: boolean;
  verify_ssl: boolean;
  // True iff a storage row exists. Neither access_key_id nor secret_access_key
  // is ever returned on any route — including the initial PUT — only this flag.
  access_key_configured: boolean;
  capabilities: BackupsStorageCapabilities;
  validated_at: string;
  created_at: string;
  retired_at: string | null;
}

export interface BackupsGetStorageResponse {
  // True iff a current storage row is pointed at; false means new backups go
  // to the Calyphant-managed pool.
  enabled: boolean;
  current_storage: BackupsStorageConfig | null;
  storage_limit_bytes: number | null;
}

export interface BackupsPutStorageRequest {
  provider: BackupsStorageProvider;
  // Required for aws/b2/wasabi; required for r2 via account_id instead;
  // optional (defaults to "auto") for minio/self_hosted.
  region?: string | null;
  // Required for r2 only.
  account_id?: string | null;
  // Required for minio/self_hosted (http[s]://…); ignored otherwise.
  endpoint?: string | null;
  bucket: string;
  access_key_id: string;
  // Encrypted at rest. Never returned in any response.
  secret_access_key: string;
  force_path_style?: boolean | null;
  // Only settable to false for minio/self_hosted; false routes downloads
  // through the backend as a proxied stream.
  verify_ssl?: boolean;
}

export interface BackupsRotateStorageCredentialsRequest {
  access_key_id: string;
  secret_access_key: string;
}

export interface BackupsDisableStorageResponse {
  enabled: false;
}

export interface BackupsSetStorageLimitRequest {
  // Null clears the cap. Lowering below current usage is allowed —
  // being over the limit is a legal, non-destructive state.
  storage_limit_bytes: number | null;
}

export interface BackupsSetStorageLimitResponse {
  storage_limit_bytes: number | null;
  over_limit: boolean;
  // Present only when over_limit is true.
  message?: string;
  // Present when no BYO-S3 storage is configured ("No BYO-S3 storage is
  // configured...").
  warning?: string;
}

export interface BackupsStoragePoolSummary {
  backup_count: number;
  total_bytes: number;
  oldest: string | null;
  newest: string | null;
}

export interface BackupsStorageSummaryResponse {
  calyphant: BackupsStoragePoolSummary;
  external: BackupsStoragePoolSummary;
  storage_limit_bytes: number | null;
  over_limit: boolean;
}

// ─── Backups: health & restore drill ─────────────────────────────────────────
// The lite check proves present + correctly sized + header-authentic — never
// render a green badge from a lite outcome without its caveat. Only a
// full_drill row proves a backup restores. Drills are sql-format only in v1.

export type BackupsHealthCheckKind = "lite" | "full_drill";

// Lite success is `present_verified`; `healthy` is a legacy alias the backend
// maps to the same meaning at read time — accept both on the wire.
export type BackupsHealthCheckOutcome =
  | "present_verified"
  | "healthy"
  | "unreachable"
  | "size_mismatch"
  | "header_invalid"
  | "restore_succeeded"
  | "restore_failed";

export interface BackupsHealthCheck {
  kind: BackupsHealthCheckKind;
  outcome: BackupsHealthCheckOutcome;
  // lite: {missing_part, total_parts} | {recorded_size_bytes, actual_size_bytes} |
  // {reason}; full_drill: {return_code, stderr} | {error}.
  details: Record<string, unknown>;
  // Present and non-null only for lite.
  caveat: string | null;
  created_at: string;
}

export interface BackupsHealthResponse {
  // Newest-first, capped at 20 rows.
  checks: BackupsHealthCheck[];
  // True iff record.format == "sql".
  drill_supported: boolean;
  drill_reason: string | null;
  // Mirrors BackupRecord.unreachable_since. Set when the latest lite check was
  // unreachable/size_mismatch/header_invalid, cleared on present_verified —
  // badge a backup as unreachable without scanning checks[].
  unreachable_since: string | null;
}

export interface BackupsTriggerDrillResponse {
  status: string;
  backup_id: string;
}

// ─── Backups: legacy restore reconciliation gate ────────────────────────────
// POST /{connection_id}/{backup_id}/restore with format "calyph" refuses with
// 409 + this structured detail when the live schema differs from the sealed
// backup. The UI handoff is the RestoreSession flow (restore-proposal → …);
// detail.proposal's exact shape is not pinned by the doc, so it stays unknown.
export interface BackupsSchemaReconciliationRequiredDetail {
  code: "SCHEMA_RECONCILIATION_REQUIRED";
  message: string;
  proposal: unknown;
}

// ─── Backups: restore-session error codes (structured {code, message} detail) ─
// Branch on detail.code, not HTTP status alone. Codes below are the exact
// UPPER_SNAKE values from the doc; the classifier lowercases them.
export type BackupsRestoreSessionErrorCode =
  | "RESTORE_PROPOSAL_STALE"
  | "REWIND_ANCHOR_REQUIRED"
  | "ENTITLEMENT_EXCEEDED"
  | "IDEMPOTENCY_KEY_REUSED"
  | "RESTORE_SESSION_TRANSITION_INVALID"
  | "RESTORE_LOCK_CONTENTION"
  | "CONFLICT_STRATEGY_REQUIRED"
  | "TABLE_FILTER_NOT_ALLOWED"
  | "TABLE_SELECTION_REQUIRED"
  | "RECONCILIATION_INPUT_REQUIRED"
  | "INVALID_CAST_TYPE"
  | "PRE_REWIND_SNAPSHOT_REQUIRED"
  | "REWIND_SIMULATION_UNAVAILABLE"
  | "INTERNAL_ERROR";

export type BackupsFailureType =
  | "restore_proposal_stale"
  | "rewind_anchor_required"
  | "entitlement_exceeded"
  | "idempotency_key_reused"
  | "restore_session_transition_invalid"
  | "restore_lock_contention"
  | "conflict_strategy_required"
  | "table_filter_not_allowed"
  | "table_selection_required"
  | "reconciliation_input_required"
  | "invalid_cast_type"
  | "pre_rewind_snapshot_required"
  | "rewind_simulation_unavailable"
  | "schema_reconciliation_required"
  | "internal_error"
  | "storage_limit"
  | "tier_forbidden"
  | "concurrent_backup"
  | "admission_refused"
  | "not_found"
  | "rate_limited"
  | "storage_delete_failed"
  | "service_unavailable"
  | "bad_request"
  | "import_too_large"
  | "validation"
  | "unknown";

export type BackupsFailureStatus = 400 | 402 | 403 | 404 | 409 | 413 | 422 | 429 | 500 | 502 | 503;

// ─── Billing ─────────────────────────────────────────────────────────────────

export type BillingCurrency = "USD" | "NGN";
export type BillingProductType = "subscription" | "workspace_slot" | "ai_refill";
export type BillingProvider = "flutterwave";
export type BillingAvailabilityMode = "enabled" | "disabled" | "sales_only" | "maintenance";
export type BillingPurchaseIntentStatus =
  | "pending"
  | "checkout_created"
  | "checkout_failed"
  | "consumed"
  | "cancelled"
  | "expired"
  | "failed";
export type BillingPaymentStatus =
  "pending" | "successful" | "failed" | "refunded" | "partially_refunded" | "disputed";
export type BillingInvoiceStatus = "draft" | "open" | "paid" | "void" | "uncollectible";
export type BillingSubscriptionStatus =
  "active" | "past_due" | "grace_period" | "cancelled" | "expired" | "explorer";
export type BillingPaymentInstrumentType = "card" | "bank" | "wallet" | "provider_customer";
export type BillingFingerprintQuality = "strong" | "weak";
export type BillingInstrumentRiskStatus = "unreviewed" | "approved" | "blocked" | "requires_review";
export type BillingAiGrantType = "monthly_allocation" | "paid_refill" | "rollover";
export type BillingAiGrantStatus = "active" | "depleted" | "expired";
export type BillingAiUsageStatus = "settled" | "pending" | "failed";

export type BillingFailureType =
  | "validation"
  | "idempotency_key_required"
  | "idempotency_key_too_long"
  | "invalid_idempotency_key"
  | "idempotency_conflict"
  | "intent_not_reusable"
  | "checkout_intent_not_reusable"
  | "checkout_intent_consumed"
  | "checkout_in_progress"
  | "redirect_url_required"
  | "invalid_redirect_url"
  | "unsupported_product_type"
  | "unsupported_product"
  | "checkout_plan_unsupported"
  | "checkout_product_type_unsupported"
  | "product_unavailable"
  | "sales_contact_required"
  | "product_price_unavailable"
  | "workspace_required"
  | "workspace_id_required"
  | "payment_provider_timeout"
  | "payment_provider_unavailable"
  | "payment_provider_rejected"
  | "payment_instrument_access_denied"
  | "card_fingerprint_owner_conflict"
  | "card_fingerprint_payload_conflict"
  | "purchase_intent_not_found"
  | "payment_instrument_not_found"
  | "instrument_has_payment_history"
  | "instrument_in_use"
  | "payment_not_found"
  | "invoice_not_found"
  | "billing_account_not_found"
  | "billing_profile_incomplete"
  | "invoice_pdf_generation_failed"
  | "checkout_intent_not_found"
  | "checkout_authorization_mismatch"
  | "not_found"
  | "rate_limited"
  | "unknown";

export type BillingGetProductFailureType =
  "validation" | "PRODUCT_NOT_FOUND" | "not_found" | "rate_limited" | "unknown";

export type BillingSubscriptionChangeFailureType =
  | "validation"
  | "subscription_not_found"
  | "cancelled_subscription"
  | "target_plan_code_required"
  | "downgrade_plan_unsupported"
  | "not_a_downgrade"
  | "downgrade_in_progress"
  | "upgrade_plan_unsupported"
  | "upgrade_in_progress"
  | "not_found"
  | "rate_limited"
  | "unknown";

export interface BillingStructuredErrorDetail {
  code: BillingErrorCode | string;
  message: string;
  field?: string | null;
  meta: Record<string, unknown>;
}

export type BillingErrorCode =
  | "idempotency_key_required"
  | "idempotency_key_too_long"
  | "invalid_idempotency_key"
  | "idempotency_conflict"
  | "intent_not_reusable"
  | "checkout_intent_not_reusable"
  | "checkout_intent_consumed"
  | "checkout_in_progress"
  | "redirect_url_required"
  | "invalid_redirect_url"
  | "unsupported_product_type"
  | "unsupported_product"
  | "checkout_plan_unsupported"
  | "checkout_product_type_unsupported"
  | "product_unavailable"
  | "sales_contact_required"
  | "product_price_unavailable"
  | "workspace_required"
  | "workspace_id_required"
  | "payment_provider_timeout"
  | "payment_provider_unavailable"
  | "payment_provider_rejected"
  | "payment_instrument_access_denied"
  | "card_fingerprint_owner_conflict"
  | "card_fingerprint_payload_conflict"
  | "not_found"
  | "PRODUCT_NOT_FOUND"
  | "purchase_intent_not_found"
  | "payment_instrument_not_found"
  | "instrument_has_payment_history"
  | "instrument_in_use"
  | "payment_not_found"
  | "invoice_not_found"
  | "billing_account_not_found"
  | "billing_profile_incomplete"
  | "invoice_pdf_generation_failed"
  | "checkout_intent_not_found"
  | "checkout_authorization_mismatch"
  | "subscription_not_found"
  | "cancelled_subscription"
  | "target_plan_code_required"
  | "downgrade_plan_unsupported"
  | "not_a_downgrade"
  | "downgrade_in_progress"
  | "upgrade_plan_unsupported"
  | "upgrade_in_progress"
  | "balance_calculation_invariant_violated"
  | "ai_usage_fetch_failed";

export interface BillingPrice {
  amount_minor: number;
  amount: string;
  amount_display: string;
}

export interface BillingProductAvailability {
  mode: BillingAvailabilityMode;
  checkout_supported: boolean;
  requires_sales: boolean;
}

export interface BillingProduct {
  product_type: BillingProductType;
  product_code: string;
  description: string;
  prices: Partial<Record<BillingCurrency, BillingPrice>>;
  limits: Record<string, number>;
  features: string[];
  eligibility: Record<string, boolean>;
  provider_support: BillingProvider[];
  availability?: BillingProductAvailability;
  checkout_supported: boolean;
  catalog_version?: string;
}

export interface BillingPlan {
  tier: string;
  plan_code: string;
  prices: Partial<Record<BillingCurrency, number>>;
  limits: Record<string, number>;
  features: string[];
  checkout_supported: boolean;
}

export interface BillingCardFields {
  card_number: string;
  expiry_month: string;
  expiry_year: string;
  cvv: string;
}

export type BillingChargeStatus = "succeeded" | "pending" | "failed" | "voided";

export type BillingPendingAuthorization = "pin" | "otp" | "avs";

export interface BillingCheckoutRequest {
  product_type: "subscription";
  product_code: "team" | "business";
  currency: BillingCurrency;
  redirect_url: string;
  workspace_id: string;
  idempotency_key: string;
  card: BillingCardFields;
}

export interface BillingCheckoutResponse {
  status: BillingChargeStatus;
  payment_link: string | null;
  pending_authorization: BillingPendingAuthorization | null;
  tx_ref: string;
  purchase_intent_id: string;
  checkout_intent_id: string;
  amount_minor: number;
  amount: string;
  amount_decimal: string;
  amount_display: string;
  currency: BillingCurrency;
  product_type: BillingProductType;
  product_code: string;
  expires_at: string | null;
}

export interface BillingPurchaseIntentRequest {
  product_type: BillingProductType;
  product_code: string;
  currency: BillingCurrency;
  workspace_id?: string | null;
  idempotency_key: string;
}

export interface BillingPurchaseIntent {
  id: string;
  workspace_id?: string | null;
  product_type: BillingProductType;
  product_code: string;
  expected_amount_minor: number;
  currency: BillingCurrency;
  status: BillingPurchaseIntentStatus;
  idempotency_key?: string;
  paid_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface BillingPaymentInstrumentMeta {
  provider_payment_method_id?: string;
  provider_session_id?: string;
  provider_event_id?: string;
}

export interface BillingPaymentInstrumentRequest {
  idempotency_key: string;
  provider?: BillingProvider;
  provider_card_fingerprint?: string | null;
  provider_session_id?: string | null;
  fingerprint_quality?: BillingFingerprintQuality | null;
  instrument_type?: BillingPaymentInstrumentType | null;
  brand?: string | null;
  issuer?: string | null;
  country?: string | null;
  first6_hash?: string | null;
  last4?: string | null;
  exp_month?: number | null;
  exp_year?: number | null;
  meta?: BillingPaymentInstrumentMeta;
}

export interface BillingPaymentInstrument {
  id: string;
  provider: BillingProvider | string;
  fingerprint_quality: BillingFingerprintQuality | null;
  instrument_type: BillingPaymentInstrumentType | null;
  brand: string | null;
  issuer: string | null;
  country: string | null;
  last4: string | null;
  exp_month: number | null;
  exp_year: number | null;
  risk_status: BillingInstrumentRiskStatus;
  created_at: string;
  meta: BillingPaymentInstrumentMeta;
}

export interface BillingPayment {
  id: string;
  purchase_intent_id: string | null;
  checkout_intent_id: string | null;
  invoice_id: string | null;
  provider: BillingProvider | string;
  provider_transaction_id: string | null;
  amount_minor: number;
  currency: BillingCurrency;
  status: BillingPaymentStatus;
  paid_at: string | null;
  created_at: string;
  meta: Record<string, unknown>;
}

export interface BillingInvoice {
  id: string;
  invoice_number: string;
  billing_account_id: string | null;
  workspace_id: string | null;
  subtotal_minor: number;
  tax_minor: number;
  amount_minor: number;
  amount_due_minor: number;
  amount_paid_minor: number;
  currency: BillingCurrency;
  status: BillingInvoiceStatus;
  issued_at: string | null;
  due_at: string | null;
  paid_at: string | null;
  created_at: string;
  pdf_url: string | null;
  product_type: BillingInvoiceProductType | null;
  plan_code: string | null;
}

export type BillingInvoiceProductType = "subscription" | "workspace_slot" | "ai_refill";

export interface BillingInvoicePdfResponse {
  pdf_url: string | null;
  status: BillingInvoicePdfStatus;
  invoice_pdf_id: string | null;
}

export type BillingInvoicePdfStatus = "pending" | "ready" | "failed";

export type BillingAccountStatus = "active" | "disabled" | "archived";

export interface BillingAccount {
  id: string;
  workspace_id: string | null;
  owner_user_id: string | null;
  billing_email: string | null;
  status: BillingAccountStatus;
  legal_name: string | null;
  tax_id: string | null;
  vat_number: string | null;
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  country: string | null;
  created_at: string;
  updated_at: string;
}

export interface BillingAccountPatchRequest {
  billing_email?: string;
  legal_name?: string;
  tax_id?: string;
  vat_number?: string;
  address_line1?: string;
  address_line2?: string;
  city?: string;
  state?: string;
  postal_code?: string;
  country?: string;
}

export interface BillingCheckoutAuthorizeRequest {
  kind: BillingPendingAuthorization;
  pin?: string;
  otp_code?: string;
  avs_address?: BillingAvsAddress;
}

export interface BillingAvsAddress {
  line1: string;
  line2?: string;
  city: string;
  state: string;
  country: string;
  postal_code: string;
}

export interface BillingSubscription {
  id: string | null;
  plan_code: string | null;
  status: BillingSubscriptionStatus | null;
  current_period_start: string | null;
  current_period_end: string | null;
  grace_period_started_at: string | null;
  grace_period_ends_at: string | null;
  pending_plan_code: string | null;
  cancel_at_period_end: boolean | null;
  cancelled_at: string | null;
  tier?: string | null;
}

export interface BillingCancelSubscriptionRequest {
  immediate?: boolean;
  reason?: string;
}

export interface BillingResumeSubscriptionRequest {
  idempotency_key?: string;
}

export interface BillingPlanChangeRequest {
  target_plan_code: "team" | "business" | string;
  idempotency_key?: string;
  reason?: string;
}

export interface BillingWorkspaceSlots {
  workspace_slots_total: number;
  active_owned_workspace_count: number;
  workspace_slots_remaining: number;
  requires_onboarding: boolean;
}

export interface BillingWorkspaceSlotCheckoutRequest {
  currency: BillingCurrency;
  idempotency_key: string;
  redirect_url: string;
  card: BillingCardFields;
}

export interface BillingWorkspaceSlotLedgerEntry {
  id: string;
  user_id: string;
  delta: number;
  reason: string;
  purchase_intent_id: string | null;
  payment_id: string | null;
  created_at: string;
  meta: Record<string, unknown>;
}

export interface BillingAiCreditsBalance {
  workspace_id: string;
  monthly_remaining: number;
  paid_refill_remaining: number;
  rollover_remaining: number;
  total_remaining: number;
}

export interface BillingAiRefillCheckoutRequest {
  product_code: "ai_refill_1000" | "ai_refill_5000" | "ai_refill_10000";
  currency?: BillingCurrency;
  idempotency_key: string;
  redirect_url: string;
  card: BillingCardFields;
}

export interface BillingAiCreditGrant {
  id: string;
  workspace_id: string;
  grant_type: BillingAiGrantType;
  quantity_granted: number;
  quantity_remaining: number;
  status: BillingAiGrantStatus;
  expires_at: string | null;
  rollover_deadline_at: string | null;
  created_at: string;
  meta: Record<string, unknown>;
}

export interface BillingAiCreditGrantsResponse {
  items: BillingAiCreditGrant[];
  has_more: boolean;
}

export interface BillingAiCreditUsageEntry {
  id: string;
  workspace_id: string;
  actor_user_id: string | null;
  resource: "ai_credit";
  quantity: number;
  idempotency_key: string | null;
  occurred_at: string;
  source_domain: string;
  source_id: string | null;
  status: BillingAiUsageStatus;
  meta: Record<string, unknown>;
}

export interface BillingAiCreditUsageResponse {
  items: BillingAiCreditUsageEntry[];
  has_more: boolean;
}

// ─── Notifications ─────────────────────────────────────────────────────────

export type NotificationErrorCode = "HTTP_ERROR" | "VALIDATION_ERROR" | "INTERNAL_ERROR";

export interface NotificationValidationError {
  loc: Array<string | number>;
  msg: string;
  type: string;
  field: string;
  message: string;
}

export interface NotificationErrorEnvelope {
  error: string;
  code: NotificationErrorCode;
  detail: NotificationValidationError[] | string | Record<string, unknown> | null;
  request_id: string | null;
}

export interface NotificationListParams {
  unread_only?: boolean;
  include_deleted?: boolean;
  workspace_id?: string;
  kind?: NotificationKind;
  limit?: number;
  offset?: number;
}

export interface NotificationMarkAllReadParams {
  workspace_id?: string;
}

export interface NotificationMarkAllReadResponse {
  updated: number;
}

export interface NotificationEmptyTrashResponse {
  purged: number;
}

export type NotificationKind =
  | "user_verify_email"
  | "user_signup"
  | "password_reset"
  | "password_changed"
  | "email_change"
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
  | "billing_checkout_created"
  | "billing_checkout_expired"
  | "billing_payment_succeeded"
  | "billing_payment_failed"
  | "billing_invoice_created"
  | "billing_subscription_upgraded"
  | "billing_subscription_downgraded"
  | "billing_subscription_cancelled"
  | "billing_subscription_expired"
  | "billing_ai_refill_purchased"
  | "billing_workspace_slot_purchased"
  | "billing_webhook_failed"
  | "platform_update"
  | "admin_diagnostic_success"
  | "admin_diagnostic_failed"
  | "connection_baseline_ready"
  | "connection_baseline_automatic_failed"
  | "connection_baseline_retry_failed"
  | "connection_baseline_reonboard_started"
  | "connection_baseline_reonboard_succeeded"
  | "connection_baseline_reonboard_failed"
  | "connection_baseline_anchor_required"
  | (string & {});

export interface PlatformNotification {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string | null;
  action_url: string | null;
  read: boolean;
  is_pinned: boolean;
  created_at: string;
  deleted_at: string | null;
}

export interface NotificationUnreadCountResponse {
  unread: number;
}

export interface NotificationReadResponse {
  read: true;
}

export interface NotificationUnreadResponse {
  read: false;
}

export interface NotificationPinRequest {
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

export type NotificationHardDeleteResponse = void;

// ─── Monitoring ─────────────────────────────────────────────────────────────

export type MonitoringHealthStatus = "healthy" | "warning" | "critical" | "unknown";
export type MonitoringGaugeUnit = "percent" | "bytes" | "seconds";
export type MonitoringRecommendationImpact = "high" | "medium" | "low";

export interface MonitoringRestrictedEnvelope<T> {
  data: T | null;
  restricted: boolean;
  restriction_message?: string | null;
  required_role?: "pg_monitor" | string | null;
}

export interface MonitoringOverview {
  total_size: string;
  total_bytes: number;
  active_connections: number;
  total_connections: number;
  max_connections: number;
  tables: number;
  indexes: number;
  cache_hit_ratio: number;
  database_name: string;
  pg_version: string;
  monitoring_available: boolean;
  restricted_features: string[];
}

export interface MonitoringSchemaParams {
  schema_name?: string;
}

export interface MonitoringQueriesParams {
  min_ms?: number;
  limit?: number;
}

export interface MonitoringHistoryParams {
  hours?: number;
}

export interface MonitoringRecommendationParams {
  schema_name?: string;
  min_ms?: number;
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

export interface MonitoringQueryMetric {
  query: string;
  calls: number;
  avg_ms: number;
  total_ms: number;
  min_ms: number;
  max_ms: number;
  rows: number;
  shared_blks_hit: number;
  shared_blks_read: number;
  cache_hit_pct: number;
}

export interface MonitoringLockMetric {
  pid: number;
  mode: string;
  granted: boolean;
  locktype: string;
  table_name: string;
  query: string;
  state: string;
  duration: string;
  wait_event_type: string | null;
  wait_event: string | null;
}

export interface MonitoringConnectionsMetric {
  active: number;
  idle: number;
  idle_in_transaction: number;
  waiting_on_lock: number;
  total: number;
  max_connections: number;
}

export interface MonitoringCacheMetric {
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
  total_size: string;
  total_bytes: number;
  n_live_tup: number;
  n_dead_tup: number;
  bloat_ratio_pct: number;
  last_autovacuum: string | null;
  last_autoanalyze: string | null;
}

export interface MonitoringReplicationMetric {
  client_addr: string;
  application_name: string;
  state: string;
  sent_lsn: string;
  replay_lsn: string;
  replay_lag_seconds: number;
  write_lag_seconds: number;
  flush_lag_seconds: number;
}

export interface MonitoringXidMetric {
  datname: string;
  xid_age: number;
  xid_percent_used: number;
  xids_remaining: number;
}

export interface MonitoringVacuumMetric {
  schemaname: string;
  tablename: string;
  n_live_tup: number;
  n_dead_tup: number;
  dead_ratio_pct: number;
  last_vacuum: string | null;
  last_autovacuum: string | null;
  last_analyze: string | null;
  last_autoanalyze: string | null;
  vacuum_count: number;
  autovacuum_count: number;
  autoanalyze_count: number;
}

export interface MonitoringTransactionMetric {
  pid: number;
  usename: string;
  application_name: string;
  state: string;
  txn_duration_seconds: number;
  query_duration_seconds: number;
  query: string;
  wait_event_type: string | null;
  wait_event: string | null;
}

export interface MonitoringSeqScanMetric {
  schemaname: string;
  tablename: string;
  seq_scan: number;
  seq_tup_read: number;
  idx_scan: number;
  idx_tup_fetch: number;
  n_live_tup: number;
  seq_scan_ratio_pct: number;
}

export interface MonitoringCheckpointsMetric {
  checkpoints_timed: number;
  checkpoints_req: number;
  requested_checkpoint_pct: number;
  checkpoint_write_seconds: number;
  checkpoint_sync_seconds: number;
  buffers_checkpoint: number;
  buffers_clean: number;
  buffers_backend: number;
}

export interface MonitoringTempFilesMetric {
  temp_files: number;
  temp_size: string;
  temp_bytes: number;
  blk_read_time: number;
  blk_write_time: number;
  deadlocks: number;
  conflicts: number;
}

export interface MonitoringHealthGauge {
  label: string;
  value: number;
  unit: MonitoringGaugeUnit;
  status: MonitoringHealthStatus;
  display: string;
  threshold_warning: number | null;
  threshold_critical: number | null;
  range_min: number;
  range_max: number;
}

export interface MonitoringHealthFinding {
  metric: string;
  status: Exclude<MonitoringHealthStatus, "healthy" | "unknown">;
  title: string;
  detail: string;
  remediation: string;
  sql_hint?: string | null;
}

export interface MonitoringCategoryScore {
  category: "Storage" | "Performance" | "Connections" | "Maintenance" | "Replication";
  score: number;
  status: MonitoringHealthStatus;
  metric_count: number;
}

export interface MonitoringStatusCounts {
  healthy: number;
  warning: number;
  critical: number;
  unknown: number;
}

export interface MonitoringHealthReport {
  overall_status: MonitoringHealthStatus;
  score: number;
  gauges: MonitoringHealthGauge[];
  findings: MonitoringHealthFinding[];
  category_scores: MonitoringCategoryScore[];
  status_counts: MonitoringStatusCounts;
  collected_at: string;
  connection_id: string;
  pg_version: string;
}

export interface MonitoringSnapshot {
  id: string;
  overall_status: MonitoringHealthStatus;
  score: number;
  collected_at: string;
  finding_count: number;
}

export interface MonitoringTrendPoint {
  t: string;
  score: number;
  status: MonitoringHealthStatus;
}

export interface MonitoringHistory {
  connection_id: string;
  snapshots: MonitoringSnapshot[];
  trend: MonitoringTrendPoint[];
  hours: number;
  count: number;
  truncated: boolean;
}

export interface MonitoringRecommendation {
  title: string;
  reason: string;
  impact: MonitoringRecommendationImpact;
  sql: string;
  table: string;
  affected_queries: string[];
}

export interface MonitoringRecommendationsResponse {
  connection_id: string;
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

export type MonitoringApplyRecommendationResponse =
  MonitoringApplyRecommendationSuccess | MonitoringApplyRecommendationSyntaxFailure;

export interface MonitoringApplyRecommendationSuccess {
  migration_id: string;
  version: string;
  label: string;
  sql: string;
  syntax_valid: true;
  applied: boolean;
  apply_error: string | null;
  message: string;
}

export interface MonitoringApplyRecommendationSyntaxFailure {
  migration_id: string;
  applied: false;
  syntax_valid: false;
  error: string;
  version: string;
}

export type MonitoringErrorCode =
  | "HTTP_ERROR"
  | "INSUFFICIENT_PRIVILEGES"
  | "APPLY_LOCK_CONTENTION"
  | "RATE_LIMITED"
  | "VALIDATION_ERROR";

// ─── Query ────────────────────────────────────────────────────────────────

export type QueryRow = Record<string, unknown>;

export interface QueryExecuteRequest {
  sql: string;
  requested_limit?: number;
}

export interface QueryExecutionResult {
  columns: string[];
  rows: QueryRow[];
  row_count: number;
  truncated: boolean;
  duration_ms: number;
  error: string | null;
}

export interface QueryStreamRequest {
  sql: string;
  chunk_size?: number;
}

export interface QueryStreamMetaEvent {
  type: "meta";
  pid: number;
}

export interface QueryStreamChunkEvent {
  type: "chunk";
  chunk: number;
  columns: string[];
  rows: QueryRow[];
  count: number;
}

export interface QueryStreamDoneEvent {
  type: "done";
}

export interface QueryStreamErrorEvent {
  type: "error";
  error: string;
}

export type QueryStreamEvent =
  QueryStreamMetaEvent | QueryStreamChunkEvent | QueryStreamDoneEvent | QueryStreamErrorEvent;

export type QueryStreamResult =
  { ok: true; stream: AsyncIterable<QueryStreamEvent>; meta: ResponseMeta } | ApiFailure;

export interface QueryCancelRequest {
  pid: number;
}

export interface QueryCancelResponse {
  cancelled: boolean;
  pid: number;
  message: string;
}

export interface QueryExplainRequest {
  sql: string;
  analyze?: boolean;
  buffers?: boolean;
}

export type QueryExplainPlan = Record<string, unknown>;

export interface QueryExplainResponse {
  plan: QueryExplainPlan[] | null;
  text_plan: string | null;
  analyzed: boolean;
}

export type ExplainSqlResponse = QueryExplainResponse;

export interface QueryExplainAiRequest {
  sql: string;
  use_thinking_model?: boolean;
}

export interface QueryExplainAiResponse {
  model: string;
  payload: Record<string, unknown>;
  explanation: string;
}

export type ExplainAiSqlResponse = QueryExplainAiResponse;

export interface QueryDescribeRequest {
  sql: string;
}

export type QueryColumnKind = "numeric" | "temporal" | "categorical";

export interface QueryColumnDescription {
  name: string;
  pg_type: string;
  kind: QueryColumnKind;
  nullable: boolean;
}

export interface QueryDescribeResponse {
  columns: QueryColumnDescription[];
  error?: string | null;
}

export interface QueryHistoryParams {
  limit?: number;
  offset?: number;
}

export interface QueryHistoryItem {
  id: string;
  sql: string;
  duration_ms: number | null;
  row_count: number | null;
  error: string | null;
  workspace_id: string;
  executed_at: string;
}

export interface QueryHistoryResponse {
  history: QueryHistoryItem[];
}

export interface SavedQuery {
  id: string;
  name: string;
  description: string | null;
  sql: string;
  tags: string[];
  is_public: boolean;
  workspace_id: string;
  created_at: string;
}

export interface QuerySavedResponse {
  saved: SavedQuery[];
}

export interface QuerySaveRequest {
  name: string;
  sql: string;
  description?: string;
  tags?: string[];
  is_public?: boolean;
}

export interface QuerySaveResponse {
  id: string;
  name: string;
  workspace_id: string;
}

export interface QueryExplainEligibility {
  isDmlExplainable: boolean;
  reason?: string;
}

export type QueryFailureType =
  | "unauthorized"
  | "workspace_required"
  | "forbidden"
  | "not_found"
  | "bad_request"
  | "validation"
  | "service_unavailable"
  | "unknown";

// ─── Admin ────────────────────────────────────────────────────────────────

export type AdminTier = "explorer" | "team" | "business" | "enterprise";
export type AdminDiagnosticStatus = "success" | "warning" | "info" | "error";
export type AdminDiagnosticCheckId =
  "database_connectivity" | "redis_connectivity" | "pg_dump_runtime";

export interface AdminUserListParams {
  search?: string;
  is_active?: boolean;
  limit?: number;
  offset?: number;
}

export interface AdminUserSummary {
  id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  is_verified: boolean;
  is_superadmin: boolean;
  created_at: string;
}

export interface AdminUsersResponse {
  users: AdminUserSummary[];
  total: number;
  limit: number;
  offset: number;
}

export interface AdminUserWorkspaceMembership {
  workspace_id: string;
  name: string;
  role: string;
  billing_tier: AdminTier;
}

export interface AdminUser extends AdminUserSummary {
  preferences: Record<string, unknown>;
  workspace_memberships: AdminUserWorkspaceMembership[];
}

export interface AdminToggleBanRequest {
  ban: boolean;
}
export interface AdminToggleBanResponse {
  banned: boolean;
}
export interface AdminVerifyUserResponse {
  verified: true;
}
export interface AdminDeleteUserRequest {
  confirm_email: string;
}
export interface AdminDeleteUserResponse {
  deleted: true;
  user_id: string;
}

export interface AdminApiKey {
  id: string;
  name: string;
  preview: string;
  workspace_id: string;
  is_active: boolean;
  last_used_at: string | null;
  expires_at: string | null;
  created_at: string;
}

export interface AdminApiKeysResponse {
  api_keys: AdminApiKey[];
}
export interface AdminImpersonateUserResponse {
  token: string;
  user_id: string;
  expires_at: string;
}

export interface AdminExportUserProfile {
  id: string;
  email: string;
  full_name: string;
  created_at: string;
  is_verified: boolean;
}

export interface AdminExportUserWorkspace {
  id: string;
  name?: string;
  role: string;
  tier?: AdminTier;
}

export interface AdminExportConnection {
  id: string;
  name: string;
  type: string;
  workspace_id?: string;
}
export interface AdminExportAuditLog {
  action: string;
  user_id?: string | null;
  resource_type: string;
  resource_id?: string | null;
  workspace_id?: string | null;
  created_at: string;
}

export interface AdminExportUserResponse {
  user: AdminExportUserProfile;
  workspaces: AdminExportUserWorkspace[];
  connections: AdminExportConnection[];
  audit_logs: AdminExportAuditLog[];
  audit_logs_truncated: boolean;
}

export interface AdminTempUser {
  id: string;
  email: string;
  full_name: string;
  fake_tier: AdminTier;
  expires_at: string | null;
  is_active: boolean;
}

export interface AdminTempUsersResponse {
  temp_users: AdminTempUser[];
}
export interface AdminTempUserCreateRequest {
  fake_tier: AdminTier;
  expires_in_days: number;
  email?: string;
  full_name?: string;
}
export interface AdminTempUserCreateResponse {
  user_id: string;
  email: string;
  workspace_id: string;
  fake_tier: AdminTier;
  expires_at: string;
  is_temporary: true;
}

export interface AdminWorkspace {
  id: string;
  name: string;
  is_active: boolean;
  tier: AdminTier;
  created_at: string;
}
export interface AdminDeleteWorkspaceRequest {
  confirm_name: string;
}
export interface AdminDeleteWorkspaceResponse {
  deleted: true;
  workspace_id: string;
}
export interface AdminTransferWorkspaceRequest {
  new_owner_id: string;
}
export interface AdminTransferWorkspaceResponse {
  workspace_id: string;
  new_owner_id: string;
  new_owner_email: string;
}
export interface AdminExportWorkspaceResponse {
  workspace: Pick<AdminWorkspace, "id" | "name" | "tier" | "created_at">;
  connections: Array<Pick<AdminExportConnection, "id" | "name" | "type">>;
  audit_logs: AdminExportAuditLog[];
  audit_logs_truncated: boolean;
}

export interface AdminAiCreditBalance {
  workspace_id: string;
  monthly_remaining: number;
  paid_refill_remaining: number;
  rollover_remaining: number;
  admin_grant_remaining: number;
  total_remaining: number;
}
export interface AdminAiCreditGrantRequest {
  quantity: number;
  reason: string;
}
export interface AdminAiCreditGrantResponse {
  grant_id: string;
  quantity_granted: number;
  expires_at: string | null;
}
export interface AdminAiCreditDeductRequest {
  quantity: number;
  reason: string;
}
export interface AdminAiCreditDeductResponse {
  grant_id: string;
  quantity_deducted: number;
  new_balance: number;
}

export interface AdminSubscription {
  id: string;
  workspace_id: string;
  status: string;
  plan_code: string;
  current_period_start: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
}
export interface AdminSubscriptionCancelRequest {
  reason: string;
}

export interface AdminConnection {
  id: string;
  name: string;
  type: string;
  is_active: boolean;
  workspace_id: string;
  created_by_user_id: string | null;
  created_at: string | null;
}
export interface AdminDeleteConnectionRequest {
  confirm_name: string;
}
export interface AdminDeleteConnectionResponse {
  deleted: true;
  connection_id: string;
}
export interface AdminUnlockConnectionResponse {
  connection_id: string;
  unlocked: true;
}

export interface AdminMigration {
  id: string;
  connection_id: string;
  name: string;
  status: string;
  applied: boolean;
  rolled_back: boolean;
  applied_at: string | null;
  created_at: string;
}
export interface AdminMigrationRollbackRequest {
  reason: string;
}
export interface AdminMigrationRollbackResponse {
  migration_id: string;
  rolled_back: true;
  rolled_back_at: string;
}
export interface AdminMigrationForceApplyRequest {
  reason: string;
}
export interface AdminForceApplyMigrationResponse {
  migration_id: string;
  force_applied: true;
}

export interface AdminInvoice {
  id: string;
  workspace_id: string | null;
  invoice_number: string;
  amount_cents: number;
  currency: string;
  status: string;
  created_at: string;
  paid_at?: string | null;
}
export interface AdminInvoicesResponse {
  invoices: AdminInvoice[];
}
export interface AdminPayment {
  id: string;
  workspace_id: string | null;
  invoice_id?: string | null;
  amount_cents: number;
  currency: string;
  status: string;
  provider: string;
  created_at: string;
}
export interface AdminPaymentsResponse {
  payments: AdminPayment[];
}
export interface AdminPaymentRefundRequest {
  reason: string;
}
export interface AdminPaymentRefundResponse {
  refunded: true;
  payment_id: string;
  amount_cents: number;
  reason: string;
  provider_refund_id: string;
  provider_refund_status: string;
}

export interface AdminAuditParams {
  filter_user_id?: string;
  action?: string;
  limit?: number;
  offset?: number;
  exclude_temporary_users?: boolean;
  only_temporary_users?: boolean;
}
export interface AdminAuditLog {
  id: string;
  user_id: string | null;
  workspace_id: string | null;
  action: string;
  resource_type: string;
  resource_id: string;
  diff: Record<string, unknown>;
  ip_address: string | null;
  created_at: string;
}
export interface AdminAuditResponse {
  logs: AdminAuditLog[];
}
export interface AdminStatsResponse {
  users: { total: number; new_last_30_days: number };
  workspaces: { total: number; by_tier: Record<AdminTier, number> };
  connections: number;
  backups: number;
  migrations_applied: number;
}

export interface AdminDiagnosticsCheck {
  check_id: AdminDiagnosticCheckId;
  status: AdminDiagnosticStatus;
  message: string;
  duration_ms: number;
  details: Record<string, unknown>;
}
export interface AdminDiagnosticsOverview {
  overall_status: AdminDiagnosticStatus;
  generated_at: string;
  checks: AdminDiagnosticsCheck[];
}

export interface AdminFeatureFlagRequest {
  flag_name: string;
  user_id: string;
  enabled: boolean;
  ttl_days?: number;
}
export interface AdminFeatureFlagResponse {
  set: true;
  flag: string;
  user_id: string;
  enabled: boolean;
}
export interface AdminRemoveFeatureFlagResponse {
  removed: boolean;
}
export interface AdminSystemFlag {
  flag: string;
  enabled: boolean;
  set: boolean;
  scope: "system";
}
export interface AdminSetSystemFlagRequest {
  flag_name: string;
  enabled: boolean;
}
export interface AdminSetSystemFlagResponse {
  flag: string;
  enabled: boolean;
  scope: "system";
}
export interface AdminListSystemFlagsRequest {
  flag_names: string[];
}
export interface AdminSystemFlagValue {
  flag: string;
  enabled: boolean;
}

export interface AdminRateLimitOverrideRequest {
  endpoint_pattern: string;
  override_limit: number;
  override_window: number;
  ttl_seconds?: number;
}
export interface AdminRateLimitOverrideResponse {
  user_id: string;
  endpoint: string;
  limit: number;
  window: number;
  ttl_seconds: number;
}
export interface AdminRemoveRateLimitOverrideResponse {
  removed: true;
}

export interface AdminBulkError {
  user_id: string;
  error: string;
}
export interface AdminBulkBanRequest {
  user_ids: string[];
}
export interface AdminBulkBanResponse {
  banned_count: number;
  banned: string[];
  errors: AdminBulkError[];
}
export interface AdminSystemSetting {
  key: string;
  value: string;
}
export interface AdminSystemSettingSetRequest {
  value: string;
}
export interface AdminSystemSettingSetResponse {
  key: string;
  set: true;
}
export interface AdminRecalculateExtensionsRequest {
  force_refresh_external?: boolean;
}
export interface AdminRecalculateExtensionsResponse {
  ok: true;
  seeded_now: number;
  total_entries: number;
  refreshed: number;
  refresh_capped_at: number | null;
  force_refresh_external: boolean;
}

// ─── Tables ───────────────────────────────────────────────────────────────

export type TableCellValue = string | number | boolean | null | Record<string, unknown> | unknown[];
export type TableRow = Record<string, TableCellValue>;

export interface TableListParams {
  schema_name?: string;
}
export interface TableSummary {
  table_name: string;
  table_type: string;
  size: string;
  row_estimate: number;
  column_count: number;
}
export interface TableListResponse {
  tables: TableSummary[];
}

export type TableFilterOperator =
  "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "like" | "ilike" | "is_null" | "is_not_null" | "in";
export interface TableFilter {
  column: string;
  operator: TableFilterOperator;
  value?: TableCellValue | TableCellValue[];
}
export interface TableSort {
  column: string;
  direction: "asc" | "desc";
}
export interface TableQueryRowsRequest {
  filters?: TableFilter[];
  sort?: TableSort[];
  limit?: number;
  offset?: number;
  columns?: string[] | null;
}
export interface TableQueryRowsResponse {
  rows: TableRow[];
  total: number;
  columns: string[];
  limit: number;
  offset: number;
}
export interface TableStreamParams {
  schema_name?: string;
}
export type TableStreamEvent =
  { chunk: number; rows: TableRow[]; count: number } | { done: true } | { error: string };

export type TableStreamResult =
  { ok: true; stream: AsyncIterable<TableStreamEvent>; meta: ResponseMeta } | ApiFailure;

export interface TableEpochRef {
  schema_name: string;
  table_name: string;
  object_type: string;
  object_name: string;
  epoch: number;
}
export interface TableEpochGuard {
  base_schema_epoch?: number;
  base_table_epoch?: number;
  base_object_epochs?: TableEpochRef[];
}
export interface TableInsertRowRequest extends TableEpochGuard {
  data: TableRow;
}
export interface TableUpdateRowRequest extends TableEpochGuard {
  data: TableRow;
  row_version?: TableRow | null;
}
export interface TableRowOperationParams {
  schema_name?: string;
  pk_column?: string;
}
export interface TableRowDeleteParams extends TableRowOperationParams {
  confirmed?: boolean;
  cascade?: boolean;
}
export type TableRowDeleteResponse =
  | { confirmed: false; row: TableRow; message: string }
  | { confirmed: true; deleted: true; row: TableRow };

export interface TableBulkDeleteRequest {
  pk_column: string;
  pk_values: TableCellValue[];
  confirmed?: boolean;
  cascade?: boolean;
}
export type TableBulkDeleteResponse =
  | { confirmed: false; would_delete: number; sample_pks: TableCellValue[]; message: string }
  | { confirmed: true; deleted: number };
export interface TableBulkUpdateRequest extends Pick<TableEpochGuard, "base_schema_epoch"> {
  pk_column: string;
  rows: TableRow[];
  confirmed?: boolean;
}
export type TableBulkUpdatePreviewStatus = "would_update" | "not_found" | "locked" | "stale";
export interface TableBulkUpdateChange {
  from: TableCellValue;
  to: TableCellValue;
}
export interface TableRowLockHolder {
  user_id: string;
  user_email: string;
  claimed_at: string;
}
export interface TableStaleConflict {
  column: string;
  expected: TableCellValue;
  actual: TableCellValue;
}
export interface TableBulkUpdatePreviewItem {
  pk: TableCellValue;
  status: TableBulkUpdatePreviewStatus;
  current?: TableRow;
  proposed?: TableRow;
  changes?: Record<string, TableBulkUpdateChange>;
  lock_holder?: TableRowLockHolder | null;
  stale_conflicts?: TableStaleConflict[];
}
export interface TableBulkUpdatePreviewResponse {
  confirmed: false;
  preview: TableBulkUpdatePreviewItem[];
  summary: Record<TableBulkUpdatePreviewStatus, number>;
}
export interface TableBulkUpdateExecutedResponse {
  updated: number;
  results: Array<{ pk: TableCellValue; status: "updated" }>;
}
export type TableBulkUpdateResponse =
  TableBulkUpdatePreviewResponse | TableBulkUpdateExecutedResponse;

export interface TableUndoRowResponse {
  undone: true;
  pk_column: string;
  pk_value: string;
  table: string;
  schema: string;
  restored_row: TableRow;
}
export interface TablePkResponse {
  pk_column: string | null;
  columns: string[];
  schema_epoch: number;
  object_schema_epochs: TableEpochRef[];
  schema_epochs: Record<string, number>;
  pending_schema_changes: TableSchemaChangeSummary[];
}
export interface TableSchemaChangeSummary {
  kind: string;
  label: string;
  blocking?: boolean;
  [key: string]: unknown;
}

export interface TableLockParams {
  schema_name?: string;
}
export interface TableLockResponse {
  conflict: boolean;
  holder: TableRowLockHolder | null;
  lock_key: string;
  ttl: number;
  redis_available: boolean;
}
export interface TableReleaseLockResponse {
  released: boolean;
}
export interface TableRenewLockResponse {
  renewed: boolean;
}
export interface TableActiveLock extends TableRowLockHolder {
  pk_value: string;
  ttl: number;
}
export interface TableListLocksResponse {
  locks: TableActiveLock[];
}

// Doc does not detail the AST shape; kept as an opaque object per the
// "Validated ColumnCheckConstraint AST" note in tables.md § create-table.
export type TableColumnCheckConstraint = Record<string, unknown>;

export interface TableColumnDefinition {
  name: string;
  data_type: string;
  nullable?: boolean;
  default?: string | null;
  primary_key?: boolean;
  unique?: boolean;
  check?: TableColumnCheckConstraint | null;
  comment?: string | null;
  vector_dimensions?: number | null;
}
export interface TablePostImportIndex {
  name: string;
  columns: string[];
  unique?: boolean;
  method?: string;
  predicate?: string | null;
  concurrently?: boolean;
  vector_lists?: number | null;
  vector_m?: number | null;
  vector_ef_construction?: number | null;
}
export interface TableImportInitRequest extends Pick<TableEpochGuard, "base_schema_epoch"> {
  table_name: string;
  schema_name?: string;
  columns: string[];
  total_expected_rows: number;
  column_definitions?: TableColumnDefinition[];
  post_import_indexes?: TablePostImportIndex[];
  schema_change_apply_mode?: "now" | "pending" | "manual";
  confirmed?: boolean;
  confirm_token?: string;
}
export interface TableImportInitResponse {
  import_session_id: string | null;
  chunk_size_limit: number;
  status: "ready_for_chunks" | "schema_changes_required";
  message?: string;
  required_schema_changes: TableSchemaChangeSummary[];
  optional_schema_changes: TableSchemaChangeSummary[];
  schema_epoch_metadata: Record<string, unknown>;
}
export interface TableImportChunkRequest {
  import_session_id: string;
  chunk_index: number;
  rows: TableRow[];
}
export interface TableImportChunkResponse {
  chunk_index: number;
  inserted: number;
  status: "accepted";
}
export interface TableImportCompleteParams {
  import_session_id: string;
}
export type TableImportCompleteResponse =
  | { status: "completed"; import_session_id: string }
  | { status: "already_completed"; message: string };

export interface TableExportParams {
  schema_name?: string;
  limit?: number;
}
// Contract: src/docs/api/tables.md § "Import schema migrations". The three
// import shortcut endpoints share this envelope; the tables.md apply_mode
// enum is narrower than schema-editor.md's SchemaApplyMode and is the
// authoritative shape for these routes.
export type TableImportSchemaApplyMode = "now" | "pending" | "manual";

export interface TableSchemaShortcutBaseRequest {
  schema_name?: string;
  dry_run?: boolean;
  apply_mode?: TableImportSchemaApplyMode;
  base_schema_epoch?: number;
  confirmed?: boolean;
  confirm_token?: string;
}
// Import schema shortcuts are connection-scoped (not table-scoped) — the
// target table name travels inside the body.
export interface TableSchemaImportCreateTableRequest extends TableSchemaShortcutBaseRequest {
  table_name: string;
  columns: TableColumnDefinition[];
  if_not_exists?: boolean;
}
export interface TableSchemaImportAddMissingColumnsRequest extends TableSchemaShortcutBaseRequest {
  table_name: string;
  columns: TableColumnDefinition[];
}
export interface TableSchemaImportPostImportIndexesRequest extends TableSchemaShortcutBaseRequest {
  table_name: string;
  indexes: TablePostImportIndex[];
}

// Per-object schema-epoch row inside SchemaChangeResult.object_schema_epochs.
// tables.md does not detail the shape; kept as an opaque record until the
// doc names concrete fields.
export type TableSchemaObjectEpoch = Record<string, unknown>;

// Response envelope for the three POST /{connection_id}/import/schema/*
// shortcuts. Matches src/docs/api/tables.md § "Import schema migrations"
// (SchemaChangeResult) exactly — one field per doc row, nothing extra.
export interface TableSchemaChangeResult {
  status: SchemaPreviewStatus | null;
  code: string | null;
  message: string | null;
  migration_id: string | null;
  migration_version: string | null;
  migration_label: string | null;
  parent_id: string | null;
  series_id: string | null;
  sql: string[];
  affected_objects: SchemaAffectedObject[];
  risk_level: SchemaRiskLevel | null;
  risk_reasons: string[];
  conflicts: SchemaDiagnostic[];
  warnings: SchemaDiagnostic[];
  next_actions: SchemaDiagnostic[];
  requires_confirmation: boolean;
  // The doc enumerates confirm_token only on the request side (Fields table)
  // and references it under requires_confirmation's description on the
  // response side — "blocks apply until the client resends with confirmed:
  // true and confirm_token". Kept here so the confirm-flow round-trip can
  // read the server-issued token.
  confirm_token: string | null;
  extensions_required: string[];
  applied: boolean;
  schema_epoch: number | null;
  object_schema_epochs: TableSchemaObjectEpoch[];
  current_schema_epoch: number | null;
  client_schema_epoch: number | null;
}
export type TableSchemaShortcutResponse = TableSchemaChangeResult;

export interface TableSensitiveColumnsSetRequest {
  schema_name?: string;
  table_name: string;
  columns: string[];
}
export interface TableSensitiveColumnsSetResponse {
  connection_id: string;
  table: string;
  sensitive_columns: string[];
}
export interface TableSensitiveColumnsListResponse {
  connection_id: string;
  sensitive_columns: Record<string, string[]>;
}

// ─── Schema editor and intelligence ───────────────────────────────────────

export type SchemaApplyMode = "now" | "pending" | "review_required" | "background";
export type SchemaRiskLevel = "safe" | "normal" | "risky" | "destructive" | "security_sensitive";
export type SchemaPreviewStatus = "applied" | "blocked" | "failed";
export type SchemaDiffJobStatus = "PENDING" | "PROCESSING" | "COMPLETED" | "TIMEOUT" | "FAILED";
export type SchemaChangeKind =
  | "table_added"
  | "table_dropped"
  | "column_added"
  | "column_dropped"
  | "column_modified"
  | "column_type_changed"
  | "column_renamed"
  | "index_added"
  | "index_dropped"
  | "constraint_added"
  | "constraint_modified"
  | "constraint_dropped"
  | "extension_added"
  | "extension_dropped"
  | "enum_added"
  | "enum_modified"
  | "enum_dropped"
  | "sequence_added"
  | "sequence_dropped"
  | "foreign_key_added"
  | "foreign_key_dropped"
  | "foreign_key_modified";
export type SchemaEditorErrorCode =
  | "READ_ONLY_CONNECTION"
  | "MIGRATION_REGISTRATION_REQUIRED"
  | "STALE_SCHEMA"
  | "ENUM_VALUE_DROP_UNSUPPORTED"
  | "USER_REQUIRED";
export type SchemaIntelligenceErrorCode =
  | "connection_not_found"
  | "workspace_required"
  | "invalid_snapshot"
  | "scratch_url_required"
  | "invalid_calyph_file"
  | "redis_unavailable"
  | "export_metadata_failed";

export interface SchemaApplyModeRequest {
  dry_run?: boolean;
  apply_mode?: SchemaApplyMode | null;
  base_schema_epoch?: number | null;
  confirmed?: boolean;
  confirm_token?: string | null;
  migration_label?: string | null;
}
export interface SchemaRlsToggleRequest extends SchemaApplyModeRequest {
  schema_name?: string;
}

export interface SchemaAffectedObject {
  type: string;
  schema_name: string;
  name: string;
  table_name: string | null;
  operation: string;
}
export interface SchemaDiagnostic {
  code?: string;
  message: string;
  field?: string | null;
  meta?: Record<string, unknown> | null;
}
export interface SchemaSqlPreviewResponse {
  sql: string[];
  status: SchemaPreviewStatus | null;
  code: SchemaEditorErrorCode | string | null;
  dry_run: boolean;
  error: string | null;
  requires_confirmation: boolean;
  confirm_token: string | null;
  message: string | null;
  extensions_required: string[];
  affected_objects: SchemaAffectedObject[];
  risk_level: SchemaRiskLevel | null;
  risk_reasons: string[];
  conflicts: SchemaDiagnostic[];
  warnings: SchemaDiagnostic[];
  next_actions: SchemaDiagnostic[];
  current_schema_epoch: number | null;
  client_schema_epoch: number | null;
  migration_id: string | null;
  migration_version: string | null;
  migration_label: string | null;
  projected_stale_schema_decision: SchemaProjectedStaleDecision | null;
  projection_banner: SchemaProjectionBanner | null;
}

export interface SchemaColumnTypeSmartDefault {
  label: string;
  value: string;
}
export interface SchemaColumnTypeDefinition {
  name: string;
  pg_type: string;
  requires_extension: string | null;
  smart_defaults: SchemaColumnTypeSmartDefault[];
  vector_dimension_presets?: Record<string, number>;
  vector_dimensions_min?: number;
  vector_dimensions_max?: number;
  note?: string;
}
export interface SchemaColumnTypesResponse {
  column_types: SchemaColumnTypeDefinition[];
}
export interface SchemaIndexMethodDefinition {
  name: string;
  requires_extension: string | null;
  with_options: string[];
}
export interface SchemaIndexMethodsResponse {
  index_methods: SchemaIndexMethodDefinition[];
}
export interface SchemaPolicyCapabilitiesResponse {
  policy_commands: string[];
  policy_modes: string[];
  expression_operators: string[];
  operand_kinds: string[];
  limits: Record<string, number>;
  features: Record<string, boolean>;
  security_decreasing_operations_require_confirmation: string[];
  routes: Record<string, string>;
}

export interface SchemaListParams {
  schema_name?: string;
}
export interface SchemaEpochParams extends SchemaListParams {
  table_name?: string | null;
  base_schema_epoch?: number | null;
  series_id?: string | null;
}
export interface SchemaPendingChangesParams extends SchemaListParams {
  table_name?: string | null;
  object_type?: string | null;
  object_name?: string | null;
}
export interface SchemaProjectedParams extends SchemaListParams {
  series_id?: string | null;
}
export type SchemaExportParams = SchemaListParams;
export interface SchemaTableExportParams extends SchemaListParams {
  include_indexes?: boolean;
  include_constraints?: boolean;
  include_drop?: boolean;
}

export interface SchemaColumnDefinition {
  name: string;
  data_type: string;
  nullable?: boolean;
  default?: string | null;
  primary_key?: boolean;
  is_array?: boolean;
  element_type?: string | null;
  comment?: string | null;
}
export interface SchemaIndexDefinition {
  name: string;
  columns: string[];
  method?: string;
  unique?: boolean;
  predicate?: string | null;
  with_options?: Record<string, string | number | boolean> | string[];
  opclass?: Record<string, string> | null;
  concurrently?: boolean;
  partial?: boolean;
}
export interface SchemaForeignKeyDefinition {
  table?: string;
  name: string;
  columns: string[];
  ref_table: string;
  ref_columns: string[];
  on_delete?: string;
  on_update?: string;
  schema_name?: string;
  ref_schema?: string | null;
  deferrable?: boolean;
  initially_deferred?: boolean;
}
export interface SchemaCheckConstraintDefinition {
  name: string;
  expression?: string;
  sqltext?: string;
  table?: string;
  schema_name?: string;
}
export interface SchemaUniqueConstraintDefinition {
  name: string;
  columns: string[];
  table?: string;
  schema_name?: string;
}
export interface SchemaPolicyExpression {
  kind: string;
  value?: string | number | boolean | null;
  operator?: string;
  operands?: SchemaPolicyExpression[];
  left?: SchemaPolicyExpression;
  right?: SchemaPolicyExpression;
}
export interface SchemaPolicyDefinition {
  name: string;
  command: string;
  mode?: string;
  roles?: string[];
  using?: SchemaPolicyExpression | null;
  with_check?: SchemaPolicyExpression | null;
}
export interface SchemaRlsDefinition {
  enabled: boolean;
  forced?: boolean;
  policies?: SchemaPolicyDefinition[];
}

export interface SchemaCreateTableRequest extends SchemaApplyModeRequest {
  table_name: string;
  schema_name?: string;
  columns?: SchemaColumnDefinition[];
  if_not_exists?: boolean;
  composite_pk?: string[];
  indexes?: SchemaIndexDefinition[];
  foreign_keys?: SchemaForeignKeyDefinition[];
  table_foreign_keys?: SchemaForeignKeyDefinition[];
  check_constraints?: SchemaCheckConstraintDefinition[];
  unique_constraints?: SchemaUniqueConstraintDefinition[];
  rls?: SchemaRlsDefinition | null;
}
export interface SchemaRenameTableRequest extends SchemaApplyModeRequest {
  new_name: string;
  schema_name?: string;
}
export interface SchemaDropTableRequest extends SchemaApplyModeRequest {
  schema_name?: string;
  cascade?: boolean;
}
export interface SchemaAddColumnRequest extends SchemaApplyModeRequest {
  table_name: string;
  schema_name?: string;
  column: SchemaColumnDefinition;
}
export interface SchemaAlterColumnRequest extends SchemaApplyModeRequest {
  table_name: string;
  column_name: string;
  schema_name?: string;
  new_name?: string | null;
  new_type?: string | null;
  set_nullable?: boolean | null;
  set_default?: string | null;
  drop_default?: boolean;
}
export type SchemaAlterColumnAtomicRequest = SchemaAlterColumnRequest;
export interface SchemaDeleteColumnRequest extends SchemaApplyModeRequest {
  table_name: string;
  column_name: string;
  schema_name?: string;
  cascade?: boolean;
}
export interface SchemaCreateIndexRequest extends SchemaApplyModeRequest {
  table_name: string;
  schema_name?: string;
  index: SchemaIndexDefinition;
  concurrently?: boolean;
}
export interface SchemaDropIndexRequest extends SchemaApplyModeRequest {
  schema_name?: string;
}
export interface SchemaRenameIndexRequest extends SchemaApplyModeRequest {
  new_name: string;
  schema_name?: string;
}
export interface SchemaAddForeignKeyRequest
  extends SchemaApplyModeRequest, SchemaForeignKeyDefinition {
  table: string;
}
export interface SchemaAlterForeignKeyRequest extends SchemaApplyModeRequest {
  table: string;
  schema_name?: string;
  columns?: string[];
  ref_table?: string;
  ref_columns?: string[];
  ref_schema?: string | null;
  on_delete?: string;
  on_update?: string;
  deferrable?: boolean;
  initially_deferred?: boolean;
}
export interface SchemaRenameForeignKeyRequest extends SchemaApplyModeRequest {
  new_name: string;
  schema_name?: string;
  table_name?: string | null;
}
export interface SchemaCreateCheckConstraintRequest extends SchemaApplyModeRequest {
  table: string;
  name: string;
  expression: string;
  schema_name?: string;
}
export interface SchemaCreateUniqueConstraintRequest extends SchemaApplyModeRequest {
  table: string;
  name: string;
  columns: string[];
  schema_name?: string;
}
export interface SchemaDropConstraintRequest extends SchemaApplyModeRequest {
  schema_name?: string;
  table_name?: string | null;
  cascade?: boolean;
}
export interface SchemaAddPrimaryKeyRequest extends SchemaApplyModeRequest {
  table: string;
  name: string;
  columns: string[];
  schema_name?: string;
}
export type SchemaGrantPrivilege =
  "SELECT" | "INSERT" | "UPDATE" | "DELETE" | "TRUNCATE" | "REFERENCES" | "TRIGGER" | "ALL";
export interface SchemaGrantRequest extends SchemaApplyModeRequest {
  table: string;
  schema_name?: string;
  grantee: string;
  privilege: SchemaGrantPrivilege;
  with_grant_option?: boolean;
}
export interface SchemaRevokeRequest extends SchemaApplyModeRequest {
  table: string;
  schema_name?: string;
  grantee: string;
  privilege: SchemaGrantPrivilege;
}
export interface SchemaTableGrant {
  grantee: string;
  privilege_type: string;
  is_grantable: boolean;
}
export interface SchemaTableGrantsResponse {
  grants: SchemaTableGrant[];
  total: number;
}
export interface SchemaReferencingForeignKey {
  name: string;
  referencing_schema: string;
  referencing_table: string;
  referencing_columns: string[];
  referred_columns: string[];
  on_delete: string;
  on_update: string;
}
export interface SchemaReferencingForeignKeysResponse {
  referencing_foreign_keys: SchemaReferencingForeignKey[];
  total: number;
}
export interface SchemaCreateSequenceRequest extends SchemaApplyModeRequest {
  name: string;
  schema_name?: string;
  start?: number;
  increment?: number;
  minvalue?: number | null;
  maxvalue?: number | null;
  cache?: number;
  cycle?: boolean;
  owned_by?: string | null;
}
export interface SchemaAlterSequenceRequest extends SchemaApplyModeRequest {
  restart?: number | null;
  increment?: number | null;
  min_value?: number | null;
  max_value?: number | null;
  cycle?: boolean | null;
}
export interface SchemaDropSequenceRequest extends SchemaApplyModeRequest {
  schema_name?: string;
  cascade?: boolean;
}
export interface SchemaCreatePolicyRequest extends SchemaApplyModeRequest {
  schema_name?: string;
  policy: SchemaPolicyDefinition;
}
export interface SchemaAlterPolicyRequest extends SchemaApplyModeRequest {
  schema_name?: string;
  new_name?: string | null;
  roles?: string[] | null;
  using?: SchemaPolicyExpression | null;
  with_check?: SchemaPolicyExpression | null;
  current_policy_ast?: SchemaPolicyDefinition | null;
}
export interface SchemaDropPolicyRequest extends SchemaApplyModeRequest {
  schema_name?: string;
  current_policy_ast?: SchemaPolicyDefinition | null;
}
export interface SchemaCreateEnumRequest extends SchemaApplyModeRequest {
  name: string;
  values: string[];
  schema_name?: string;
}
export interface SchemaAddEnumValueRequest extends SchemaApplyModeRequest {
  value: string;
  after?: string | null;
  before?: string | null;
  schema_name?: string;
}
export interface SchemaRenameEnumValueRequest extends SchemaApplyModeRequest {
  old_value: string;
  new_value: string;
  schema_name?: string;
}
export interface SchemaDropEnumValueRequest extends SchemaApplyModeRequest {
  schema_name?: string;
}
export interface SchemaDropEnumRequest extends SchemaApplyModeRequest {
  schema_name?: string;
  cascade?: boolean;
}
export interface SchemaCommentRequest extends SchemaApplyModeRequest {
  comment?: string | null;
  schema_name?: string;
}

export interface SchemaPendingMigrationSummary {
  migration_id: string;
  version: string | null;
  label: string | null;
  status?: string;
  object_type?: string | null;
  object_name?: string | null;
  table_name?: string | null;
  risk_level?: string | null;
  affected_objects?: MigrationAffectedObject[];
  source_domain?: string | null;
  source_action?: string | null;
  conflicts?: unknown[] | null;
  conflict_severity?: string | null;
  conflict_options?: unknown[];
  conflict_codes?: string[];
}
export interface SchemaProjectionBanner {
  message: string;
  severity?: string;
  pending_count?: number;
  [key: string]: unknown;
}
export interface SchemaProjectedStaleDecision {
  contract?: string;
  is_stale: boolean;
  current_schema_epoch?: number | null;
  client_schema_epoch?: number | null;
  stale_relative_to_live?: boolean;
  valid_against_pending_projection?: boolean;
  projection_complete?: boolean;
  projection_confidence?: "full" | "partial";
  decision?: string;
  reason?: string | null;
  [key: string]: unknown;
}
export interface SchemaEpochsResponse {
  schema_epoch: number;
  table_epoch: number;
  object_schema_epochs: Record<string, number>;
  projected_stale_schema_decision?: SchemaProjectedStaleDecision | null;
}
export interface SchemaPendingChangesResponse {
  schema_name: string;
  table_name: string | null;
  object_type: string;
  object_name: string;
  pending: SchemaPendingMigrationSummary[];
  total: number;
  projection_banner: SchemaProjectionBanner | null;
}
export interface SchemaProjectedResponse {
  contract: "projected_schema.v1";
  live_state: Record<string, unknown>;
  pending_projected_state: Record<string, unknown> | null;
  projected_schema: Record<string, unknown>;
  projection_complete: boolean;
  projection_confidence: "full" | "partial";
  unsupported_or_uncertain_state: boolean;
  ordered_migrations_included: SchemaPendingMigrationSummary[];
}

export interface SchemaTableSummary {
  name: string;
  kind: string;
  row_estimate: number | null;
}
export interface SchemaTableListResponse {
  tables: SchemaTableSummary[];
  total: number;
  pending_schema_changes: SchemaPendingMigrationSummary[];
  projection_banner: SchemaProjectionBanner | null;
}
export interface SchemaSchemasResponse {
  schemas: string[];
}
export interface SchemaConstraintDetail {
  name: string;
  table_name: string | null;
  schema_name: string;
  type: string;
  definition?: string | null;
  columns?: string[];
  [key: string]: unknown;
}
export interface SchemaConstraintsResponse {
  constraints: SchemaConstraintDetail[];
}
export interface SchemaSequenceDetail {
  name: string;
  schema_name: string;
  data_type?: string;
  start_value?: number | null;
  minimum_value?: number | null;
  maximum_value?: number | null;
  increment?: number | null;
  cycle?: boolean;
  [key: string]: unknown;
}
export interface SchemaSequencesResponse {
  sequences: SchemaSequenceDetail[];
  total: number;
}
export interface SchemaEnumDefinition {
  name: string;
  schema: string;
  values: string[];
}
export interface SchemaEnumsResponse {
  enums: SchemaEnumDefinition[];
  total: number;
}
export interface SchemaPolicyDetail extends SchemaPolicyDefinition {
  table_name?: string;
  permissive?: boolean;
  definition?: string | null;
}
export interface SchemaRlsStatus {
  enabled: boolean;
  forced: boolean;
}
export interface SchemaPoliciesResponse {
  rls: SchemaRlsStatus;
  policies: SchemaPolicyDetail[];
  total: number;
}
export interface SchemaTableDetail {
  name: string;
  columns: SchemaColumnDefinition[];
  indexes: SchemaIndexDefinition[];
  foreign_keys: SchemaForeignKeyDefinition[];
  check_constraints: SchemaCheckConstraintDefinition[];
  unique_constraints?: SchemaUniqueConstraintDefinition[];
  rls: SchemaRlsStatus;
  policies: SchemaPolicyDetail[];
  schema_epoch: number;
  object_schema_epochs: Record<string, number>;
  schema_epochs: SchemaEpochsResponse;
  pending_schema_changes: SchemaPendingMigrationSummary[];
  projection_banner: SchemaProjectionBanner | null;
  projected_stale_schema_decision: SchemaProjectedStaleDecision | null;
}
export interface SchemaFullExportResponse {
  tables?: SchemaTableDetail[];
  enums?: SchemaEnumDefinition[];
  sequences?: SchemaSequenceDetail[];
  schema_epoch?: number;
  [key: string]: unknown;
}

export interface SchemaDiffChange {
  kind: SchemaChangeKind;
  object_type: string;
  object_name: string;
  table_name: string | null;
  detail?: string | null;
  is_destructive: boolean;
  sql?: string | null;
}
export interface SchemaDiffRequest {
  target_connection_id: string;
  source_label?: string;
  target_label?: string;
  schema_name?: string;
}
export interface SchemaDiffResponse {
  source_label: string;
  target_label: string;
  changes: SchemaDiffChange[];
  sql: string;
  has_destructive_changes: boolean;
  summary: string;
  diff_source: "live" | string;
  error: string | null;
}
export interface SchemaDiffAgainstSqlRequest {
  schema_sql: string;
  live_label?: string;
  sql_label?: string;
  schema_name?: string;
}
export interface SchemaDiffJobResponse {
  job_id: string;
  status: SchemaDiffJobStatus;
  result: SchemaDiffResponse | null;
  error: string | null;
}
export type SchemaDiffStatusResponse = SchemaDiffJobResponse;

export interface SchemaEditorDiffRequest {
  source_connection_id: string;
  target_connection_id: string;
  schema_name?: string;
}
export type SchemaEditorDiffJobStatus = "pending" | "running" | "completed" | "failed";
export interface SchemaEditorDiffTableChange {
  name: string;
  columns_added: string[];
  columns_removed: string[];
  columns_modified: string[];
}
export interface SchemaEditorDiffResult {
  tables_added: string[];
  tables_removed: string[];
  tables_modified: SchemaEditorDiffTableChange[];
}
export interface SchemaEditorDiffJobResponse {
  job_id: string;
  status: SchemaEditorDiffJobStatus;
  result: SchemaEditorDiffResult | null;
  error: string | null;
}
export interface SchemaDiffMigrationRequest {
  label: string;
  up_sql: string;
  down_sql?: string | null;
  diff_source?: string;
}
export interface SchemaDiffMigrationResponse {
  migration_id: string;
  version: string;
  label: string;
  generated_by: "diff";
  syntax_valid: boolean | null;
  has_conflict: boolean;
  conflict_report: Record<string, unknown> | null;
  parent_id: string | null;
  series_id: string | null;
  parser_fallback_objects: string[];
}
export interface SchemaTableExportResponse {
  table: string;
  schema: string;
  kind: "table" | "partitioned_table" | string;
  row_count_estimate: number | null;
  sql: string;
  columns: SchemaColumnDefinition[];
  primary_key: string[];
  indexes: SchemaIndexDefinition[];
  foreign_keys: SchemaForeignKeyDefinition[];
  check_constraints: SchemaCheckConstraintDefinition[];
  unique_constraints: SchemaUniqueConstraintDefinition[];
}
export interface SchemaSnapshotResponse {
  snapshot_id: string;
  captured_at: string;
  table_count: number;
  redis_available: boolean;
}
export interface SchemaAutoMigrateRequest {
  snapshot_id: string;
  label?: string | null;
  schema_name?: string;
}
export interface SchemaAutoMigrateResponse {
  created: boolean;
  migration_id: string | null;
  version: string | null;
  label: string | null;
  up_sql: string | null;
  down_sql: string | null;
  changes: SchemaDiffChange[];
  message: string;
}
export interface SchemaHistoryDiffRequest {
  from_version?: string | null;
  to_version?: string | null;
  from_order_index?: number | null;
  to_order_index?: number | null;
  semantic?: boolean;
  scratch_url?: string | null;
}
export interface SchemaHistoryDiffResponse {
  from_version: string | null;
  to_version: string | null;
  migration_count: number;
  changes: SchemaDiffChange[];
  up_sql: string;
  down_sql: string | null;
  has_destructive_changes: boolean;
  summary: string;
}

// ─── Real-Time PubSub / SSE / WebSocket ─────────────────────────────────────

export interface PubSubWebSocketPingMessage {
  type: "ping";
}

export interface PubSubWebSocketPongMessage {
  type: "pong";
}

export interface PubSubWorkspaceEventEnvelope {
  event: string;
  workspace_id: string;
  entity_id: string | null;
  role: string | null;
  [key: string]: unknown;
}

export interface PubSubRowLockHolder {
  user_id: string;
  user_email: string;
  claimed_at: string;
}

export interface PubSubRowPresenceEvent extends PubSubWorkspaceEventEnvelope {
  event: "row_lock_claimed" | "row_lock_released";
  connection_id: string;
  schema: string;
  table: string;
  pk_value: string;
  holder?: PubSubRowLockHolder;
}

export type PubSubWebSocketClientMessage = PubSubWebSocketPingMessage;

export type PubSubWebSocketServerMessage =
  | PubSubWebSocketPingMessage
  | PubSubWebSocketPongMessage
  | PubSubWorkspaceEventEnvelope
  | PubSubRowPresenceEvent;

export type PubSubWebSocketCloseCode = 4001 | 4003 | 4009 | 1008 | 1009 | 1000 | 1001 | 1006;

export type PubSubWebSocketCloseType =
  | "missing_token"
  | "access_revoked"
  | "connection_limit"
  | "rate_limited"
  | "message_too_big"
  | "normal"
  | "server_going_away"
  | "abnormal"
  | "unknown";

export interface PubSubReconnectPlan {
  reconnect: boolean;
  delay_ms: number | null;
  close_type: PubSubWebSocketCloseType;
  requires_fresh_token: true;
}

export type PubSubSseEvent =
  | { type: "meta"; pid: number }
  | { type: "chunk"; data: Record<string, unknown> }
  | { type: "done" }
  | { type: "error"; error: string; status?: number };

// ─── System ────────────────────────────────────────────────────────────────

export type SystemEnvironment = "development" | "staging" | "production";
export type SystemHealthStatus = "ok";
export type SystemReadinessStatus = "ok" | "degraded";

export interface SystemHealthResponse {
  status: SystemHealthStatus;
  env: SystemEnvironment;
}

export interface SystemReadinessResponse {
  status: SystemReadinessStatus;
  checks: Record<string, string>;
  version: string;
  environment: SystemEnvironment;
}
