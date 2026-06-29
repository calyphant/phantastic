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

export type ApiErrorDetail = string | FastApiValidationError[] | RequiresVerificationDetail | null;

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
  input?: unknown;
  ctx?: Record<string, unknown>;
}

export interface RequiresVerificationDetail {
  message: string;
  requires_verification: true;
}

export interface AuthTokens {
  access_token: string;
  refresh_token: string;
  token_type: "bearer";
}

export interface AuthRegisterRequest {
  email: string;
  password: string;
  full_name?: string | null;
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
  | "missing_token"
  | "access_revoked_or_invalid"
  | "rate_limited"
  | "unknown";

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
  | "share_link_not_found_or_exhausted"
  | "validation"
  | "unknown";

export type TeamsRedeemWorkspaceShareLinkFailureType =
  | "share_link_not_found_or_exhausted"
  | "validation"
  | "unknown";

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
  full_name: string | null;
  avatar_url: string | null;
  avatar: UserAvatar | null;
  tier: string;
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
  | UserAccountAuthFailureType
  | "user_not_found"
  | "validation"
  | "unknown";

export type UserAvatarOptionsFailureType =
  | "auth_missing"
  | "auth_invalid"
  | "share_guest_forbidden"
  | "unknown";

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
  | "auth_missing"
  | "auth_invalid"
  | "share_guest_forbidden"
  | "user_not_found"
  | "unknown";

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

export type UserDeleteApiKeyFailureType =
  | UserAccountAuthFailureType
  | "api_key_not_found"
  | "validation"
  | "unknown";

export type AuthRegisterFailureType =
  | "validation"
  | "rate_limited"
  | "temporarily_unavailable"
  | "unknown";

export type AuthVerifyEmailFailureType =
  | "validation"
  | "token_invalid_or_expired"
  | "verification_in_progress"
  | "rate_limited"
  | "temporarily_unavailable"
  | "unknown";

export type AuthResendVerificationFailureType =
  | "validation"
  | "rate_limited"
  | "temporarily_unavailable"
  | "unknown";

export type AuthForgotPasswordFailureType =
  | "validation"
  | "rate_limited"
  | "temporarily_unavailable"
  | "unknown";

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
  | "unknown";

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
  | "database_pool_unreachable"
  | "validation"
  | "internal_error"
  | "unknown";
