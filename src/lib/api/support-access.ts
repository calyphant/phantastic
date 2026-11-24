import type { Client } from "./client";
import {
  listSupportAccessApiV1WorkspacesWorkspaceIdSupportAccessGet,
  revokeSupportAccessApiV1WorkspacesWorkspaceIdSupportAccessGrantIdRevokePost,
} from "./generated/sdk.gen";
import type {
  DomainsSupportRouterGrantListResponse,
  DomainsSupportRouterGrantResponse,
} from "./generated/types.gen";

/** A support access grant as the workspace sees it: no staff identity, code or reason. */
export type SupportGrant = DomainsSupportRouterGrantResponse;
export type SupportGrantList = DomainsSupportRouterGrantListResponse;
export type SupportGrantStatus = SupportGrant["status"];

/** `GET /workspaces/{id}/support-access`, owner and admin (support.md, "Workspace side"). */
export async function listSupportAccess(
  client: Client,
  workspaceId: string,
  signal?: AbortSignal
): Promise<SupportGrant[]> {
  const { data } = await listSupportAccessApiV1WorkspacesWorkspaceIdSupportAccessGet({
    client,
    throwOnError: true,
    path: { workspace_id: workspaceId },
    signal,
  });
  return data.grants;
}

/** `POST /workspaces/{id}/support-access/{grant}/revoke`. `404 GRANT_NOT_FOUND` when gone. */
export async function revokeSupportAccess(
  client: Client,
  workspaceId: string,
  grantId: string
): Promise<SupportGrant> {
  const { data } =
    await revokeSupportAccessApiV1WorkspacesWorkspaceIdSupportAccessGrantIdRevokePost({
      client,
      throwOnError: true,
      path: { workspace_id: workspaceId, grant_id: grantId },
    });
  return data;
}
