import type { ApiClient } from "../client";
import type {
  ApiFailure,
  ApiResult,
  ShareLink,
  TeamAcceptInviteResponse,
  TeamFailureKind,
  TeamInviteRequest,
  TeamInviteResponse,
  TeamMembersResponse,
  TeamShareLinkCreateRequest,
  TeamShareLinksResponse,
  TeamTransferOwnershipRequest,
  TeamTransferOwnershipResponse,
  TeamUpdateMemberRoleRequest,
  TeamUpdateMemberRoleResponse,
  TeamValidationResult,
  TeamWorkspaceCreateRequest,
  TeamWorkspaceResolveResponse,
  TeamWorkspacesResponse,
  TeamWorkspaceSubdomainRequest,
  TeamWorkspaceSubdomainResponse,
  Workspace,
  WorkspaceRole,
} from "../types";

export type {
  TeamAcceptInviteResponse,
  TeamFailureKind,
  TeamInviteRequest,
  TeamInviteResponse,
  TeamMembersResponse,
  TeamShareLinkCreateRequest,
  TeamShareLinksResponse,
  TeamTransferOwnershipRequest,
  TeamTransferOwnershipResponse,
  TeamUpdateMemberRoleRequest,
  TeamUpdateMemberRoleResponse,
  TeamValidationResult,
  TeamWorkspaceCreateRequest,
  TeamWorkspaceResolveResponse,
  TeamWorkspacesResponse,
  TeamWorkspaceSubdomainRequest,
  TeamWorkspaceSubdomainResponse,
} from "../types";

function pathPart(value: string): string {
  return encodeURIComponent(value);
}

const WORKSPACE_ROLES: readonly WorkspaceRole[] = ["owner", "admin", "editor", "viewer"];

export class TeamsApi {
  constructor(private client: ApiClient) {}

  listWorkspaces(): Promise<ApiResult<TeamWorkspacesResponse>> {
    return this.client.request("/teams/workspaces");
  }

  createWorkspace(name: string): Promise<ApiResult<Workspace>> {
    const body: TeamWorkspaceCreateRequest = { name };
    return this.client.request("/teams/workspaces", {
      method: "POST",
      body,
      expectedStatuses: [201],
    });
  }

  deleteWorkspace(workspaceId: string): Promise<ApiResult<void>> {
    return this.client.request(`/teams/workspaces/${pathPart(workspaceId)}`, {
      method: "DELETE",
      responseType: "void",
      expectedStatuses: [204],
    });
  }

  resolveSubdomain(workspaceId: string): Promise<ApiResult<TeamWorkspaceResolveResponse>> {
    return this.client.request(`/teams/workspaces/${pathPart(workspaceId)}/resolve`);
  }

  setSubdomain(
    workspaceId: string,
    subdomain: string
  ): Promise<ApiResult<TeamWorkspaceSubdomainResponse>> {
    const body: TeamWorkspaceSubdomainRequest = { subdomain };
    return this.client.request(`/teams/workspaces/${pathPart(workspaceId)}/subdomain`, {
      method: "PATCH",
      body,
    });
  }

  listMembers(workspaceId: string): Promise<ApiResult<TeamMembersResponse>> {
    return this.client.request(`/teams/workspaces/${pathPart(workspaceId)}/members`);
  }

  invite(workspaceId: string, payload: TeamInviteRequest): Promise<ApiResult<TeamInviteResponse>> {
    return this.client.request(`/teams/workspaces/${pathPart(workspaceId)}/invite`, {
      method: "POST",
      body: payload,
      expectedStatuses: [201],
    });
  }

  acceptInvite(token: string): Promise<ApiResult<TeamAcceptInviteResponse>> {
    return this.client.request(`/teams/invites/${pathPart(token)}/accept`, { method: "POST" });
  }

  updateMemberRole(
    workspaceId: string,
    targetUserId: string,
    role: WorkspaceRole
  ): Promise<ApiResult<TeamUpdateMemberRoleResponse>> {
    const body: TeamUpdateMemberRoleRequest = { role };
    return this.client.request(
      `/teams/workspaces/${pathPart(workspaceId)}/members/${pathPart(targetUserId)}`,
      {
        method: "PATCH",
        body,
      }
    );
  }

  removeMember(workspaceId: string, targetUserId: string): Promise<ApiResult<void>> {
    return this.client.request(
      `/teams/workspaces/${pathPart(workspaceId)}/members/${pathPart(targetUserId)}`,
      {
        method: "DELETE",
        responseType: "void",
        expectedStatuses: [204],
      }
    );
  }

  transferOwnership(
    workspaceId: string,
    target_user_id: string
  ): Promise<ApiResult<TeamTransferOwnershipResponse>> {
    const body: TeamTransferOwnershipRequest = { target_user_id };
    return this.client.request(`/teams/workspaces/${pathPart(workspaceId)}/transfer-ownership`, {
      method: "POST",
      body,
    });
  }

  leaveWorkspace(workspaceId: string): Promise<ApiResult<void>> {
    return this.client.request(`/teams/workspaces/${pathPart(workspaceId)}/leave`, {
      method: "DELETE",
      responseType: "void",
      expectedStatuses: [204],
    });
  }

  createShareLink(
    workspaceId: string,
    payload: TeamShareLinkCreateRequest
  ): Promise<ApiResult<ShareLink>> {
    return this.client.request(`/teams/workspaces/${pathPart(workspaceId)}/share-links`, {
      method: "POST",
      body: payload,
      expectedStatuses: [201],
    });
  }

  listShareLinks(workspaceId: string): Promise<ApiResult<TeamShareLinksResponse>> {
    return this.client.request(`/teams/workspaces/${pathPart(workspaceId)}/share-links`);
  }

  revokeShareLink(workspaceId: string, token: string): Promise<ApiResult<void>> {
    return this.client.request(
      `/teams/workspaces/${pathPart(workspaceId)}/share-links/${pathPart(token)}`,
      {
        method: "DELETE",
        responseType: "void",
        expectedStatuses: [204],
      }
    );
  }

  validateWorkspaceName(name: string): TeamValidationResult {
    const errors: string[] = [];
    if (!name.trim()) errors.push("name is required.");
    if (name.length > 80) errors.push("name must be 80 characters or fewer.");
    return { valid: errors.length === 0, errors };
  }

  validateSubdomain(subdomain: string): TeamValidationResult {
    const errors: string[] = [];
    if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(subdomain)) {
      errors.push(
        "subdomain must be 3-63 chars, lowercase letters/numbers/hyphens, and cannot start or end with hyphen."
      );
    }
    return { valid: errors.length === 0, errors };
  }

  validateInviteInput(input: TeamInviteRequest): TeamValidationResult {
    const errors: string[] = [];
    const looksLikeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email);
    if (!looksLikeEmail) errors.push("email must be a valid email address.");
    if (!WORKSPACE_ROLES.includes(input.role)) errors.push("role must be a valid workspace role.");
    return { valid: errors.length === 0, errors };
  }

  validateShareLinkInput(input: TeamShareLinkCreateRequest): TeamValidationResult {
    const errors: string[] = [];
    if (input.label != null && input.label.length > 100) {
      errors.push("label must be 100 characters or fewer.");
    }
    if (input.expires_in_days != null && input.expires_in_days <= 0) {
      errors.push("expires_in_days must be greater than 0 when provided.");
    }
    if (input.max_uses != null && input.max_uses <= 0) {
      errors.push("max_uses must be greater than 0 when provided.");
    }
    return { valid: errors.length === 0, errors };
  }

  classifyFailure(failure: ApiFailure): TeamFailureKind {
    if (failure.meta.status === 404) return "not_found";
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.meta.status === 422 || failure.meta.status === 400) return "validation_error";
    if (failure.meta.status === 403) return "insufficient_role";

    const errorCode = failure.error.code.toUpperCase();
    if (errorCode === "TIER_LIMIT_EXCEEDED") return "tier_limit";
    if (errorCode === "MEMBER_LIMIT_EXCEEDED") return "member_limit";
    if (errorCode === "INVITE_INVALID") return "invite_invalid";
    if (errorCode === "SOLE_OWNER_CANNOT_LEAVE") return "sole_owner_cannot_leave";

    const message =
      `${failure.error.error} ${JSON.stringify(failure.error.detail ?? "")}`.toLowerCase();
    if (message.includes("workspace member limit")) return "member_limit";
    if (message.includes("team tier") || message.includes("not on team tier")) return "tier_limit";
    if (
      message.includes("invite") &&
      (message.includes("expired") || message.includes("already"))
    ) {
      return "invite_invalid";
    }
    if (message.includes("sole owner")) return "sole_owner_cannot_leave";

    return "unknown";
  }
}
