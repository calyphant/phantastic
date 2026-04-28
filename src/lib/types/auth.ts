// src/lib/types/auth.ts
// ── Auth ──────────────────────────────────────────────────────────────────────

export interface TokenPair {
  access_token: string;
  refresh_token: string;
  token_type: "bearer";
}

/** Claims embedded in the JWT access token (decode client-side if needed) */
export interface AccessTokenClaims {
  sub: string; // user UUID
  email: string;
  tier: UserTier;
  workspace_id: string | null;
  is_superadmin: boolean;
  type: "access";
  exp: number;
  iat: number;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface RegisterRequest {
  email: string;
  password: string; // min length 8
  full_name?: string;
}

export interface RefreshRequest {
  refresh_token: string;
  workspace_id?: string; // optional — switches workspace context
}

export interface ForgotPasswordRequest {
  email: string;
}

export interface ResetPasswordRequest {
  token: string; // urlsafe token from email, 1-hour TTL
  new_password: string; // min length 8
}

// ── Users ─────────────────────────────────────────────────────────────────────

export type UserTier =
  | "explorer"
  | "builder"
  | "team"
  | "mega_team"
  | "enterprise";

export interface UserProfile {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  tier: UserTier;
  is_verified: boolean;
  created_at: string;
}

export interface UpdateProfileRequest {
  full_name?: string;
  avatar_url?: string;
}

export interface UserPreferences {
  theme: "system" | "light" | "dark";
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
}

export interface UpdatePreferencesRequest {
  updates: Partial<
    Omit<UserPreferences, "notifications"> & {
      notifications?: Partial<UserPreferences["notifications"]>;
    }
  >;
}

export interface ApiKey {
  id: string;
  name: string;
  preview: string; // e.g. "caly_abcd1234..."
  last_used_at: string | null;
  expires_at: string | null;
  created_at: string;
}

export interface ApiKeysListResponse {
  api_keys: ApiKey[];
}

export interface CreateApiKeyRequest {
  name: string;
  expires_at?: string | null; // ISO datetime
}

/** Raw key shown ONCE — save immediately, never returned again */
export interface CreateApiKeyResponse {
  id: string;
  name: string;
  key: string; // "caly_<raw_key>"
  preview: string;
  warning: string;
}

// ── Teams & Workspaces ────────────────────────────────────────────────────────

export type WorkspaceRole = "owner" | "admin" | "editor" | "viewer";

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  subdomain: string | null;
  billing_tier: UserTier;
  role: WorkspaceRole;
  created_at: string;
}

export interface WorkspacesListResponse {
  workspaces: WorkspaceSummary[];
}

export interface CreateWorkspaceRequest {
  name: string;
}

export interface CreateWorkspaceResponse {
  id: string;
  name: string;
  slug: string;
  subdomain: string | null;
  billing_tier: UserTier;
}

export interface WorkspaceResolveResponse {
  workspace_id: string;
  subdomain: string;
  redirect_url: string;
}

export interface SetSubdomainRequest {
  subdomain: string;
}

export interface WorkspaceMember {
  user_id: string;
  role: WorkspaceRole;
  joined_at: string;
}

export interface MembersListResponse {
  members: WorkspaceMember[];
}

export interface InviteMemberRequest {
  email: string;
  role: WorkspaceRole;
}

export interface InviteResponse {
  token: string;
  email: string;
  expires_at: string;
}

export interface AcceptInviteResponse {
  workspace_id: string;
  role: WorkspaceRole;
}

export interface UpdateMemberRoleRequest {
  role: WorkspaceRole;
}

export interface TransferOwnershipRequest {
  target_user_id: string;
}

export interface TransferOwnershipResponse {
  transferred: boolean;
  workspace_id: string;
  new_owner: string;
}

export interface CreateShareLinkRequest {
  label: string;
  expires_in_days?: number; // 1–365
  max_uses?: number;
}

export interface ShareLink {
  id: string;
  token: string;
  label: string;
  share_url: string;
  role: "viewer";
  expires_at: string | null;
  max_uses: number | null;
  use_count: number;
  created_at: string;
}