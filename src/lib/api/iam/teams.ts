import { detailText } from "../errors";
import type {
  ApiFailure,
  ApiResult,
  TeamsAcceptInviteFailureType,
  TeamsAcceptInviteResponse,
  TeamsAccountAuthFailureType,
  TeamsCreateWorkspaceFailureType,
  TeamsCreateWorkspaceRequest,
  TeamsCreateWorkspaceResponse,
  TeamsCreateWorkspaceShareLinkFailureType,
  TeamsCreateWorkspaceShareLinkRequest,
  TeamsCreateWorkspaceShareLinkResponse,
  TeamsDeleteWorkspaceFailureType,
  TeamsInviteWorkspaceMemberFailureType,
  TeamsInviteWorkspaceMemberRequest,
  TeamsInviteWorkspaceMemberResponse,
  TeamsLeaveWorkspaceFailureType,
  TeamsListWorkspaceMembersFailureType,
  TeamsListWorkspaceMembersResponse,
  TeamsListWorkspaceShareLinksFailureType,
  TeamsListWorkspaceShareLinksResponse,
  TeamsListWorkspacesFailureType,
  TeamsListWorkspacesResponse,
  TeamsRemoveWorkspaceMemberFailureType,
  TeamsRedeemShareLinkFailureType,
  TeamsRedeemShareLinkRequest,
  TeamsRedeemShareLinkResponse,
  TeamsRedeemWorkspaceShareLinkFailureType,
  TeamsRevokeWorkspaceShareLinkFailureType,
  TeamsTransferWorkspaceOwnershipFailureType,
  TeamsTransferWorkspaceOwnershipRequest,
  TeamsTransferWorkspaceOwnershipResponse,
  TeamsWorkspaceWebSocketCloseType,
  TeamsResolveWorkspaceFailureType,
  TeamsResolveWorkspaceResponse,
  TeamsUpdateWorkspaceMemberRoleFailureType,
  TeamsUpdateWorkspaceMemberRoleRequest,
  TeamsUpdateWorkspaceMemberRoleResponse,
  TeamsUpdateWorkspaceSubdomainFailureType,
  TeamsUpdateWorkspaceSubdomainRequest,
  TeamsUpdateWorkspaceSubdomainResponse,
  TeamsGetWorkspaceSecurityPolicyFailureType,
  TeamsUpdateWorkspaceSecurityPolicyFailureType,
  TeamsUpdateWorkspaceSecurityPolicyRequest,
  TeamsUpdateWorkspaceSecurityPolicyResponse,
  TeamsWorkspaceCaBundleDeleteFailureType,
  TeamsWorkspaceCaBundleResponse,
  TeamsWorkspaceCaBundleUploadFailureType,
  TeamsWorkspaceCaBundleUploadRequest,
  TeamsWorkspaceSecurityPolicyResponse,
  ValidationResult,
} from "../types";
import type { ApiClient } from "../client";

const TEAMS_BASE = "/teams";
const WORKSPACE_NAME_MAX_LENGTH = 120;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SUBDOMAIN_MIN_LENGTH = 3;
const SUBDOMAIN_MAX_LENGTH = 48;
const INVITE_EMAIL_MAX_LENGTH = 255;
const SHARE_LINK_LABEL_MAX_LENGTH = 120;
const SHARE_LINK_EXPIRES_IN_DAYS_MIN = 1;
const SHARE_LINK_EXPIRES_IN_DAYS_MAX = 365;
const SHARE_LINK_MAX_USES_MIN = 1;
const SHARE_LINK_MAX_USES_MAX = 100000;
const SHARE_LINK_IDEMPOTENCY_KEY_MAX_LENGTH = 160;
const SHARE_LINK_GUEST_SESSION_TOKEN_MAX_LENGTH = 256;
const HTTP_HEADER_VALUE_PATTERN = /^[\t\x20-\x7e\x80-\xff]*$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const WORKSPACE_ROLES = new Set(["owner", "admin", "editor", "viewer"]);

export class TeamsApi {
  constructor(private readonly client: ApiClient) {}

  listWorkspaces(
    interactiveAccessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<TeamsListWorkspacesResponse>> {
    return this.client.request<TeamsListWorkspacesResponse>(`${TEAMS_BASE}/workspaces`, {
      method: "GET",
      token: interactiveAccessToken,
      auth: interactiveAccessToken === undefined,
      signal,
      expectedStatuses: [200],
    });
  }

  createWorkspace(
    body: TeamsCreateWorkspaceRequest,
    interactiveAccessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<TeamsCreateWorkspaceResponse>> {
    const validation = this.validateCreateWorkspaceInput(body);
    if (!validation.valid) {
      return Promise.resolve(validationFailure<TeamsCreateWorkspaceResponse>(validation.errors));
    }

    return this.client.request<TeamsCreateWorkspaceResponse>(`${TEAMS_BASE}/workspaces`, {
      method: "POST",
      body,
      token: interactiveAccessToken,
      auth: interactiveAccessToken === undefined,
      signal,
      expectedStatuses: [201],
    });
  }

  resolveWorkspace(
    workspaceId: string,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<TeamsResolveWorkspaceResponse>> {
    const validation = this.validateWorkspaceIdInput(workspaceId);
    if (!validation.valid) {
      return Promise.resolve(validationFailure<TeamsResolveWorkspaceResponse>(validation.errors));
    }

    return this.client.request<TeamsResolveWorkspaceResponse>(
      `${TEAMS_BASE}/workspaces/${encodeURIComponent(workspaceId)}/resolve`,
      {
        method: "GET",
        token: credential,
        auth: credential === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  updateWorkspaceSubdomain(
    workspaceId: string,
    body: TeamsUpdateWorkspaceSubdomainRequest = {},
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<TeamsUpdateWorkspaceSubdomainResponse>> {
    const validation = mergeValidationResults(
      this.validateWorkspaceIdInput(workspaceId),
      this.validateUpdateWorkspaceSubdomainInput(body)
    );
    if (!validation.valid) {
      return Promise.resolve(
        validationFailure<TeamsUpdateWorkspaceSubdomainResponse>(validation.errors)
      );
    }

    return this.client.request<TeamsUpdateWorkspaceSubdomainResponse>(
      `${TEAMS_BASE}/workspaces/${encodeURIComponent(workspaceId)}/subdomain`,
      {
        method: "PATCH",
        body,
        token: credential,
        auth: credential === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  getWorkspaceSecurityPolicy(
    workspaceId: string,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<TeamsWorkspaceSecurityPolicyResponse>> {
    const validation = this.validateWorkspaceIdInput(workspaceId);
    if (!validation.valid) {
      return Promise.resolve(
        validationFailure<TeamsWorkspaceSecurityPolicyResponse>(validation.errors)
      );
    }

    return this.client.request<TeamsWorkspaceSecurityPolicyResponse>(
      `${TEAMS_BASE}/workspaces/${encodeURIComponent(workspaceId)}/security-policy`,
      {
        method: "GET",
        token: credential,
        auth: credential === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  updateWorkspaceSecurityPolicy(
    workspaceId: string,
    body: TeamsUpdateWorkspaceSecurityPolicyRequest,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<TeamsUpdateWorkspaceSecurityPolicyResponse>> {
    const validation = mergeValidationResults(
      this.validateWorkspaceIdInput(workspaceId),
      this.validateUpdateWorkspaceSecurityPolicyInput(body)
    );
    if (!validation.valid) {
      return Promise.resolve(
        validationFailure<TeamsUpdateWorkspaceSecurityPolicyResponse>(validation.errors)
      );
    }

    return this.client.request<TeamsUpdateWorkspaceSecurityPolicyResponse>(
      `${TEAMS_BASE}/workspaces/${encodeURIComponent(workspaceId)}/security-policy`,
      {
        method: "PATCH",
        body,
        token: credential,
        auth: credential === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  uploadWorkspaceCaBundle(
    workspaceId: string,
    body: TeamsWorkspaceCaBundleUploadRequest,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<TeamsWorkspaceCaBundleResponse>> {
    const validation = mergeValidationResults(
      this.validateWorkspaceIdInput(workspaceId),
      this.validateWorkspaceCaBundleUploadInput(body)
    );
    if (!validation.valid) {
      return Promise.resolve(validationFailure<TeamsWorkspaceCaBundleResponse>(validation.errors));
    }

    return this.client.request<TeamsWorkspaceCaBundleResponse>(
      `${TEAMS_BASE}/workspaces/${encodeURIComponent(workspaceId)}/ca-bundle`,
      {
        method: "POST",
        body,
        token: credential,
        auth: credential === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  deleteWorkspaceCaBundle(
    workspaceId: string,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<TeamsWorkspaceCaBundleResponse>> {
    const validation = this.validateWorkspaceIdInput(workspaceId);
    if (!validation.valid) {
      return Promise.resolve(validationFailure<TeamsWorkspaceCaBundleResponse>(validation.errors));
    }

    return this.client.request<TeamsWorkspaceCaBundleResponse>(
      `${TEAMS_BASE}/workspaces/${encodeURIComponent(workspaceId)}/ca-bundle`,
      {
        method: "DELETE",
        token: credential,
        auth: credential === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  deleteWorkspace(
    workspaceId: string,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<void>> {
    const validation = this.validateWorkspaceIdInput(workspaceId);
    if (!validation.valid) {
      return Promise.resolve(validationFailure<void>(validation.errors));
    }

    return this.client.request<void>(
      `${TEAMS_BASE}/workspaces/${encodeURIComponent(workspaceId)}`,
      {
        method: "DELETE",
        token: credential,
        auth: credential === undefined,
        signal,
        expectedStatuses: [204],
      }
    );
  }

  listWorkspaceMembers(
    workspaceId: string,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<TeamsListWorkspaceMembersResponse>> {
    const validation = this.validateWorkspaceIdInput(workspaceId);
    if (!validation.valid) {
      return Promise.resolve(
        validationFailure<TeamsListWorkspaceMembersResponse>(validation.errors)
      );
    }

    return this.client.request<TeamsListWorkspaceMembersResponse>(
      `${TEAMS_BASE}/workspaces/${encodeURIComponent(workspaceId)}/members`,
      {
        method: "GET",
        token: credential,
        auth: credential === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  inviteWorkspaceMember(
    workspaceId: string,
    body: TeamsInviteWorkspaceMemberRequest,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<TeamsInviteWorkspaceMemberResponse>> {
    const validation = mergeValidationResults(
      this.validateWorkspaceIdInput(workspaceId),
      this.validateInviteWorkspaceMemberInput(body)
    );
    if (!validation.valid) {
      return Promise.resolve(
        validationFailure<TeamsInviteWorkspaceMemberResponse>(validation.errors)
      );
    }

    return this.client.request<TeamsInviteWorkspaceMemberResponse>(
      `${TEAMS_BASE}/workspaces/${encodeURIComponent(workspaceId)}/invite`,
      {
        method: "POST",
        body,
        token: credential,
        auth: credential === undefined,
        signal,
        expectedStatuses: [201],
      }
    );
  }

  acceptInvite(
    inviteToken: string,
    interactiveAccessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<TeamsAcceptInviteResponse>> {
    const validation = this.validateInviteTokenInput(inviteToken);
    if (!validation.valid) {
      return Promise.resolve(validationFailure<TeamsAcceptInviteResponse>(validation.errors));
    }

    return this.client.request<TeamsAcceptInviteResponse>(
      `${TEAMS_BASE}/invites/${encodeURIComponent(inviteToken)}/accept`,
      {
        method: "POST",
        token: interactiveAccessToken,
        auth: interactiveAccessToken === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  updateWorkspaceMemberRole(
    workspaceId: string,
    targetUserId: string,
    body: TeamsUpdateWorkspaceMemberRoleRequest,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<TeamsUpdateWorkspaceMemberRoleResponse>> {
    const validation = mergeValidationResults(
      this.validateWorkspaceIdInput(workspaceId),
      this.validateTargetUserIdInput(targetUserId),
      this.validateUpdateWorkspaceMemberRoleInput(body)
    );
    if (!validation.valid) {
      return Promise.resolve(
        validationFailure<TeamsUpdateWorkspaceMemberRoleResponse>(validation.errors)
      );
    }

    return this.client.request<TeamsUpdateWorkspaceMemberRoleResponse>(
      `${TEAMS_BASE}/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(targetUserId)}`,
      {
        method: "PATCH",
        body,
        token: credential,
        auth: credential === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  removeWorkspaceMember(
    workspaceId: string,
    targetUserId: string,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<void>> {
    const validation = mergeValidationResults(
      this.validateWorkspaceIdInput(workspaceId),
      this.validateTargetUserIdInput(targetUserId)
    );
    if (!validation.valid) {
      return Promise.resolve(validationFailure<void>(validation.errors));
    }

    return this.client.request<void>(
      `${TEAMS_BASE}/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(targetUserId)}`,
      {
        method: "DELETE",
        token: credential,
        auth: credential === undefined,
        signal,
        expectedStatuses: [204],
      }
    );
  }

  transferWorkspaceOwnership(
    workspaceId: string,
    body: TeamsTransferWorkspaceOwnershipRequest,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<TeamsTransferWorkspaceOwnershipResponse>> {
    const validation = mergeValidationResults(
      this.validateWorkspaceIdInput(workspaceId),
      this.validateTransferWorkspaceOwnershipInput(body)
    );
    if (!validation.valid) {
      return Promise.resolve(
        validationFailure<TeamsTransferWorkspaceOwnershipResponse>(validation.errors)
      );
    }

    return this.client.request<TeamsTransferWorkspaceOwnershipResponse>(
      `${TEAMS_BASE}/workspaces/${encodeURIComponent(workspaceId)}/transfer-ownership`,
      {
        method: "POST",
        body,
        token: credential,
        auth: credential === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  leaveWorkspace(
    workspaceId: string,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<void>> {
    const validation = this.validateWorkspaceIdInput(workspaceId);
    if (!validation.valid) {
      return Promise.resolve(validationFailure<void>(validation.errors));
    }

    return this.client.request<void>(
      `${TEAMS_BASE}/workspaces/${encodeURIComponent(workspaceId)}/leave`,
      {
        method: "DELETE",
        token: credential,
        auth: credential === undefined,
        signal,
        expectedStatuses: [204],
      }
    );
  }

  createWorkspaceShareLink(
    workspaceId: string,
    body: TeamsCreateWorkspaceShareLinkRequest = {},
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<TeamsCreateWorkspaceShareLinkResponse>> {
    const requestBody = omitUndefinedFields(body);
    const validation = mergeValidationResults(
      this.validateWorkspaceIdInput(workspaceId),
      this.validateCreateWorkspaceShareLinkInput(requestBody)
    );
    if (!validation.valid) {
      return Promise.resolve(
        validationFailure<TeamsCreateWorkspaceShareLinkResponse>(validation.errors)
      );
    }

    return this.client.request<TeamsCreateWorkspaceShareLinkResponse>(
      `${TEAMS_BASE}/workspaces/${encodeURIComponent(workspaceId)}/share-links`,
      {
        method: "POST",
        body: requestBody,
        token: credential,
        auth: credential === undefined,
        signal,
        expectedStatuses: [201],
      }
    );
  }

  listWorkspaceShareLinks(
    workspaceId: string,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<TeamsListWorkspaceShareLinksResponse>> {
    const validation = this.validateWorkspaceIdInput(workspaceId);
    if (!validation.valid) {
      return Promise.resolve(
        validationFailure<TeamsListWorkspaceShareLinksResponse>(validation.errors)
      );
    }

    return this.client.request<TeamsListWorkspaceShareLinksResponse>(
      `${TEAMS_BASE}/workspaces/${encodeURIComponent(workspaceId)}/share-links`,
      {
        method: "GET",
        token: credential,
        auth: credential === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  revokeWorkspaceShareLink(
    workspaceId: string,
    shareLinkToken: string,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<void>> {
    const validation = mergeValidationResults(
      this.validateWorkspaceIdInput(workspaceId),
      this.validateShareLinkTokenInput(shareLinkToken)
    );
    if (!validation.valid) {
      return Promise.resolve(validationFailure<void>(validation.errors));
    }

    return this.client.request<void>(
      `${TEAMS_BASE}/workspaces/${encodeURIComponent(workspaceId)}/share-links/${encodeURIComponent(shareLinkToken)}`,
      {
        method: "DELETE",
        token: credential,
        auth: credential === undefined,
        signal,
        expectedStatuses: [204],
      }
    );
  }

  redeemShareLink(
    shareLinkToken: string,
    body?: TeamsRedeemShareLinkRequest,
    idempotencyKey?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<TeamsRedeemShareLinkResponse>> {
    const validation = mergeValidationResults(
      this.validateShareLinkTokenInput(shareLinkToken),
      this.validateRedeemShareLinkInput(body),
      this.validateShareLinkIdempotencyKeyInput(idempotencyKey)
    );
    if (!validation.valid) {
      return Promise.resolve(validationFailure<TeamsRedeemShareLinkResponse>(validation.errors));
    }

    const headers = new Headers();
    const normalizedIdempotencyKey = normalizeOptionalHeaderValue(idempotencyKey);
    if (normalizedIdempotencyKey) {
      headers.set("Idempotency-Key", normalizedIdempotencyKey);
    }

    return this.client.request<TeamsRedeemShareLinkResponse>(
      `${TEAMS_BASE}/share-links/${encodeURIComponent(shareLinkToken)}/redeem`,
      {
        method: "POST",
        body,
        headers,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  redeemWorkspaceShareLink(
    workspaceId: string,
    shareLinkToken: string,
    idempotencyKey?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<TeamsRedeemShareLinkResponse>> {
    const validation = mergeValidationResults(
      this.validateWorkspaceIdInput(workspaceId),
      this.validateShareLinkTokenInput(shareLinkToken),
      this.validateShareLinkIdempotencyKeyInput(idempotencyKey)
    );
    if (!validation.valid) {
      return Promise.resolve(validationFailure<TeamsRedeemShareLinkResponse>(validation.errors));
    }

    const headers = new Headers();
    const normalizedIdempotencyKey = normalizeOptionalHeaderValue(idempotencyKey);
    if (normalizedIdempotencyKey) {
      headers.set("Idempotency-Key", normalizedIdempotencyKey);
    }

    return this.client.request<TeamsRedeemShareLinkResponse>(
      `${TEAMS_BASE}/workspaces/${encodeURIComponent(workspaceId)}/share-links/${encodeURIComponent(shareLinkToken)}/redeem`,
      {
        method: "POST",
        headers,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  workspaceWebSocketUrl(workspaceId: string, token: string): ApiResult<string> {
    const validation = mergeValidationResults(
      this.validateWorkspaceIdInput(workspaceId),
      this.validateWorkspaceWebSocketTokenInput(token)
    );
    if (!validation.valid) {
      return validationFailure<string>(validation.errors);
    }

    const httpUrl = this.client.url(
      `${TEAMS_BASE}/workspaces/${encodeURIComponent(workspaceId)}/ws`
    );
    const wsUrl = websocketUrlFromHttpUrl(httpUrl);
    const url = new URL(wsUrl);
    url.searchParams.set("token", token);

    return {
      ok: true,
      data: url.toString(),
      meta: { status: 200, headers: new Headers(), contentType: "text/plain" },
    };
  }

  openWorkspaceWebSocket(
    workspaceId: string,
    token: string,
    protocols?: string | string[],
    webSocketConstructor?: typeof WebSocket | null
  ): ApiResult<WebSocket> {
    const url = this.workspaceWebSocketUrl(workspaceId, token);
    if (!url.ok) return url;

    const WebSocketConstructor =
      webSocketConstructor ??
      (typeof globalThis.WebSocket === "undefined" ? null : globalThis.WebSocket);
    if (!WebSocketConstructor) {
      return validationFailure<WebSocket>(["WebSocket is not available"]);
    }

    return {
      ok: true,
      data: new WebSocketConstructor(url.data, protocols),
      meta: { status: 101, headers: new Headers(), contentType: "application/json" },
    };
  }

  classifyListWorkspacesFailure(failure: ApiFailure): TeamsListWorkspacesFailureType {
    const accountAuthFailure = classifyTeamsAccountAuthFailure(failure);
    if (accountAuthFailure) return accountAuthFailure;

    const detail = detailText(failure.error.detail);
    if (
      failure.meta.status === 403 &&
      detail === "Interactive account access token required for workspace listing."
    ) {
      return "interactive_account_access_required";
    }
    if (
      failure.meta.status === 403 &&
      detail === "Share-link guests cannot perform account operations."
    ) {
      return "share_guest_forbidden";
    }

    return "unknown";
  }

  classifyCreateWorkspaceFailure(failure: ApiFailure): TeamsCreateWorkspaceFailureType {
    const accountAuthFailure = classifyTeamsAccountAuthFailure(failure);
    if (accountAuthFailure) return accountAuthFailure;

    const detail = detailText(failure.error.detail);
    if (
      failure.meta.status === 403 &&
      detail === "Interactive account access token required for workspace creation."
    ) {
      return "interactive_account_access_required";
    }
    if (
      failure.meta.status === 403 &&
      detail === "Share-link guests cannot perform account operations."
    ) {
      return "share_guest_forbidden";
    }
    if (failure.meta.status === 422) return "validation";

    return "unknown";
  }

  classifyResolveWorkspaceFailure(failure: ApiFailure): TeamsResolveWorkspaceFailureType {
    const accountAuthFailure = classifyTeamsAccountAuthFailure(failure);
    if (accountAuthFailure) return accountAuthFailure;

    const detail = detailText(failure.error.detail);
    if (failure.meta.status === 403 && detail === "Token is not scoped to this workspace.") {
      return "workspace_scope_mismatch";
    }
    if (
      failure.meta.status === 403 &&
      detail === "Share-link guests have viewer-only workspace access."
    ) {
      return "share_guest_workspace_scope_mismatch";
    }
    if (failure.meta.status === 403 && detail === "Not a member of this active workspace.") {
      return "workspace_membership_missing";
    }
    if (failure.meta.status === 404 && detail === "Workspace not found.") {
      return "workspace_not_found";
    }
    if (failure.meta.status === 422) return "validation";

    return "unknown";
  }

  classifyUpdateWorkspaceSubdomainFailure(
    failure: ApiFailure
  ): TeamsUpdateWorkspaceSubdomainFailureType {
    const accountAuthFailure = classifyTeamsAccountAuthFailure(failure);
    if (accountAuthFailure) return accountAuthFailure;

    const detail = detailText(failure.error.detail);
    if (failure.meta.status === 403 && detail === "Token is not scoped to this workspace.") {
      return "workspace_scope_mismatch";
    }
    if (
      failure.meta.status === 403 &&
      detail === "Share-link guests have viewer-only workspace access."
    ) {
      return "share_guest_workspace_forbidden";
    }
    if (failure.meta.status === 403 && detail === "Not a member of this active workspace.") {
      return "workspace_membership_missing";
    }
    if (failure.meta.status === 403 && detail === "Requires owner role.") {
      return "owner_role_required";
    }
    if (
      failure.meta.status === 403 &&
      detail === "Subdomains are available on Team tier and above."
    ) {
      return "subdomain_tier_unavailable";
    }
    if (failure.meta.status === 404 && detail === "Workspace not found.") {
      return "workspace_not_found";
    }
    if (
      failure.meta.status === 409 &&
      typeof detail === "string" &&
      detail.startsWith("Subdomain unavailable:")
    ) {
      return "subdomain_unavailable";
    }
    if (failure.meta.status === 422) return "validation";

    return "unknown";
  }

  classifyGetWorkspaceSecurityPolicyFailure(
    failure: ApiFailure
  ): TeamsGetWorkspaceSecurityPolicyFailureType {
    const accountAuthFailure = classifyTeamsAccountAuthFailure(failure);
    if (accountAuthFailure) return accountAuthFailure;

    const detail = detailText(failure.error.detail);
    if (failure.meta.status === 403 && detail === "Token is not scoped to this workspace.") {
      return "workspace_scope_mismatch";
    }
    if (
      failure.meta.status === 403 &&
      detail === "Share-link guests have viewer-only workspace access."
    ) {
      return "share_guest_workspace_forbidden";
    }
    if (failure.meta.status === 403 && detail === "Not a member of this active workspace.") {
      return "workspace_membership_missing";
    }
    if (failure.meta.status === 403 && detail === "Requires owner role.") {
      return "owner_role_required";
    }
    if (failure.meta.status === 404 && detail === "Workspace not found.") {
      return "workspace_not_found";
    }
    if (failure.meta.status === 422) return "validation";

    return "unknown";
  }

  classifyUpdateWorkspaceSecurityPolicyFailure(
    failure: ApiFailure
  ): TeamsUpdateWorkspaceSecurityPolicyFailureType {
    if (failure.meta.status === 409) return "commit_conflict";
    return this.classifyGetWorkspaceSecurityPolicyFailure(failure);
  }

  classifyWorkspaceCaBundleUploadFailure(
    failure: ApiFailure
  ): TeamsWorkspaceCaBundleUploadFailureType {
    const accountAuthFailure = classifyTeamsAccountAuthFailure(failure);
    if (accountAuthFailure) return accountAuthFailure;

    if (failure.meta.status === 413) return "ca_bundle_too_large";

    const detail = detailText(failure.error.detail);
    if (
      failure.meta.status === 403 &&
      detail === "Share-link guests have viewer-only workspace access."
    ) {
      return "share_guest_workspace_forbidden";
    }
    if (failure.meta.status === 403 && detail === "Requires owner role.") {
      return "owner_role_required";
    }
    if (failure.meta.status === 404 && detail === "Workspace not found.") {
      return "workspace_not_found";
    }
    if (failure.meta.status === 422) return "ca_bundle_invalid_pem";

    return "unknown";
  }

  classifyWorkspaceCaBundleDeleteFailure(
    failure: ApiFailure
  ): TeamsWorkspaceCaBundleDeleteFailureType {
    const accountAuthFailure = classifyTeamsAccountAuthFailure(failure);
    if (accountAuthFailure) return accountAuthFailure;

    const detail = detailText(failure.error.detail);
    if (
      failure.meta.status === 403 &&
      detail === "Share-link guests have viewer-only workspace access."
    ) {
      return "share_guest_workspace_forbidden";
    }
    if (failure.meta.status === 403 && detail === "Requires owner role.") {
      return "owner_role_required";
    }
    if (failure.meta.status === 404 && detail === "Workspace not found.") {
      return "workspace_not_found";
    }

    return "unknown";
  }

  classifyDeleteWorkspaceFailure(failure: ApiFailure): TeamsDeleteWorkspaceFailureType {
    const accountAuthFailure = classifyTeamsAccountAuthFailure(failure);
    if (accountAuthFailure) return accountAuthFailure;

    const detail = detailText(failure.error.detail);
    if (failure.meta.status === 403 && detail === "Token is not scoped to this workspace.") {
      return "workspace_scope_mismatch";
    }
    if (
      failure.meta.status === 403 &&
      detail === "Share-link guests have viewer-only workspace access."
    ) {
      return "share_guest_workspace_forbidden";
    }
    if (failure.meta.status === 403 && detail === "Not a member of this active workspace.") {
      return "workspace_membership_missing";
    }
    if (failure.meta.status === 403 && detail === "Requires owner role.") {
      return "owner_role_required";
    }
    if (
      failure.meta.status === 403 &&
      detail === "Only the current workspace owner can delete this workspace."
    ) {
      return "current_owner_required";
    }
    if (failure.meta.status === 404 && detail === "Workspace not found.") {
      return "workspace_not_found";
    }
    if (failure.meta.status === 422) return "validation";

    return "unknown";
  }

  classifyListWorkspaceMembersFailure(failure: ApiFailure): TeamsListWorkspaceMembersFailureType {
    const accountAuthFailure = classifyTeamsAccountAuthFailure(failure);
    if (accountAuthFailure) return accountAuthFailure;

    const detail = detailText(failure.error.detail);
    if (failure.meta.status === 403 && detail === "Token is not scoped to this workspace.") {
      return "workspace_scope_mismatch";
    }
    if (failure.meta.status === 403 && detail === "Not a member of this active workspace.") {
      return "workspace_membership_missing";
    }
    if (failure.meta.status === 404 && detail === "Workspace not found.") {
      return "workspace_not_found";
    }
    if (failure.meta.status === 422) return "validation";

    return "unknown";
  }

  classifyInviteWorkspaceMemberFailure(failure: ApiFailure): TeamsInviteWorkspaceMemberFailureType {
    const accountAuthFailure = classifyTeamsAccountAuthFailure(failure);
    if (accountAuthFailure) return accountAuthFailure;

    const detail = detailText(failure.error.detail);
    if (failure.meta.status === 403 && detail === "Token is not scoped to this workspace.") {
      return "workspace_scope_mismatch";
    }
    if (
      failure.meta.status === 403 &&
      detail === "Share-link guests have viewer-only workspace access."
    ) {
      return "share_guest_workspace_forbidden";
    }
    if (failure.meta.status === 403 && detail === "Not a member of this active workspace.") {
      return "workspace_membership_missing";
    }
    if (failure.meta.status === 403 && detail === "Requires admin role.") {
      return "admin_role_required";
    }
    if (
      failure.meta.status === 403 &&
      detail === "You cannot invite someone with a role equal to or higher than yours."
    ) {
      return "invite_role_hierarchy_violation";
    }
    if (
      failure.meta.status === 403 &&
      typeof detail === "string" &&
      detail.startsWith("Workspace member limit reached")
    ) {
      return "workspace_member_limit_reached";
    }
    if (failure.meta.status === 404 && detail === "Workspace not found.") {
      return "workspace_not_found";
    }
    if (
      failure.meta.status === 429 &&
      detail === "Workspace invites are temporarily unavailable. Please try again shortly."
    ) {
      return "invite_rate_limited";
    }
    if (
      failure.meta.status === 503 &&
      detail === "Workspace invites are temporarily unavailable. Please try again shortly."
    ) {
      return "invite_rate_limit_unavailable";
    }
    if (failure.meta.status === 422) return "validation";

    return "unknown";
  }

  classifyAcceptInviteFailure(failure: ApiFailure): TeamsAcceptInviteFailureType {
    const accountAuthFailure = classifyTeamsAccountAuthFailure(failure);
    if (accountAuthFailure) return accountAuthFailure;

    const detail = detailText(failure.error.detail);
    if (failure.meta.status === 400 && detail === "Invite not found or already accepted.") {
      return "invite_not_found_or_accepted";
    }
    if (failure.meta.status === 400 && detail === "Invite has expired.") {
      return "invite_expired";
    }
    if (
      failure.meta.status === 400 &&
      detail === "This invite was sent to a different email address."
    ) {
      return "invite_email_mismatch";
    }
    if (failure.meta.status === 400 && detail === "You are already a member of this workspace.") {
      return "already_workspace_member";
    }
    if (
      failure.meta.status === 400 &&
      typeof detail === "string" &&
      detail.startsWith("Workspace member limit reached")
    ) {
      return "workspace_member_limit_reached";
    }
    if (
      failure.meta.status === 403 &&
      detail === "Interactive account access token required for invite acceptance."
    ) {
      return "interactive_account_access_required";
    }
    if (
      failure.meta.status === 403 &&
      detail === "Share-link guests cannot perform account operations."
    ) {
      return "share_guest_forbidden";
    }
    if (failure.meta.status === 404 && detail === "Workspace not found.") {
      return "workspace_not_found";
    }
    if (failure.meta.status === 422) return "validation";

    return "unknown";
  }

  classifyUpdateWorkspaceMemberRoleFailure(
    failure: ApiFailure
  ): TeamsUpdateWorkspaceMemberRoleFailureType {
    const accountAuthFailure = classifyTeamsAccountAuthFailure(failure);
    if (accountAuthFailure) return accountAuthFailure;

    const detail = detailText(failure.error.detail);
    if (failure.meta.status === 403 && detail === "Token is not scoped to this workspace.") {
      return "workspace_scope_mismatch";
    }
    if (
      failure.meta.status === 403 &&
      detail === "Share-link guests have viewer-only workspace access."
    ) {
      return "share_guest_workspace_forbidden";
    }
    if (failure.meta.status === 403 && detail === "Not a member of this active workspace.") {
      return "workspace_membership_missing";
    }
    if (failure.meta.status === 403 && detail === "Requires admin role.") {
      return "admin_role_required";
    }
    if (
      failure.meta.status === 403 &&
      detail === "Cannot manage a member with equal or higher role."
    ) {
      return "target_role_not_manageable";
    }
    if (
      failure.meta.status === 403 &&
      detail === "Cannot assign a role equal to or higher than your own."
    ) {
      return "assigned_role_not_allowed";
    }
    if (failure.meta.status === 404 && detail === "Member not found.") {
      return "member_not_found";
    }
    if (failure.meta.status === 422) return "validation";

    return "unknown";
  }

  classifyRemoveWorkspaceMemberFailure(failure: ApiFailure): TeamsRemoveWorkspaceMemberFailureType {
    const accountAuthFailure = classifyTeamsAccountAuthFailure(failure);
    if (accountAuthFailure) return accountAuthFailure;

    const detail = detailText(failure.error.detail);
    if (failure.meta.status === 403 && detail === "Token is not scoped to this workspace.") {
      return "workspace_scope_mismatch";
    }
    if (
      failure.meta.status === 403 &&
      detail === "Share-link guests have viewer-only workspace access."
    ) {
      return "share_guest_workspace_forbidden";
    }
    if (failure.meta.status === 403 && detail === "Not a member of this active workspace.") {
      return "workspace_membership_missing";
    }
    if (failure.meta.status === 403 && detail === "Requires admin role.") {
      return "admin_role_required";
    }
    if (
      failure.meta.status === 403 &&
      detail === "Cannot remove a member with equal or higher role."
    ) {
      return "target_role_not_removable";
    }
    if (failure.meta.status === 404 && detail === "Member not found.") {
      return "member_not_found";
    }
    if (failure.meta.status === 422) return "validation";

    return "unknown";
  }

  classifyTransferWorkspaceOwnershipFailure(
    failure: ApiFailure
  ): TeamsTransferWorkspaceOwnershipFailureType {
    const accountAuthFailure = classifyTeamsAccountAuthFailure(failure);
    if (accountAuthFailure) return accountAuthFailure;

    const detail = detailText(failure.error.detail);
    if (
      failure.meta.status === 400 &&
      detail === "Workspace must be active before ownership can be transferred."
    ) {
      return "workspace_inactive";
    }
    if (
      failure.meta.status === 400 &&
      detail === "Target user must already be a workspace member."
    ) {
      return "target_not_workspace_member";
    }
    if (failure.meta.status === 403 && detail === "Token is not scoped to this workspace.") {
      return "workspace_scope_mismatch";
    }
    if (
      failure.meta.status === 403 &&
      detail === "Share-link guests have viewer-only workspace access."
    ) {
      return "share_guest_workspace_forbidden";
    }
    if (
      failure.meta.status === 403 &&
      detail === "Only a current workspace owner can transfer ownership."
    ) {
      return "current_owner_required";
    }
    if (failure.meta.status === 404 && detail === "Workspace not found.") {
      return "workspace_not_found";
    }
    if (failure.meta.status === 422) return "validation";

    return "unknown";
  }

  classifyLeaveWorkspaceFailure(failure: ApiFailure): TeamsLeaveWorkspaceFailureType {
    const accountAuthFailure = classifyTeamsAccountAuthFailure(failure);
    if (accountAuthFailure) return accountAuthFailure;

    const detail = detailText(failure.error.detail);
    if (
      failure.meta.status === 400 &&
      detail ===
        "You are the only owner of this workspace and cannot leave. Transfer ownership to another member first, or delete the workspace."
    ) {
      return "sole_owner_cannot_leave";
    }
    if (failure.meta.status === 403 && detail === "Token is not scoped to this workspace.") {
      return "workspace_scope_mismatch";
    }
    if (
      failure.meta.status === 403 &&
      detail === "Share-link guests have viewer-only workspace access."
    ) {
      return "share_guest_workspace_forbidden";
    }
    if (failure.meta.status === 404 && detail === "You are not a member of this workspace.") {
      return "workspace_membership_missing";
    }
    if (failure.meta.status === 422) return "validation";

    return "unknown";
  }

  classifyCreateWorkspaceShareLinkFailure(
    failure: ApiFailure
  ): TeamsCreateWorkspaceShareLinkFailureType {
    const accountAuthFailure = classifyTeamsAccountAuthFailure(failure);
    if (accountAuthFailure) return accountAuthFailure;

    const detail = detailText(failure.error.detail);
    if (failure.meta.status === 403 && detail === "Token is not scoped to this workspace.") {
      return "workspace_scope_mismatch";
    }
    if (
      failure.meta.status === 403 &&
      detail === "Share-link guests have viewer-only workspace access."
    ) {
      return "share_guest_workspace_forbidden";
    }
    if (failure.meta.status === 403 && detail === "Requires admin role.") {
      return "admin_role_required";
    }
    if (failure.meta.status === 404 && detail === "Workspace not found.") {
      return "workspace_not_found";
    }
    if (failure.meta.status === 422) return "validation";

    return "unknown";
  }

  classifyListWorkspaceShareLinksFailure(
    failure: ApiFailure
  ): TeamsListWorkspaceShareLinksFailureType {
    const accountAuthFailure = classifyTeamsAccountAuthFailure(failure);
    if (accountAuthFailure) return accountAuthFailure;

    const detail = detailText(failure.error.detail);
    if (failure.meta.status === 403 && detail === "Token is not scoped to this workspace.") {
      return "workspace_scope_mismatch";
    }
    if (
      failure.meta.status === 403 &&
      detail === "Share-link guests have viewer-only workspace access."
    ) {
      return "share_guest_workspace_forbidden";
    }
    if (failure.meta.status === 403 && detail === "Requires admin role.") {
      return "admin_role_required";
    }
    if (failure.meta.status === 404 && detail === "Workspace not found.") {
      return "workspace_not_found";
    }
    if (failure.meta.status === 422) return "validation";

    return "unknown";
  }

  classifyRevokeWorkspaceShareLinkFailure(
    failure: ApiFailure
  ): TeamsRevokeWorkspaceShareLinkFailureType {
    const accountAuthFailure = classifyTeamsAccountAuthFailure(failure);
    if (accountAuthFailure) return accountAuthFailure;

    const detail = detailText(failure.error.detail);
    if (failure.meta.status === 403 && detail === "Token is not scoped to this workspace.") {
      return "workspace_scope_mismatch";
    }
    if (
      failure.meta.status === 403 &&
      detail === "Share-link guests have viewer-only workspace access."
    ) {
      return "share_guest_workspace_forbidden";
    }
    if (failure.meta.status === 403 && detail === "Requires admin role.") {
      return "admin_role_required";
    }
    if (failure.meta.status === 404 && detail === "Workspace not found.") {
      return "workspace_not_found";
    }
    if (failure.meta.status === 404 && detail === "Share link not found.") {
      return "share_link_not_found";
    }
    if (failure.meta.status === 422) return "validation";

    return "unknown";
  }

  classifyRedeemShareLinkFailure(failure: ApiFailure): TeamsRedeemShareLinkFailureType {
    const detail = detailText(failure.error.detail);
    if (failure.meta.status === 404 && detail === "Share link not found or exhausted.") {
      return "share_link_not_found_or_exhausted";
    }
    if (failure.meta.status === 422) return "validation";

    return "unknown";
  }

  classifyRedeemWorkspaceShareLinkFailure(
    failure: ApiFailure
  ): TeamsRedeemWorkspaceShareLinkFailureType {
    const detail = detailText(failure.error.detail);
    if (failure.meta.status === 404 && detail === "Share link not found or exhausted.") {
      return "share_link_not_found_or_exhausted";
    }
    if (failure.meta.status === 422) return "validation";

    return "unknown";
  }

  classifyWorkspaceWebSocketClose(code: number): TeamsWorkspaceWebSocketCloseType {
    if (code === 4001) return "missing_token";
    if (code === 4003) return "access_revoked_or_invalid";
    if (code === 1008) return "rate_limited";
    return "unknown";
  }

  validateCreateWorkspaceInput(body: TeamsCreateWorkspaceRequest): ValidationResult {
    return validateCreateWorkspaceInput(body);
  }

  validateWorkspaceIdInput(workspaceId: string): ValidationResult {
    return validateWorkspaceIdInput(workspaceId);
  }

  validateTargetUserIdInput(targetUserId: string): ValidationResult {
    return validateTargetUserIdInput(targetUserId);
  }

  validateUpdateWorkspaceSubdomainInput(
    body: TeamsUpdateWorkspaceSubdomainRequest
  ): ValidationResult {
    return validateUpdateWorkspaceSubdomainInput(body);
  }

  validateUpdateWorkspaceSecurityPolicyInput(
    body: TeamsUpdateWorkspaceSecurityPolicyRequest
  ): ValidationResult {
    return validateUpdateWorkspaceSecurityPolicyInput(body);
  }

  validateWorkspaceCaBundleUploadInput(
    body: TeamsWorkspaceCaBundleUploadRequest
  ): ValidationResult {
    return validateWorkspaceCaBundleUploadInput(body);
  }

  validateInviteWorkspaceMemberInput(body: TeamsInviteWorkspaceMemberRequest): ValidationResult {
    return validateInviteWorkspaceMemberInput(body);
  }

  validateInviteTokenInput(inviteToken: string): ValidationResult {
    return validateInviteTokenInput(inviteToken);
  }

  validateUpdateWorkspaceMemberRoleInput(
    body: TeamsUpdateWorkspaceMemberRoleRequest
  ): ValidationResult {
    return validateUpdateWorkspaceMemberRoleInput(body);
  }

  validateTransferWorkspaceOwnershipInput(
    body: TeamsTransferWorkspaceOwnershipRequest
  ): ValidationResult {
    return validateTransferWorkspaceOwnershipInput(body);
  }

  validateCreateWorkspaceShareLinkInput(
    body: TeamsCreateWorkspaceShareLinkRequest
  ): ValidationResult {
    return validateCreateWorkspaceShareLinkInput(body);
  }

  validateShareLinkTokenInput(shareLinkToken: string): ValidationResult {
    return validateShareLinkTokenInput(shareLinkToken);
  }

  validateRedeemShareLinkInput(body?: TeamsRedeemShareLinkRequest): ValidationResult {
    return validateRedeemShareLinkInput(body);
  }

  validateShareLinkIdempotencyKeyInput(idempotencyKey?: string | null): ValidationResult {
    return validateShareLinkIdempotencyKeyInput(idempotencyKey);
  }

  validateWorkspaceWebSocketTokenInput(token: string): ValidationResult {
    return validateWorkspaceWebSocketTokenInput(token);
  }
}

function classifyTeamsAccountAuthFailure(failure: ApiFailure): TeamsAccountAuthFailureType | null {
  const detail = detailText(failure.error.detail);

  if (failure.meta.status === 401 && detail === "Authorization header missing.") {
    return "auth_missing";
  }
  if (failure.meta.status === 401 && detail === "Token has expired.") return "token_expired";
  if (failure.meta.status === 401 && detail === "Invalid token.") return "invalid_token";
  if (failure.meta.status === 401 && detail === "Invalid token type. Use an access token.") {
    return "invalid_token_type";
  }
  if (failure.meta.status === 401 && detail === "User is no longer active.") {
    return "account_inactive";
  }
  if (failure.meta.status === 401 && detail === "Token has been revoked.") {
    return "token_revoked";
  }
  if (failure.meta.status === 401 && detail === "Invalid or expired API key.") {
    return "api_key_invalid_or_expired";
  }
  if (failure.meta.status === 401 && detail === "Invalid or expired share guest session.") {
    return "share_guest_session_invalid";
  }
  if (failure.meta.status === 500 && detail === "Database not ready.") {
    return "api_key_database_not_ready";
  }
  if (failure.meta.status === 503 && detail === "Database not ready.") {
    return "auth_database_not_ready";
  }

  return null;
}

function validateWorkspaceIdInput(workspaceId: string): ValidationResult {
  const errors: string[] = [];
  if (!workspaceId) errors.push("workspace_id is required");
  if (workspaceId && !UUID_PATTERN.test(workspaceId)) errors.push("workspace_id must be a UUID");
  return { valid: errors.length === 0, errors };
}

function validateTargetUserIdInput(targetUserId: string): ValidationResult {
  const errors: string[] = [];
  if (!targetUserId) errors.push("target_user_id is required");
  if (targetUserId && !UUID_PATTERN.test(targetUserId)) {
    errors.push("target_user_id must be a UUID");
  }
  return { valid: errors.length === 0, errors };
}

function validateShareLinkTokenInput(shareLinkToken: string): ValidationResult {
  const errors: string[] = [];
  if (!shareLinkToken) errors.push("token is required");
  return { valid: errors.length === 0, errors };
}

function validateRedeemShareLinkInput(body?: TeamsRedeemShareLinkRequest): ValidationResult {
  const errors: string[] = [];
  if (body === undefined) return { valid: true, errors };

  const recordBody = body as unknown as Record<string, unknown>;
  const supportedFields = new Set(["guest_session_token"]);

  for (const field of Object.keys(recordBody)) {
    if (!supportedFields.has(field)) errors.push(`${field} is not supported`);
  }

  if (Object.prototype.hasOwnProperty.call(recordBody, "guest_session_token")) {
    if (
      recordBody.guest_session_token !== null &&
      typeof recordBody.guest_session_token !== "string"
    ) {
      errors.push("guest_session_token must be a string or null");
    } else if (typeof recordBody.guest_session_token === "string") {
      if (recordBody.guest_session_token.length > SHARE_LINK_GUEST_SESSION_TOKEN_MAX_LENGTH) {
        errors.push("guest_session_token must be at most 256 characters");
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

function validateShareLinkIdempotencyKeyInput(idempotencyKey?: string | null): ValidationResult {
  const errors: string[] = [];
  const normalized = normalizeOptionalHeaderValue(idempotencyKey);
  if (!normalized) return { valid: true, errors };

  if (normalized.length > SHARE_LINK_IDEMPOTENCY_KEY_MAX_LENGTH) {
    errors.push("Idempotency-Key must be at most 160 characters");
  }
  if (!HTTP_HEADER_VALUE_PATTERN.test(normalized)) {
    errors.push("Idempotency-Key must contain only valid HTTP header characters");
  }
  return { valid: errors.length === 0, errors };
}

function normalizeOptionalHeaderValue(value?: string | null): string | null {
  const normalized = value?.trim() ?? "";
  return normalized.length > 0 ? normalized : null;
}

function validateWorkspaceWebSocketTokenInput(token: string): ValidationResult {
  const errors: string[] = [];
  if (!token) errors.push("token is required");
  return { valid: errors.length === 0, errors };
}

function websocketUrlFromHttpUrl(httpUrl: string): string {
  const runtimeOrigin =
    typeof globalThis.location === "object" && globalThis.location?.origin
      ? globalThis.location.origin
      : "http://localhost";
  const url = new URL(httpUrl, runtimeOrigin);
  if (url.protocol === "https:") url.protocol = "wss:";
  if (url.protocol === "http:") url.protocol = "ws:";
  return url.toString();
}

function validateInviteTokenInput(inviteToken: string): ValidationResult {
  const errors: string[] = [];
  if (!inviteToken) errors.push("token is required");
  return { valid: errors.length === 0, errors };
}

function validateUpdateWorkspaceMemberRoleInput(
  body: TeamsUpdateWorkspaceMemberRoleRequest
): ValidationResult {
  const errors: string[] = [];
  const recordBody = body as unknown as Record<string, unknown>;
  const supportedFields = new Set(["role"]);

  for (const field of Object.keys(recordBody)) {
    if (!supportedFields.has(field)) errors.push(`${field} is not supported`);
  }

  if (!Object.prototype.hasOwnProperty.call(recordBody, "role")) {
    errors.push("role is required");
  } else if (typeof recordBody.role !== "string") {
    errors.push("role must be a string");
  } else if (!WORKSPACE_ROLES.has(recordBody.role)) {
    errors.push("role must be owner, admin, editor, or viewer");
  }

  return { valid: errors.length === 0, errors };
}

function validateTransferWorkspaceOwnershipInput(
  body: TeamsTransferWorkspaceOwnershipRequest
): ValidationResult {
  const errors: string[] = [];
  const recordBody = body as unknown as Record<string, unknown>;
  const supportedFields = new Set(["target_user_id"]);

  for (const field of Object.keys(recordBody)) {
    if (!supportedFields.has(field)) errors.push(`${field} is not supported`);
  }

  if (!Object.prototype.hasOwnProperty.call(recordBody, "target_user_id")) {
    errors.push("target_user_id is required");
  } else if (typeof recordBody.target_user_id !== "string") {
    errors.push("target_user_id must be a string");
  } else if (!UUID_PATTERN.test(recordBody.target_user_id)) {
    errors.push("target_user_id must be a UUID");
  }

  return { valid: errors.length === 0, errors };
}

function validateCreateWorkspaceShareLinkInput(
  body: TeamsCreateWorkspaceShareLinkRequest
): ValidationResult {
  const errors: string[] = [];
  const recordBody = body as unknown as Record<string, unknown>;
  const supportedFields = new Set(["label", "expires_in_days", "max_uses"]);

  for (const field of Object.keys(recordBody)) {
    if (!supportedFields.has(field)) errors.push(`${field} is not supported`);
  }

  if (Object.prototype.hasOwnProperty.call(recordBody, "label")) {
    if (typeof recordBody.label !== "string") {
      errors.push("label must be a string");
    } else if (recordBody.label.length > SHARE_LINK_LABEL_MAX_LENGTH) {
      errors.push("label must be at most 120 characters");
    }
  }

  if (Object.prototype.hasOwnProperty.call(recordBody, "expires_in_days")) {
    if (recordBody.expires_in_days !== null && !Number.isInteger(recordBody.expires_in_days)) {
      errors.push("expires_in_days must be an integer or null");
    } else if (typeof recordBody.expires_in_days === "number") {
      if (recordBody.expires_in_days < SHARE_LINK_EXPIRES_IN_DAYS_MIN) {
        errors.push("expires_in_days must be at least 1");
      }
      if (recordBody.expires_in_days > SHARE_LINK_EXPIRES_IN_DAYS_MAX) {
        errors.push("expires_in_days must be at most 365");
      }
    }
  }

  if (Object.prototype.hasOwnProperty.call(recordBody, "max_uses")) {
    if (recordBody.max_uses !== null && !Number.isInteger(recordBody.max_uses)) {
      errors.push("max_uses must be an integer or null");
    } else if (typeof recordBody.max_uses === "number") {
      if (recordBody.max_uses < SHARE_LINK_MAX_USES_MIN) {
        errors.push("max_uses must be at least 1");
      }
      if (recordBody.max_uses > SHARE_LINK_MAX_USES_MAX) {
        errors.push("max_uses must be at most 100000");
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

function validateInviteWorkspaceMemberInput(
  body: TeamsInviteWorkspaceMemberRequest
): ValidationResult {
  const errors: string[] = [];
  const recordBody = body as unknown as Record<string, unknown>;
  const supportedFields = new Set(["email", "role"]);

  for (const field of Object.keys(recordBody)) {
    if (!supportedFields.has(field)) errors.push(`${field} is not supported`);
  }

  if (!Object.prototype.hasOwnProperty.call(recordBody, "email")) {
    errors.push("email is required");
  } else if (typeof recordBody.email !== "string") {
    errors.push("email must be a string");
  } else {
    if (!EMAIL_PATTERN.test(recordBody.email)) errors.push("email must be valid");
    if (recordBody.email.length > INVITE_EMAIL_MAX_LENGTH) {
      errors.push("email must be at most 255 characters");
    }
  }

  if (Object.prototype.hasOwnProperty.call(recordBody, "role")) {
    if (typeof recordBody.role !== "string") {
      errors.push("role must be a string");
    } else if (!WORKSPACE_ROLES.has(recordBody.role)) {
      errors.push("role must be owner, admin, editor, or viewer");
    }
  }

  return { valid: errors.length === 0, errors };
}

function validateUpdateWorkspaceSubdomainInput(
  body: TeamsUpdateWorkspaceSubdomainRequest
): ValidationResult {
  const errors: string[] = [];
  const recordBody = body as unknown as Record<string, unknown>;
  const supportedFields = new Set(["subdomain"]);

  for (const field of Object.keys(recordBody)) {
    if (!supportedFields.has(field)) errors.push(`${field} is not supported`);
  }

  if (Object.prototype.hasOwnProperty.call(recordBody, "subdomain")) {
    if (recordBody.subdomain !== null && typeof recordBody.subdomain !== "string") {
      errors.push("subdomain must be a string or null");
    } else if (typeof recordBody.subdomain === "string") {
      if (recordBody.subdomain.length < SUBDOMAIN_MIN_LENGTH) {
        errors.push("subdomain must be at least 3 characters");
      }
      if (recordBody.subdomain.length > SUBDOMAIN_MAX_LENGTH) {
        errors.push("subdomain must be at most 48 characters");
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

const WORKSPACE_CA_BUNDLE_MAX_PEM_LENGTH = 32768;

function validateUpdateWorkspaceSecurityPolicyInput(
  body: TeamsUpdateWorkspaceSecurityPolicyRequest
): ValidationResult {
  const errors: string[] = [];
  const recordBody = body as unknown as Record<string, unknown>;
  const supportedFields = new Set([
    "require_verify_full_on_connections",
    "require_ca_bundle_pinned",
  ]);

  for (const field of Object.keys(recordBody)) {
    if (!supportedFields.has(field)) errors.push(`${field} is not supported`);
  }

  for (const field of supportedFields) {
    if (!Object.prototype.hasOwnProperty.call(recordBody, field)) continue;
    const value = recordBody[field];
    if (value !== null && typeof value !== "boolean") {
      errors.push(`${field} must be a boolean or null`);
    }
  }

  return { valid: errors.length === 0, errors };
}

function validateWorkspaceCaBundleUploadInput(
  body: TeamsWorkspaceCaBundleUploadRequest
): ValidationResult {
  const errors: string[] = [];
  const length = body?.pem?.length ?? 0;
  if (typeof body?.pem !== "string" || length < 1 || length > WORKSPACE_CA_BUNDLE_MAX_PEM_LENGTH) {
    errors.push(`pem must be 1-${WORKSPACE_CA_BUNDLE_MAX_PEM_LENGTH} characters`);
  }
  return { valid: errors.length === 0, errors };
}

function mergeValidationResults(...results: ValidationResult[]): ValidationResult {
  const errors = results.flatMap((result) => result.errors);
  return { valid: errors.length === 0, errors };
}

function omitUndefinedFields<T extends object>(body: T): T {
  return Object.fromEntries(
    Object.entries(body).filter(([, value]) => value !== undefined)
  ) as T;
}

function validateCreateWorkspaceInput(body: TeamsCreateWorkspaceRequest): ValidationResult {
  const errors: string[] = [];
  const recordBody = body as unknown as Record<string, unknown>;
  const supportedFields = new Set(["name"]);

  for (const field of Object.keys(recordBody)) {
    if (!supportedFields.has(field)) errors.push(`${field} is not supported`);
  }

  if (!Object.prototype.hasOwnProperty.call(recordBody, "name")) {
    errors.push("name is required");
  } else if (typeof recordBody.name !== "string") {
    errors.push("name must be a string");
  } else {
    if (recordBody.name.length < 1) errors.push("name must be at least 1 character");
    if (recordBody.name.length > WORKSPACE_NAME_MAX_LENGTH) {
      errors.push("name must be at most 120 characters");
    }
  }

  return { valid: errors.length === 0, errors };
}

function validationFailure<T>(errors: string[]): ApiResult<T> {
  return {
    ok: false,
    error: { error: errors.join(" "), detail: null, status: 422 },
    meta: { status: 422, headers: new Headers(), contentType: "application/json" },
  };
}
