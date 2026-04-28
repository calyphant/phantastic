// src/lib/api/teams.ts
/**
 * Calyphant API — Teams & Workspaces
 *
 * Covers:
 *  - GET/POST /api/v1/teams/workspaces
 *  - DELETE /api/v1/teams/workspaces/:id
 *  - GET /api/v1/teams/workspaces/:id/members
 *  - POST /api/v1/teams/workspaces/:id/invite
 *  - POST /api/v1/teams/invites/:token/accept
 *  - PATCH /api/v1/teams/workspaces/:id/members/:user_id
 *  - DELETE /api/v1/teams/workspaces/:id/members/:user_id
 *  - DELETE /api/v1/teams/workspaces/:id/leave
 *  - GET/POST/DELETE /api/v1/teams/workspaces/:id/share-links
 */

import { get, post, patch, del } from './client.ts';

// ─── Shared types ─────────────────────────────────────────────────────────────

export type WorkspaceRole = 'viewer' | 'editor' | 'admin' | 'owner';

// ─── Workspaces ───────────────────────────────────────────────────────────────

export interface Workspace {
	id: string;
	name: string;
	slug: string;
	role: WorkspaceRole;
	created_at: string;
}

export interface WorkspaceListResponse {
	workspaces: Workspace[];
}

/** List all workspaces the current user belongs to. */
export function listWorkspaces(): Promise<WorkspaceListResponse> {
	return get<WorkspaceListResponse>('/api/v1/teams/workspaces');
}

export interface CreateWorkspaceInput {
	name: string;
}

export interface CreatedWorkspace {
	id: string;
	name: string;
	slug: string;
}

/** Create a new workspace. Caller automatically becomes the owner. */
export function createWorkspace(input: CreateWorkspaceInput): Promise<CreatedWorkspace> {
	return post<CreatedWorkspace>('/api/v1/teams/workspaces', input);
}

/**
 * Soft-delete a workspace (owner only).
 * Cascade-deletes all connections, migrations, and backups (204).
 */
export function deleteWorkspace(workspace_id: string): Promise<null> {
	return del<null>(`/api/v1/teams/workspaces/${workspace_id}`);
}

// ─── Members ──────────────────────────────────────────────────────────────────

export interface WorkspaceMember {
	user_id: string;
	role: WorkspaceRole;
	joined_at: string;
}

export interface MemberListResponse {
	members: WorkspaceMember[];
}

/** List all workspace members. Requires at least viewer role. */
export function listMembers(workspace_id: string): Promise<MemberListResponse> {
	return get<MemberListResponse>(`/api/v1/teams/workspaces/${workspace_id}/members`);
}

export interface UpdateMemberRoleInput {
	role: WorkspaceRole;
}

export interface UpdateMemberRoleResponse {
	updated: boolean;
}

/**
 * Change a member's role.
 * Requires admin+ and can only manage roles below your own.
 */
export function updateMemberRole(
	workspace_id: string,
	user_id: string,
	input: UpdateMemberRoleInput
): Promise<UpdateMemberRoleResponse> {
	return patch<UpdateMemberRoleResponse>(
		`/api/v1/teams/workspaces/${workspace_id}/members/${user_id}`,
		input
	);
}

/** Remove a member from the workspace. Requires admin+ (204). */
export function removeMember(workspace_id: string, user_id: string): Promise<null> {
	return del<null>(`/api/v1/teams/workspaces/${workspace_id}/members/${user_id}`);
}

/**
 * Leave a workspace voluntarily.
 * Owners cannot leave if they are the sole owner (204).
 */
export function leaveWorkspace(workspace_id: string): Promise<null> {
	return del<null>(`/api/v1/teams/workspaces/${workspace_id}/leave`);
}

// ─── Invites ──────────────────────────────────────────────────────────────────

export interface InviteMemberInput {
	email: string;
	role: WorkspaceRole;
}

export interface InviteResponse {
	token: string;
	email: string;
	expires_at: string;
}

/**
 * Invite a user by email. Requires admin or owner role.
 * Sends an invite email and returns the invite token (201).
 */
export function inviteMember(
	workspace_id: string,
	input: InviteMemberInput
): Promise<InviteResponse> {
	return post<InviteResponse>(`/api/v1/teams/workspaces/${workspace_id}/invite`, input);
}

export interface AcceptInviteResponse {
	workspace_id: string;
	role: WorkspaceRole;
}

/**
 * Accept a workspace invite.
 * Caller must be logged in with the invited email address.
 */
export function acceptInvite(token: string): Promise<AcceptInviteResponse> {
	return post<AcceptInviteResponse>(`/api/v1/teams/invites/${token}/accept`);
}

// ─── Share Links ──────────────────────────────────────────────────────────────

export interface ShareLink {
	id: string;
	token: string;
	label: string;
	share_url: string;
	role: 'viewer';
	expires_at: string | null;
	max_uses: number | null;
	use_count: number;
	created_at: string;
}

export interface CreateShareLinkInput {
	label: string;
	expires_in_days?: number; // omit for never-expiring
	max_uses?: number; // omit for unlimited
}

/**
 * Create a read-only share link (viewer access, no account required).
 * Requires admin+ (201).
 */
export function createShareLink(
	workspace_id: string,
	input: CreateShareLinkInput
): Promise<ShareLink> {
	return post<ShareLink>(`/api/v1/teams/workspaces/${workspace_id}/share-links`, input);
}

export interface ShareLinkListResponse {
	share_links: ShareLink[];
}

/** List all active share links. Requires admin+. */
export function listShareLinks(workspace_id: string): Promise<ShareLinkListResponse> {
	return get<ShareLinkListResponse>(`/api/v1/teams/workspaces/${workspace_id}/share-links`);
}

/** Revoke a share link immediately. Requires admin+ (204). */
export function revokeShareLink(workspace_id: string, token: string): Promise<null> {
	return del<null>(`/api/v1/teams/workspaces/${workspace_id}/share-links/${token}`);
}
