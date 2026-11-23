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
