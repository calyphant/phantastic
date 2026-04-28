import type { ApiClient } from "../client";
import type {
  ApiFailure,
  ApiResult,
  ShareLink,
  Workspace,
  WorkspaceMember,
  WorkspaceRole,
} from "../types";

export class TeamsApi {
  constructor(private client: ApiClient) {}

  listWorkspaces(): Promise<ApiResult<{ workspaces: Workspace[] }>> {
    return this.client.request("/teams/workspaces");
  }

  createWorkspace(name: string): Promise<ApiResult<Workspace>> {
    return this.client.request("/teams/workspaces", {
      method: "POST",
      body: { name },
      expectedStatuses: [201],
    });
  }

  deleteWorkspace(workspaceId: string): Promise<ApiResult<void>> {
    return this.client.request(`/teams/workspaces/${workspaceId}`, {
      method: "DELETE",
      responseType: "void",
      expectedStatuses: [204],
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
      expectedStatuses: [201],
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
      expectedStatuses: [204],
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
      expectedStatuses: [204],
    });
  }

  createShareLink(
    workspaceId: string,
    payload: { label?: string; expires_in_days?: number | null; max_uses?: number | null }
  ): Promise<ApiResult<ShareLink>> {
    return this.client.request(`/teams/workspaces/${workspaceId}/share-links`, {
      method: "POST",
      body: payload,
      expectedStatuses: [201],
    });
  }

  listShareLinks(workspaceId: string): Promise<ApiResult<{ share_links: ShareLink[] }>> {
    return this.client.request(`/teams/workspaces/${workspaceId}/share-links`);
  }

  revokeShareLink(workspaceId: string, token: string): Promise<ApiResult<void>> {
    return this.client.request(`/teams/workspaces/${workspaceId}/share-links/${token}`, {
      method: "DELETE",
      responseType: "void",
      expectedStatuses: [204],
    });
  }

  validateWorkspaceName(name: string): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    if (!name.trim()) errors.push("name is required.");
    if (name.length > 80) errors.push("name must be 80 characters or fewer.");
    return { valid: errors.length === 0, errors };
  }

  validateSubdomain(subdomain: string): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(subdomain)) {
      errors.push(
        "subdomain must be 3-63 chars, lowercase letters/numbers/hyphens, and cannot start or end with hyphen."
      );
    }
    return { valid: errors.length === 0, errors };
  }

  validateInviteInput(input: { email: string; role: WorkspaceRole }): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    const looksLikeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email);
    if (!looksLikeEmail) errors.push("email must be a valid email address.");
    if (!input.role) errors.push("role is required.");
    return { valid: errors.length === 0, errors };
  }

  validateShareLinkInput(input: {
    expires_in_days?: number | null;
    max_uses?: number | null;
  }): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    if (input.expires_in_days != null && input.expires_in_days <= 0) {
      errors.push("expires_in_days must be greater than 0 when provided.");
    }
    if (input.max_uses != null && input.max_uses <= 0) {
      errors.push("max_uses must be greater than 0 when provided.");
    }
    return { valid: errors.length === 0, errors };
  }

  classifyFailure(
    failure: ApiFailure
  ):
    | "not_found"
    | "insufficient_role"
    | "tier_limit"
    | "member_limit"
    | "rate_limited"
    | "invite_invalid"
    | "sole_owner_cannot_leave"
    | "validation_error"
    | "unknown" {
    if (failure.meta.status === 404) return "not_found";
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.meta.status === 422 || failure.meta.status === 400) return "validation_error";
    if (failure.meta.status === 403) return "insufficient_role";

    const message = `${failure.error.error} ${JSON.stringify(failure.error.detail ?? "")}`.toLowerCase();
    if (message.includes("workspace member limit")) return "member_limit";
    if (message.includes("team tier") || message.includes("not on team tier")) return "tier_limit";
    if (message.includes("invite") && (message.includes("expired") || message.includes("already"))) {
      return "invite_invalid";
    }
    if (message.includes("sole owner")) return "sole_owner_cannot_leave";

    return "unknown";
  }
}
