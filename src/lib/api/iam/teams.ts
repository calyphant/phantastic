import type { ApiClient } from "../client";
import type { ApiResult, ShareLink, Workspace, WorkspaceMember, WorkspaceRole } from "../types";

export class TeamsApi {
  constructor(private client: ApiClient) {}

  listWorkspaces(): Promise<ApiResult<{ workspaces: Workspace[] }>> {
    return this.client.request("/teams/workspaces");
  }

  createWorkspace(name: string): Promise<ApiResult<Workspace>> {
    return this.client.request("/teams/workspaces", { method: "POST", body: { name } });
  }

  deleteWorkspace(workspaceId: string): Promise<ApiResult<void>> {
    return this.client.request(`/teams/workspaces/${workspaceId}`, {
      method: "DELETE",
      responseType: "void",
    });
  }

  resolveSubdomain(
    workspaceId: string
  ): Promise<ApiResult<{ workspace_id: string; subdomain: string; redirect_url: string }>> {
    return this.client.request(`/teams/workspaces/${workspaceId}/resolve`);
  }

  setSubdomain(
    workspaceId: string,
    subdomain: string
  ): Promise<ApiResult<{ updated: boolean; subdomain: string }>> {
    return this.client.request(`/teams/workspaces/${workspaceId}/subdomain`, {
      method: "PATCH",
      body: { subdomain },
    });
  }

  listMembers(workspaceId: string): Promise<ApiResult<{ members: WorkspaceMember[] }>> {
    return this.client.request(`/teams/workspaces/${workspaceId}/members`);
  }

  invite(
    workspaceId: string,
    payload: { email: string; role: WorkspaceRole }
  ): Promise<ApiResult<{ token: string; email: string; expires_at: string }>> {
    return this.client.request(`/teams/workspaces/${workspaceId}/invite`, {
      method: "POST",
      body: payload,
    });
  }

  acceptInvite(token: string): Promise<ApiResult<{ workspace_id: string; role: WorkspaceRole }>> {
    return this.client.request(`/teams/invites/${token}/accept`, { method: "POST" });
  }

  updateMemberRole(
    workspaceId: string,
    targetUserId: string,
    role: WorkspaceRole
  ): Promise<ApiResult<{ updated: boolean }>> {
    return this.client.request(`/teams/workspaces/${workspaceId}/members/${targetUserId}`, {
      method: "PATCH",
      body: { role },
    });
  }

  removeMember(workspaceId: string, targetUserId: string): Promise<ApiResult<void>> {
    return this.client.request(`/teams/workspaces/${workspaceId}/members/${targetUserId}`, {
      method: "DELETE",
      responseType: "void",
    });
  }

  transferOwnership(
    workspaceId: string,
    target_user_id: string
  ): Promise<ApiResult<{ transferred: boolean; workspace_id: string; new_owner: string }>> {
    return this.client.request(`/teams/workspaces/${workspaceId}/transfer-ownership`, {
      method: "POST",
      body: { target_user_id },
    });
  }

  leaveWorkspace(workspaceId: string): Promise<ApiResult<void>> {
    return this.client.request(`/teams/workspaces/${workspaceId}/leave`, {
      method: "DELETE",
      responseType: "void",
    });
  }

  createShareLink(
    workspaceId: string,
    payload: { label?: string; expires_in_days?: number | null; max_uses?: number | null }
  ): Promise<ApiResult<ShareLink>> {
    return this.client.request(`/teams/workspaces/${workspaceId}/share-links`, {
      method: "POST",
      body: payload,
    });
  }

  listShareLinks(workspaceId: string): Promise<ApiResult<{ share_links: ShareLink[] }>> {
    return this.client.request(`/teams/workspaces/${workspaceId}/share-links`);
  }

  revokeShareLink(workspaceId: string, token: string): Promise<ApiResult<void>> {
    return this.client.request(`/teams/workspaces/${workspaceId}/share-links/${token}`, {
      method: "DELETE",
      responseType: "void",
    });
  }
}
