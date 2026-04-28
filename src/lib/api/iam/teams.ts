/**
 * @module teams
 *
 * API client for /api/v1/teams — the Calyphant Teams & Workspaces domain.
 *
 * Architecture notes:
 * - The JWT carries a single `workspace_id` claim. Every workspace-scoped
 *   request operates against THAT workspace. To switch workspace context,
 *   call POST /auth/refresh with the desired `workspace_id` FIRST.
 * - After the following operations, the JWT is stale and MUST be refreshed
 *   before further workspace-scoped requests:
 *     • Creating a workspace   • Accepting an invite
 *     • Leaving a workspace    • Being removed from a workspace
 * - Role is NOT in the JWT. Always derive it from the membership API.
 * - Share link users have is_share_link_user = true. All write operations
 *   return 403. Hide all mutation UI from share link sessions.
 * - The WebSocket channel authenticates via query param (not header).
 *   Close code 4003 = access permanently revoked. Never reconnect on 4003.
 */

// ─── Base ─────────────────────────────────────────────────────────────────────

const BASE = "/api/v1/teams";

// ─── Shared error shape ───────────────────────────────────────────────────────

export interface ApiError {
  error: string;
  code:
    | "HTTP_ERROR"
    | "VALIDATION_ERROR"
    | "FORBIDDEN"
    | "NOT_FOUND"
    | "CONFLICT"
    | "RATE_LIMITED"
    | "INTERNAL_ERROR";
  detail: FieldError[] | Record<string, unknown> | null;
  request_id: string;
}

export interface FieldError {
  field: string;
  message: string;
  type: string;
}

export type TeamsResult<T> =
  | { ok: true; data: T; requestId: string }
  | { ok: false; error: ApiError; requestId: string };

// ─── Domain types ─────────────────────────────────────────────────────────────

export type BillingTier =
  | "explorer"
  | "builder"
  | "team"
  | "mega_team"
  | "enterprise";

/**
 * Role hierarchy (ascending): viewer < editor < admin < owner.
 *
 * An actor can only manage members whose role is strictly LOWER than their own.
 * An admin cannot manage another admin or the owner.
 */
export type WorkspaceRole = "owner" | "admin" | "editor" | "viewer";

/**
 * Member seat limits by billing tier.
 * Check this before rendering the "Invite" button — disable and show an
 * upgrade CTA if `currentCount >= MEMBER_LIMITS[tier]`.
 */
export const MEMBER_LIMITS: Record<BillingTier, number> = {
  explorer: 1,
  builder: 1,
  team: 15,
  mega_team: 50,
  enterprise: 200,
};

export interface Workspace {
  id: string;           // UUID
  name: string;
  slug: string;
  /**
   * null for explorer/builder tier unless manually allocated.
   * Do not surface subdomain features unless billing_tier is "team" or above.
   */
  subdomain: string | null;
  billing_tier: BillingTier;
  created_at: string;   // ISO-8601
}

/** Workspace as seen in the list — includes the caller's role in that workspace. */
export interface WorkspaceMembership extends Workspace {
  /** The authenticated user's role in THIS workspace specifically. */
  role: WorkspaceRole;
}

export interface WorkspaceMember {
  user_id: string;       // UUID — resolve display name via Users domain if needed
  role: WorkspaceRole;
  joined_at: string;     // ISO-8601
}

export interface Invitation {
  token: string;
  email: string;
  expires_at: string;    // ISO-8601 — invites expire after 7 days
}

export interface ShareLink {
  id: string;            // UUID
  token: string;
  label: string;
  share_url: string;     // Pre-built URL — display with copy-to-clipboard
  role: "viewer";        // Always viewer — immutable
  expires_at: string | null;
  max_uses: number | null;
  use_count: number;
  created_at: string;    // ISO-8601
}

// ─── WebSocket event shapes ───────────────────────────────────────────────────

/**
 * All inbound WebSocket events follow this base shape.
 * Discriminate on `event` to handle each type.
 */
export interface WsEventBase {
  event: string;
  workspace_id: string;
  entity_id: string | null;
}

export interface WsWorkspaceDeleted extends WsEventBase {
  event: "workspace_deleted";
}

export interface WsMemberJoined extends WsEventBase {
  event: "member_joined";
  entity_id: string; // user_id
  role: WorkspaceRole;
}

export interface WsMemberLeft extends WsEventBase {
  event: "member_left";
  entity_id: string; // user_id
}

export interface WsShareLinkRevoked extends WsEventBase {
  event: "share_link_revoked";
  entity_id: string; // the revoked token
}

export interface WsSchemaChanged extends WsEventBase {
  event: "schema_changed";
  connection_id: string;
  change_kind: string;
  object_name: string | null;
  table_name: string | null;
}

export type WsMigrationEvent = {
  event: "migration_applied" | "migration_failed" | "migration_rolled_back";
  workspace_id: string;
  entity_id: string | null;
  connection_id: string;
  migration_version: string;
  migration_label: string;
  error?: string; // only on migration_failed
};

export interface WsRowLockEvent extends WsEventBase {
  event: "row_lock_claimed" | "row_lock_released";
  connection_id: string;
  schema: string;
  table: string;
  pk_value: string;
  holder: {
    user_id: string;
    user_email: string;
    claimed_at: string; // ISO-8601
  } | null; // null on row_lock_released
}

export interface WsUiToast extends WsEventBase {
  event: "ui_toast";
  entity_id: string; // target user_id
  meta: {
    title: string;
    body: string | null;
    kind: string;
    priority: "High" | "Medium" | "Low";
  };
}

export type WsBackupEvent = {
  event: "backup_completed" | "backup_failed";
  workspace_id: string;
  entity_id: string; // backup_id
  connection_id: string;
  meta: {
    backup_id: string;
    connection_id: string;
    generated_by: "scheduled" | "manual";
  };
};

export type WsInboundEvent =
  | WsWorkspaceDeleted
  | WsMemberJoined
  | WsMemberLeft
  | WsShareLinkRevoked
  | WsSchemaChanged
  | WsMigrationEvent
  | WsRowLockEvent
  | WsUiToast
  | WsBackupEvent;

/**
 * WebSocket close codes specific to this domain.
 *
 * 4001 — No token.             → Show login prompt.
 * 4003 — Access revoked.       → DO NOT reconnect. Redirect to workspace selector.
 * 1008 — Rate limit exceeded.  → Exponential backoff. Min 5s before first retry.
 */
export const WS_CLOSE_CODES = {
  NO_TOKEN: 4001,
  ACCESS_REVOKED: 4003,
  RATE_LIMITED: 1008,
} as const;

/**
 * Reconnection strategy for non-4003 abnormal closes:
 * - Initial delay: 2s
 * - Backoff factor: 2x
 * - Max delay: 30s
 * - Max retries: indefinite
 *
 * On 1008: wait ≥ 5s, increase to 30s if second attempt also returns 1008.
 * On 4003: halt permanently — no retry.
 */
export const WS_RECONNECT = {
  INITIAL_DELAY_MS: 2_000,
  BACKOFF_FACTOR: 2,
  MAX_DELAY_MS: 30_000,
} as const;

// ─── Internal fetch helper ────────────────────────────────────────────────────

async function teamsFetch<T>(
  path: string,
  options: RequestInit,
  accessToken: string
): Promise<TeamsResult<T>> {
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
      ...options.headers,
    },
  });

  const requestId = res.headers.get("X-Request-ID") ?? "unknown";

  if (res.status === 204) {
    return { ok: true, data: null as T, requestId };
  }

  const json = await res.json();

  if (res.ok) {
    return { ok: true, data: json as T, requestId };
  }

  return { ok: false, error: json as ApiError, requestId };
}

// ─── 2. Workspaces ────────────────────────────────────────────────────────────

// ── GET /teams/workspaces ────────────────────────────────────────────────────

/**
 * Returns all workspaces the authenticated user belongs to, including their
 * role in each. The `role` here is per-workspace, not global.
 *
 * Empty array → user has no memberships. Show onboarding / create-workspace prompt.
 *
 * `subdomain` is null for explorer/builder unless manually allocated.
 * Do not render subdomain features unless `billing_tier` is "team" or above.
 */
export interface ListWorkspacesResponse {
  workspaces: WorkspaceMembership[];
}

export async function listWorkspaces(
  accessToken: string
): Promise<TeamsResult<ListWorkspacesResponse>> {
  return teamsFetch<ListWorkspacesResponse>(
    "/workspaces",
    { method: "GET" },
    accessToken
  );
}

// ── POST /teams/workspaces ───────────────────────────────────────────────────

export interface CreateWorkspaceRequest {
  name: string; // 1–120 chars
}

/**
 * Creates a new workspace. Caller becomes the `owner`.
 * New workspaces always start on the `explorer` tier.
 * `slug` is auto-generated from the name — not user-controlled at creation.
 *
 * AFTER 201: call POST /auth/refresh with the new workspace ID to scope
 * the JWT to the new workspace before any further workspace requests.
 *
 * On 422: name is empty or exceeds 120 chars.
 */
export async function createWorkspace(
  body: CreateWorkspaceRequest,
  accessToken: string
): Promise<TeamsResult<Workspace>> {
  return teamsFetch<Workspace>(
    "/workspaces",
    { method: "POST", body: JSON.stringify(body) },
    accessToken
  );
}

// ── DELETE /teams/workspaces/{workspace_id} ──────────────────────────────────

/**
 * Soft-deletes a workspace. Only the workspace `owner` can call this.
 *
 * Side effect: a `workspace_deleted` WebSocket event is broadcast to all
 * connected clients in that workspace. All their connections receive close
 * code 4003 and must NOT attempt reconnection.
 *
 * Required before calling: confirmation dialog that requires typing the
 * workspace name exactly.
 *
 * On 403: caller is not the owner.
 * On 404: workspace not found or already inactive.
 */
export async function deleteWorkspace(
  workspaceId: string,
  accessToken: string
): Promise<TeamsResult<null>> {
  return teamsFetch<null>(
    `/workspaces/${workspaceId}`,
    { method: "DELETE" },
    accessToken
  );
}

// ── GET /teams/workspaces/{workspace_id}/resolve ─────────────────────────────

export interface ResolveWorkspaceResponse {
  workspace_id: string;
  subdomain: string;
  redirect_url: string;
}

/**
 * Resolves the workspace's subdomain URL. Allocates a subdomain if none
 * has been assigned yet. Minimum role: viewer.
 *
 * On 403: caller is not a member.
 * On 404: workspace not found.
 */
export async function resolveWorkspace(
  workspaceId: string,
  accessToken: string
): Promise<TeamsResult<ResolveWorkspaceResponse>> {
  return teamsFetch<ResolveWorkspaceResponse>(
    `/workspaces/${workspaceId}/resolve`,
    { method: "GET" },
    accessToken
  );
}

// ── PATCH /teams/workspaces/{workspace_id}/subdomain ─────────────────────────

export interface UpdateSubdomainRequest {
  subdomain: string; // 3–63 chars; server lowercases and sanitises
}

export interface UpdateSubdomainResponse {
  updated: boolean;
  subdomain: string; // The sanitised value actually applied
}

/**
 * Updates the workspace's custom subdomain.
 * Available on `team` tier and above ONLY.
 * Minimum role: owner.
 *
 * The subdomain is sanitised server-side: lowercased, non-alphanumerics
 * replaced with hyphens, consecutive hyphens collapsed. Show the sanitised
 * value returned in the response — do not assume input === output.
 *
 * On 403: caller is not owner, or workspace is not on team+ tier.
 * On 409: subdomain already taken by another workspace.
 */
export async function updateSubdomain(
  workspaceId: string,
  body: UpdateSubdomainRequest,
  accessToken: string
): Promise<TeamsResult<UpdateSubdomainResponse>> {
  return teamsFetch<UpdateSubdomainResponse>(
    `/workspaces/${workspaceId}/subdomain`,
    { method: "PATCH", body: JSON.stringify(body) },
    accessToken
  );
}

// ─── 3. Membership ────────────────────────────────────────────────────────────

// ── GET /teams/workspaces/{workspace_id}/members ─────────────────────────────

export interface ListMembersResponse {
  /**
   * Includes the caller's own entry.
   * Only `user_id` is returned — no email or display name.
   * Resolve names via GET /users/{id} (Users domain) or a local cache.
   */
  members: WorkspaceMember[];
}

export async function listMembers(
  workspaceId: string,
  accessToken: string
): Promise<TeamsResult<ListMembersResponse>> {
  return teamsFetch<ListMembersResponse>(
    `/workspaces/${workspaceId}/members`,
    { method: "GET" },
    accessToken
  );
}

// ── PATCH /teams/workspaces/{workspace_id}/members/{target_user_id} ──────────

export interface UpdateMemberRoleRequest {
  role: Exclude<WorkspaceRole, "owner">; // owner is not assignable via this endpoint
}

export interface UpdateMemberRoleResponse {
  updated: boolean;
}

/**
 * Changes a member's role. Minimum role: admin.
 *
 * Role hierarchy enforcement (server-enforced, also gate in UI):
 *   - An actor can only assign roles STRICTLY LOWER than their own.
 *   - An admin cannot promote to admin or owner.
 *   - An owner can assign any role below owner.
 *
 * On 403: actor's role is insufficient, or target role is equal/higher.
 * On 404: target user is not a member.
 */
export async function updateMemberRole(
  workspaceId: string,
  targetUserId: string,
  body: UpdateMemberRoleRequest,
  accessToken: string
): Promise<TeamsResult<UpdateMemberRoleResponse>> {
  return teamsFetch<UpdateMemberRoleResponse>(
    `/workspaces/${workspaceId}/members/${targetUserId}`,
    { method: "PATCH", body: JSON.stringify(body) },
    accessToken
  );
}

// ── DELETE /teams/workspaces/{workspace_id}/members/{target_user_id} ─────────

/**
 * Removes a member from the workspace. Minimum role: admin.
 * Same role hierarchy rules as PATCH apply — cannot remove equal/higher role.
 *
 * Side effect: a `member_left` WebSocket event fires with the removed user's
 * ID. The removed user's WebSocket connection is forcibly closed with 4003.
 *
 * On 403: insufficient role or trying to remove equal/higher role.
 * On 404: member not found.
 */
export async function removeMember(
  workspaceId: string,
  targetUserId: string,
  accessToken: string
): Promise<TeamsResult<null>> {
  return teamsFetch<null>(
    `/workspaces/${workspaceId}/members/${targetUserId}`,
    { method: "DELETE" },
    accessToken
  );
}

// ── DELETE /teams/workspaces/{workspace_id}/leave ────────────────────────────

/**
 * The authenticated user voluntarily leaves the workspace.
 *
 * AFTER 204: call POST /auth/refresh WITHOUT a workspace_id to re-scope the
 * token to the user's next available workspace. If no workspaces remain,
 * redirect to onboarding/workspace creation.
 *
 * On 400: user is the sole owner. Must transfer ownership before leaving.
 * On 404: user is not a member of this workspace.
 */
export async function leaveWorkspace(
  workspaceId: string,
  accessToken: string
): Promise<TeamsResult<null>> {
  return teamsFetch<null>(
    `/workspaces/${workspaceId}/leave`,
    { method: "DELETE" },
    accessToken
  );
}

// ── POST /teams/workspaces/{workspace_id}/transfer-ownership ─────────────────

export interface TransferOwnershipRequest {
  target_user_id: string; // UUID — must be an existing member
}

export interface TransferOwnershipResponse {
  transferred: boolean;
  workspace_id: string;
  new_owner: string; // UUID of the new owner
}

/**
 * Transfers workspace ownership to another existing member.
 * Minimum role: owner (only the current owner can call this).
 *
 * After this operation, the caller's role becomes `admin`. Refresh the token
 * and update local role state before re-rendering workspace settings UI.
 *
 * On 400: caller is not the owner, or target is not an existing member.
 */
export async function transferOwnership(
  workspaceId: string,
  body: TransferOwnershipRequest,
  accessToken: string
): Promise<TeamsResult<TransferOwnershipResponse>> {
  return teamsFetch<TransferOwnershipResponse>(
    `/workspaces/${workspaceId}/transfer-ownership`,
    { method: "POST", body: JSON.stringify(body) },
    accessToken
  );
}

// ─── 4. Invitations ───────────────────────────────────────────────────────────

// ── POST /teams/workspaces/{workspace_id}/invite ──────────────────────────────

export interface InviteMemberRequest {
  email: string;
  /**
   * The invited role must be strictly lower than the inviting actor's own role.
   * An admin cannot invite another admin.
   */
  role: Exclude<WorkspaceRole, "owner">;
}

/**
 * Invites a user by email. An invite email is sent automatically.
 * The invite link points to: {APP_BASE_URL}/invites/{token}/accept
 * Invites expire after 7 days.
 *
 * Before showing the invite form: compare current member count against
 * `MEMBER_LIMITS[billing_tier]`. Disable the button and show upgrade CTA
 * if at capacity — this returns 400 server-side if the limit is exceeded.
 *
 * Minimum role: admin.
 * Rate limit: 50 invites / hour / workspace+user combination.
 *
 * On 400: workspace at member capacity — show upgrade CTA.
 * On 403: inviting a role equal to or higher than actor's own role.
 * On 429 / 503: "Too many invites sent recently, try again shortly."
 */
export async function inviteMember(
  workspaceId: string,
  body: InviteMemberRequest,
  accessToken: string
): Promise<TeamsResult<Invitation>> {
  return teamsFetch<Invitation>(
    `/workspaces/${workspaceId}/invite`,
    { method: "POST", body: JSON.stringify(body) },
    accessToken
  );
}

// ── POST /teams/invites/{token}/accept ────────────────────────────────────────

export interface AcceptInviteResponse {
  workspace_id: string;
  role: WorkspaceRole;
}

/**
 * Accepts a workspace invitation. The authenticated user must match the
 * email the invite was sent to.
 *
 * Side effects:
 *   - A `member_joined` WebSocket event fires in the workspace.
 *   - A `team_invite_accepted` in-app notification is sent to other members.
 *   - If the user was previously unverified, they are automatically verified.
 *
 * AFTER 200: call POST /auth/refresh with the returned `workspace_id` to
 * scope the new token before navigating to the workspace dashboard.
 *
 * On 400 (covers): token not found, already accepted, expired, email mismatch.
 *   For email mismatch, show: "This invite was sent to a different email address.
 *   Please log in with that email to accept."
 */
export async function acceptInvite(
  token: string,
  accessToken: string
): Promise<TeamsResult<AcceptInviteResponse>> {
  return teamsFetch<AcceptInviteResponse>(
    `/invites/${token}/accept`,
    { method: "POST" },
    accessToken
  );
}

// ─── 5. Share Links ───────────────────────────────────────────────────────────

// ── POST /teams/workspaces/{workspace_id}/share-links ────────────────────────

export interface CreateShareLinkRequest {
  label?: string;           // max 120 chars; defaults to "Share link"
  expires_in_days?: number; // 1–365; omit or null for no expiry
  max_uses?: number;        // 1–100000; omit or null for unlimited
}

/**
 * Creates a read-only share link for the workspace. Minimum role: admin.
 *
 * The role is always `viewer` — immutable.
 * Display `share_url` with a copy-to-clipboard action immediately after creation.
 * Once `use_count` reaches `max_uses`, the link automatically stops working.
 *
 * The `token` in the 201 response is the only reference to it — subsequent
 * list calls will also include it, so it's not a one-time reveal.
 */
export async function createShareLink(
  workspaceId: string,
  body: CreateShareLinkRequest,
  accessToken: string
): Promise<TeamsResult<ShareLink>> {
  return teamsFetch<ShareLink>(
    `/workspaces/${workspaceId}/share-links`,
    { method: "POST", body: JSON.stringify(body) },
    accessToken
  );
}

// ── GET /teams/workspaces/{workspace_id}/share-links ─────────────────────────

export interface ListShareLinksResponse {
  share_links: ShareLink[];
}

/**
 * Lists all ACTIVE share links. Expired or max-use-exhausted links are not
 * returned. Minimum role: admin.
 */
export async function listShareLinks(
  workspaceId: string,
  accessToken: string
): Promise<TeamsResult<ListShareLinksResponse>> {
  return teamsFetch<ListShareLinksResponse>(
    `/workspaces/${workspaceId}/share-links`,
    { method: "GET" },
    accessToken
  );
}

// ── DELETE /teams/workspaces/{workspace_id}/share-links/{token} ──────────────

/**
 * Revokes a share link immediately. Minimum role: admin.
 *
 * Side effect: a `share_link_revoked` WebSocket event fires. Any session
 * authenticated via the revoked token receives close code 4003 immediately.
 *
 * Required before calling: confirmation dialog warning that active sessions
 * using this link will be disconnected immediately.
 *
 * On 404: share link not found or already revoked.
 */
export async function revokeShareLink(
  workspaceId: string,
  token: string,
  accessToken: string
): Promise<TeamsResult<null>> {
  return teamsFetch<null>(
    `/workspaces/${workspaceId}/share-links/${token}`,
    { method: "DELETE" },
    accessToken
  );
}

// ─── 6. WebSocket connection builder ─────────────────────────────────────────

/**
 * Returns the WebSocket URL for the workspace real-time channel.
 *
 * Both JWT access tokens and share link tokens are accepted as `token`.
 * Authentication is via query parameter — WebSocket protocol does not support
 * custom headers.
 *
 * Connection lifecycle:
 *   1. Connect on workspace dashboard load.
 *   2. On 4003 close: DO NOT reconnect. Redirect to workspace selector or login.
 *   3. On 1008 close: exponential backoff, min 5s before first retry.
 *   4. On other abnormal close (e.g. 1006): backoff from 2s, doubling, max 30s.
 *   5. Token expiry mid-connection: server keeps serving until natural close.
 *      Refresh proactively and reconnect BEFORE the token expires.
 *   6. Reconnecting is always safe — no query state is carried on the connection.
 *
 * Heartbeat: server sends `{ type: "ping" }` every ~30s. Respond with
 * `{ type: "pong" }`. Failure to respond does not immediately disconnect but
 * signals a degraded connection.
 *
 * schema_changed events: apply a minimum 250ms debounce before triggering
 * any HTTP refetch — this event fires rapidly during bulk operations.
 */
export function buildWorkspaceWsUrl(
  host: string,   // e.g. "app.calyphant.com" — no protocol
  workspaceId: string,
  token: string   // access token or share link token
): string {
  return `wss://${host}/api/v1/teams/workspaces/${workspaceId}/ws?token=${token}`;
}