import type { Client } from "./client";
import {
  createWorkspaceEndpointApiV1TeamsWorkspacesPost,
  listWorkspacesApiV1TeamsWorkspacesGet,
} from "./generated/sdk.gen";
import type {
  CreateWorkspaceRequest,
  WorkspaceCreatedResponse,
  WorkspaceSummary,
} from "./generated/types.gen";

export type { CreateWorkspaceRequest, WorkspaceCreatedResponse, WorkspaceSummary };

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
 * tab may have used the last one). The route takes no `Idempotency-Key`, so a retry is the
 * person's own new attempt, never an automatic one (C14).
 */
export async function createWorkspace(
  client: Client,
  body: CreateWorkspaceRequest
): Promise<WorkspaceCreatedResponse> {
  const { data } = await createWorkspaceEndpointApiV1TeamsWorkspacesPost({
    client,
    throwOnError: true,
    body,
  });
  return data;
}
