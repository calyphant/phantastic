import type { Client } from "./client";
import {
  acceptWorkspaceInviteApiV1TeamsInvitesTokenAcceptPost,
  createWorkspaceEndpointApiV1TeamsWorkspacesPost,
  createWorkspaceShareLinkApiV1TeamsWorkspacesWorkspaceIdShareLinksPost,
  deleteWorkspaceEndpointApiV1TeamsWorkspacesWorkspaceIdDelete,
  getWorkspaceDefaultSchemaApiV1TeamsWorkspacesWorkspaceIdDefaultSchemaGet,
  getWorkspaceSecurityPolicyApiV1TeamsWorkspacesWorkspaceIdSecurityPolicyGet,
  inviteMemberApiV1TeamsWorkspacesWorkspaceIdInvitePost,
  leaveWorkspaceEndpointApiV1TeamsWorkspacesWorkspaceIdLeaveDelete,
  listWorkspaceInvitesApiV1TeamsWorkspacesWorkspaceIdInvitesGet,
  listWorkspaceMembersApiV1TeamsWorkspacesWorkspaceIdMembersGet,
  listWorkspaceShareLinksApiV1TeamsWorkspacesWorkspaceIdShareLinksGet,
  listWorkspacesApiV1TeamsWorkspacesGet,
  removeWorkspaceCaBundleEndpointApiV1TeamsWorkspacesWorkspaceIdCaBundleDelete,
  removeWorkspaceMemberApiV1TeamsWorkspacesWorkspaceIdMembersTargetUserIdDelete,
  renameWorkspaceApiV1TeamsWorkspacesWorkspaceIdPatch,
  resendWorkspaceInviteApiV1TeamsWorkspacesWorkspaceIdInvitesInviteIdResendPost,
  resolveWorkspaceSubdomainApiV1TeamsWorkspacesWorkspaceIdResolveGet,
  revokeWorkspaceInviteApiV1TeamsWorkspacesWorkspaceIdInvitesInviteIdDelete,
  revokeWorkspaceShareLinkApiV1TeamsWorkspacesWorkspaceIdShareLinksTokenDelete,
  transferWorkspaceOwnerApiV1TeamsWorkspacesWorkspaceIdTransferOwnershipPost,
  updateMemberRoleApiV1TeamsWorkspacesWorkspaceIdMembersTargetUserIdPatch,
  updateWorkspaceDefaultSchemaApiV1TeamsWorkspacesWorkspaceIdDefaultSchemaPatch,
  updateWorkspaceSecurityPolicyApiV1TeamsWorkspacesWorkspaceIdSecurityPolicyPatch,
  updateWorkspaceSubdomainApiV1TeamsWorkspacesWorkspaceIdSubdomainPatch,
  uploadWorkspaceCaBundleEndpointApiV1TeamsWorkspacesWorkspaceIdCaBundlePost,
} from "./generated/sdk.gen";
import type {
  CreateShareLinkRequest,
  CreateWorkspaceRequest,
  InviteAcceptedResponse,
  InviteCreatedResponse,
  InviteRequest,
  WorkspaceSecurityPolicyUpdate,
  InviteResentResponse,
  OwnershipTransferredResponse,
  PendingInviteItem,
  ShareLinkResponse,
  SubdomainUpdatedResponse,
  UpdateWorkspaceSecurityPolicyRequest,
  WorkspaceCaBundleResponse,
  WorkspaceCreatedResponse,
  WorkspaceDefaultSchemaResponse,
  WorkspaceMemberItem,
  WorkspaceRenamedResponse,
  WorkspaceResolveResponse,
  WorkspaceRole,
  WorkspaceSecurityPolicy,
  WorkspaceSummary,
} from "./generated/types.gen";

export type {
  CreateShareLinkRequest,
  CreateWorkspaceRequest,
  InviteAcceptedResponse,
  InviteCreatedResponse,
  InviteRequest,
  WorkspaceSecurityPolicyUpdate,
  InviteResentResponse,
  OwnershipTransferredResponse,
  PendingInviteItem,
  ShareLinkResponse,
  SubdomainUpdatedResponse,
  UpdateWorkspaceSecurityPolicyRequest,
  WorkspaceCaBundleResponse,
  WorkspaceCreatedResponse,
  WorkspaceDefaultSchemaResponse,
  WorkspaceMemberItem,
  WorkspaceRenamedResponse,
  WorkspaceResolveResponse,
  WorkspaceSecurityPolicy,
  WorkspaceSummary,
};

// Every route below names its workspace in the path and is called with that workspace's token;
// the one exception is `acceptInvite`, which joins a workspace and so needs the account token
// (teams.md). Reads take a signal so a page that is left stops waiting for them.

/** `GET /teams/workspaces`, with an account-scoped client: every workspace the person belongs to. */
export async function listWorkspaces(
  client: Client,
  signal?: AbortSignal
): Promise<WorkspaceSummary[]> {
  const { data } = await listWorkspacesApiV1TeamsWorkspacesGet({
    client,
    throwOnError: true,
    signal,
  });
  return data.workspaces;
}

/**
 * `POST /teams/workspaces`. A 403 `ENTITLEMENT_EXCEEDED` means no workspace slot is left (another
 * tab may have used the last one). `idempotencyKey` is the attempt's key: a retry with the same key
 * and name returns the first workspace instead of making a second and spending another slot; the
 * same key with another name is a 409 `IDEMPOTENCY_KEY_REUSED` (teams.md, C14).
 */
export async function createWorkspace(
  client: Client,
  body: CreateWorkspaceRequest,
  idempotencyKey: string
): Promise<WorkspaceCreatedResponse> {
  const { data } = await createWorkspaceEndpointApiV1TeamsWorkspacesPost({
    client,
    throwOnError: true,
    body,
    headers: { "Idempotency-Key": idempotencyKey },
  });
  return data;
}

/** `PATCH /teams/workspaces/{id}` (admin). `changed: false` means the name was already that. */
export async function renameWorkspace(
  client: Client,
  workspaceId: string,
  name: string
): Promise<WorkspaceRenamedResponse> {
  const { data } = await renameWorkspaceApiV1TeamsWorkspacesWorkspaceIdPatch({
    client,
    throwOnError: true,
    path: { workspace_id: workspaceId },
    body: { name },
  });
  return data;
}

/** `DELETE /teams/workspaces/{id}` (owner). Every member's tokens for it stop working. */
export async function deleteWorkspace(client: Client, workspaceId: string): Promise<void> {
  await deleteWorkspaceEndpointApiV1TeamsWorkspacesWorkspaceIdDelete({
    client,
    throwOnError: true,
    path: { workspace_id: workspaceId },
  });
}

/** `GET /teams/workspaces/{id}/resolve`: the workspace's subdomain and where it points, if set. */
export async function resolveWorkspace(
  client: Client,
  workspaceId: string,
  signal?: AbortSignal
): Promise<WorkspaceResolveResponse> {
  const { data } = await resolveWorkspaceSubdomainApiV1TeamsWorkspacesWorkspaceIdResolveGet({
    client,
    throwOnError: true,
    path: { workspace_id: workspaceId },
    signal,
  });
  return data;
}

/**
 * `PATCH /teams/workspaces/{id}/subdomain` (owner, Team tier and above). `null` lets the server
 * choose. A subdomain once set is locked (`403 SUBDOMAIN_LOCKED`); a taken label is a `409`.
 */
export async function setSubdomain(
  client: Client,
  workspaceId: string,
  subdomain: string | null
): Promise<SubdomainUpdatedResponse> {
  const { data } = await updateWorkspaceSubdomainApiV1TeamsWorkspacesWorkspaceIdSubdomainPatch({
    client,
    throwOnError: true,
    path: { workspace_id: workspaceId },
    body: { subdomain },
  });
  return data;
}

/** `GET /teams/workspaces/{id}/security-policy` (owner). */
export async function getSecurityPolicy(
  client: Client,
  workspaceId: string,
  signal?: AbortSignal
): Promise<WorkspaceSecurityPolicy> {
  const { data } = await getWorkspaceSecurityPolicyApiV1TeamsWorkspacesWorkspaceIdSecurityPolicyGet(
    { client, throwOnError: true, path: { workspace_id: workspaceId }, signal }
  );
  return data;
}

/**
 * `PATCH /teams/workspaces/{id}/security-policy` (owner). Send only the field that changes; a
 * `null` leaves the other as it is. The policy binds future connection changes, not existing ones.
 * `changed_fields` names what actually changed (empty on a no-op).
 */
export async function updateSecurityPolicy(
  client: Client,
  workspaceId: string,
  body: UpdateWorkspaceSecurityPolicyRequest
): Promise<WorkspaceSecurityPolicyUpdate> {
  const { data } =
    await updateWorkspaceSecurityPolicyApiV1TeamsWorkspacesWorkspaceIdSecurityPolicyPatch({
      client,
      throwOnError: true,
      path: { workspace_id: workspaceId },
      body,
    });
  return data;
}

/** `GET /teams/workspaces/{id}/default-schema`: `null` means PostgreSQL's own `public`. */
export async function getDefaultSchema(
  client: Client,
  workspaceId: string,
  signal?: AbortSignal
): Promise<WorkspaceDefaultSchemaResponse> {
  const { data } = await getWorkspaceDefaultSchemaApiV1TeamsWorkspacesWorkspaceIdDefaultSchemaGet({
    client,
    throwOnError: true,
    path: { workspace_id: workspaceId },
    signal,
  });
  return data;
}

/** `PATCH /teams/workspaces/{id}/default-schema` (owner). `null` clears it. */
export async function setDefaultSchema(
  client: Client,
  workspaceId: string,
  defaultSchema: string | null
): Promise<WorkspaceDefaultSchemaResponse> {
  const { data } =
    await updateWorkspaceDefaultSchemaApiV1TeamsWorkspacesWorkspaceIdDefaultSchemaPatch({
      client,
      throwOnError: true,
      path: { workspace_id: workspaceId },
      body: { default_schema: defaultSchema },
    });
  return data;
}

/** `POST /teams/workspaces/{id}/ca-bundle` (owner). The PEM is sent once and never logged. */
export async function uploadWorkspaceCaBundle(
  client: Client,
  workspaceId: string,
  pem: string
): Promise<WorkspaceCaBundleResponse> {
  const { data } = await uploadWorkspaceCaBundleEndpointApiV1TeamsWorkspacesWorkspaceIdCaBundlePost(
    { client, throwOnError: true, path: { workspace_id: workspaceId }, body: { pem } }
  );
  return data;
}

/** `DELETE /teams/workspaces/{id}/ca-bundle` (owner). Idempotent: no bundle is not an error. */
export async function removeWorkspaceCaBundle(
  client: Client,
  workspaceId: string
): Promise<WorkspaceCaBundleResponse> {
  const { data } =
    await removeWorkspaceCaBundleEndpointApiV1TeamsWorkspacesWorkspaceIdCaBundleDelete({
      client,
      throwOnError: true,
      path: { workspace_id: workspaceId },
    });
  return data;
}

/** `GET /teams/workspaces/{id}/members`. `email` is `null` for a viewer below admin. */
export async function listMembers(
  client: Client,
  workspaceId: string,
  signal?: AbortSignal
): Promise<WorkspaceMemberItem[]> {
  const { data } = await listWorkspaceMembersApiV1TeamsWorkspacesWorkspaceIdMembersGet({
    client,
    throwOnError: true,
    path: { workspace_id: workspaceId },
    signal,
  });
  return data.members;
}

/** `PATCH /teams/workspaces/{id}/members/{user}`: only to a role below the caller's own. */
export async function changeMemberRole(
  client: Client,
  workspaceId: string,
  userId: string,
  role: WorkspaceRole
): Promise<void> {
  await updateMemberRoleApiV1TeamsWorkspacesWorkspaceIdMembersTargetUserIdPatch({
    client,
    throwOnError: true,
    path: { workspace_id: workspaceId, target_user_id: userId },
    body: { role },
  });
}

/** `DELETE /teams/workspaces/{id}/members/{user}`. */
export async function removeMember(
  client: Client,
  workspaceId: string,
  userId: string
): Promise<void> {
  await removeWorkspaceMemberApiV1TeamsWorkspacesWorkspaceIdMembersTargetUserIdDelete({
    client,
    throwOnError: true,
    path: { workspace_id: workspaceId, target_user_id: userId },
  });
}

/** `POST /teams/workspaces/{id}/transfer-ownership` (owner). The caller becomes an admin. */
export async function transferOwnership(
  client: Client,
  workspaceId: string,
  targetUserId: string
): Promise<OwnershipTransferredResponse> {
  const { data } = await transferWorkspaceOwnerApiV1TeamsWorkspacesWorkspaceIdTransferOwnershipPost(
    {
      client,
      throwOnError: true,
      path: { workspace_id: workspaceId },
      body: { target_user_id: targetUserId },
    }
  );
  return data;
}

/**
 * `DELETE /teams/workspaces/{id}/leave`: end the caller's own membership. Named apart from
 * `leaveWorkspace` in `browser.ts`, which only drops this browser's cookies for a workspace.
 */
export async function leaveMembership(client: Client, workspaceId: string): Promise<void> {
  await leaveWorkspaceEndpointApiV1TeamsWorkspacesWorkspaceIdLeaveDelete({
    client,
    throwOnError: true,
    path: { workspace_id: workspaceId },
  });
}

/**
 * `POST /teams/workspaces/{id}/invite` (admin). The answer's `token` is the accept link's secret:
 * it is shown once and never cached (D9).
 */
export async function inviteMember(
  client: Client,
  workspaceId: string,
  body: InviteRequest
): Promise<InviteCreatedResponse> {
  const { data } = await inviteMemberApiV1TeamsWorkspacesWorkspaceIdInvitePost({
    client,
    throwOnError: true,
    path: { workspace_id: workspaceId },
    body,
  });
  return data;
}

/** `GET /teams/workspaces/{id}/invites` (admin): pending and expired invites, never a token. */
export async function listInvites(
  client: Client,
  workspaceId: string,
  signal?: AbortSignal
): Promise<PendingInviteItem[]> {
  const { data } = await listWorkspaceInvitesApiV1TeamsWorkspacesWorkspaceIdInvitesGet({
    client,
    throwOnError: true,
    path: { workspace_id: workspaceId },
    signal,
  });
  return data.invites;
}

/** `POST /teams/workspaces/{id}/invites/{invite}/resend`. Rate limited (`429`). */
export async function resendInvite(
  client: Client,
  workspaceId: string,
  inviteId: string
): Promise<InviteResentResponse> {
  const { data } =
    await resendWorkspaceInviteApiV1TeamsWorkspacesWorkspaceIdInvitesInviteIdResendPost({
      client,
      throwOnError: true,
      path: { workspace_id: workspaceId, invite_id: inviteId },
    });
  return data;
}

/** `DELETE /teams/workspaces/{id}/invites/{invite}`. */
export async function revokeInvite(
  client: Client,
  workspaceId: string,
  inviteId: string
): Promise<void> {
  await revokeWorkspaceInviteApiV1TeamsWorkspacesWorkspaceIdInvitesInviteIdDelete({
    client,
    throwOnError: true,
    path: { workspace_id: workspaceId, invite_id: inviteId },
  });
}

/** `POST /teams/invites/{token}/accept`, with an account-scoped client and a verified account. */
export async function acceptInvite(client: Client, token: string): Promise<InviteAcceptedResponse> {
  const { data } = await acceptWorkspaceInviteApiV1TeamsInvitesTokenAcceptPost({
    client,
    throwOnError: true,
    path: { token },
  });
  return data;
}

/** `GET /teams/workspaces/{id}/share-links` (admin). Each row carries its secret `share_url`. */
export async function listShareLinks(
  client: Client,
  workspaceId: string,
  signal?: AbortSignal
): Promise<ShareLinkResponse[]> {
  const { data } = await listWorkspaceShareLinksApiV1TeamsWorkspacesWorkspaceIdShareLinksGet({
    client,
    throwOnError: true,
    path: { workspace_id: workspaceId },
    signal,
  });
  return data.share_links;
}

/** `POST /teams/workspaces/{id}/share-links` (admin). */
export async function createShareLink(
  client: Client,
  workspaceId: string,
  body: CreateShareLinkRequest
): Promise<ShareLinkResponse> {
  const { data } = await createWorkspaceShareLinkApiV1TeamsWorkspacesWorkspaceIdShareLinksPost({
    client,
    throwOnError: true,
    path: { workspace_id: workspaceId },
    body,
  });
  return data;
}

/**
 * `DELETE /teams/workspaces/{id}/share-links/{token}` (admin), with the raw token in the path as
 * teams.md defines it (D6). Guests using the link are signed out by `share_link_revoked`.
 */
export async function revokeShareLink(
  client: Client,
  workspaceId: string,
  token: string
): Promise<void> {
  await revokeWorkspaceShareLinkApiV1TeamsWorkspacesWorkspaceIdShareLinksTokenDelete({
    client,
    throwOnError: true,
    path: { workspace_id: workspaceId, token },
  });
}
