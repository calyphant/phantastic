/**
 * src/lib/api/teams.ts
 *
 * Workspace and team management endpoints.
 *
 * Role hierarchy (highest → lowest): owner > admin > editor > viewer
 * Rules:
 *   - Only `admin`+ can invite members.
 *   - You cannot invite someone to a role >= your own.
 *   - Only `owner` can delete a workspace.
 *   - Owner must transfer ownership before leaving if they are the sole owner.
 *
 * Share links:
 *   - Created by `admin`+.
 *   - Grant read-only `viewer` access — no account required.
 *   - Revoking a share link broadcasts `share_link_revoked` via WebSocket.
 *     Open sockets using that token are closed with code 4003.
 */

import { apiCall } from "./transport.js";
import type { ApiResult, RequestOptions } from "./transport.js";
import type {
  WorkspaceSummary,
  WorkspacesResponse,
  CreateWorkspaceParams,
  WorkspaceMembersResponse,
  InviteMemberParams,
  InviteResponse,
  AcceptInviteResponse,
  ShareLink,
  CreateShareLinkParams,
} from "./types.js";

type AuthOpts = Pick<RequestOptions, "token" | "fetchImpl">;

// ─── Workspaces ───────────────────────────────────────────────────────────────

export function listWorkspaces(opts: AuthOpts): Promise<ApiResult<WorkspacesResponse>> {
  return apiCall("/teams/workspaces", opts);
}

export function createWorkspace(
  params: CreateWorkspaceParams,
  opts: AuthOpts
): Promise<ApiResult<WorkspaceSummary>> {
  return apiCall("/teams/workspaces", { method: "POST", body: params, ...opts });
}

/** Soft-delete. Only owner can do this. Broadcasts `workspace_deleted` WS event. */
export function deleteWorkspace(
  workspaceId: string,
  opts: AuthOpts
): Promise<ApiResult<undefined>> {
  return apiCall(`/teams/workspaces/${workspaceId}`, { method: "DELETE", ...opts });
}

export function resolveSubdomain(
  workspaceId: string,
  opts: AuthOpts
): Promise<ApiResult<{ workspace_id: string; subdomain: string; redirect_url: string }>> {
  return apiCall(`/teams/workspaces/${workspaceId}/resolve`, opts);
}

export function setSubdomain(
  workspaceId: string,
  subdomain: string,
  opts: AuthOpts
): Promise<ApiResult<{ updated: boolean; subdomain: string }>> {
  return apiCall(`/teams/workspaces/${workspaceId}/subdomain`, {
    method: "PATCH",
    body: { subdomain },
    ...opts,
  });
}

// ─── Members ─────────────────────────────────────────────────────────────────

export function listMembers(
  workspaceId: string,
  opts: AuthOpts
): Promise<ApiResult<WorkspaceMembersResponse>> {
  return apiCall(`/teams/workspaces/${workspaceId}/members`, opts);
}

export function inviteMember(
  workspaceId: string,
  params: InviteMemberParams,
  opts: AuthOpts
): Promise<ApiResult<InviteResponse>> {
  return apiCall(`/teams/workspaces/${workspaceId}/invite`, {
    method: "POST",
    body: params,
    ...opts,
  });
}

export function acceptInvite(
  inviteToken: string,
  opts: AuthOpts
): Promise<ApiResult<AcceptInviteResponse>> {
  return apiCall(`/teams/invites/${inviteToken}/accept`, { method: "POST", ...opts });
}

export function updateMemberRole(
  workspaceId: string,
  targetUserId: string,
  role: string,
  opts: AuthOpts
): Promise<ApiResult<{ updated: boolean }>> {
  return apiCall(`/teams/workspaces/${workspaceId}/members/${targetUserId}`, {
    method: "PATCH",
    body: { role },
    ...opts,
  });
}

export function removeMember(
  workspaceId: string,
  targetUserId: string,
  opts: AuthOpts
): Promise<ApiResult<undefined>> {
  return apiCall(`/teams/workspaces/${workspaceId}/members/${targetUserId}`, {
    method: "DELETE",
    ...opts,
  });
}

export function transferOwnership(
  workspaceId: string,
  targetUserId: string,
  opts: AuthOpts
): Promise<ApiResult<{ transferred: boolean; workspace_id: string; new_owner: string }>> {
  return apiCall(`/teams/workspaces/${workspaceId}/transfer-ownership`, {
    method: "POST",
    body: { target_user_id: targetUserId },
    ...opts,
  });
}

/** Owner must transfer ownership first if sole owner. */
export function leaveWorkspace(
  workspaceId: string,
  opts: AuthOpts
): Promise<ApiResult<undefined>> {
  return apiCall(`/teams/workspaces/${workspaceId}/leave`, { method: "DELETE", ...opts });
}

// ─── Share Links ──────────────────────────────────────────────────────────────

export function listShareLinks(
  workspaceId: string,
  opts: AuthOpts
): Promise<ApiResult<ShareLink[]>> {
  return apiCall(`/teams/workspaces/${workspaceId}/share-links`, opts);
}

export function createShareLink(
  workspaceId: string,
  params: CreateShareLinkParams,
  opts: AuthOpts
): Promise<ApiResult<ShareLink>> {
  return apiCall(`/teams/workspaces/${workspaceId}/share-links`, {
    method: "POST",
    body: params,
    ...opts,
  });
}

/**
 * Revoke a share link. Broadcasts `share_link_revoked` WS event.
 * Any open sockets using this token are closed with code 4003.
 */
export function revokeShareLink(
  workspaceId: string,
  linkToken: string,
  opts: AuthOpts
): Promise<ApiResult<undefined>> {
  return apiCall(`/teams/workspaces/${workspaceId}/share-links/${linkToken}`, {
    method: "DELETE",
    ...opts,
  });
}
