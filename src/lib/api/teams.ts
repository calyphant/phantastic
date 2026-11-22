import type { Client } from "./client";
import { listWorkspacesApiV1TeamsWorkspacesGet } from "./generated/sdk.gen";
import type { WorkspaceSummary } from "./generated/types.gen";

export type { WorkspaceSummary };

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
