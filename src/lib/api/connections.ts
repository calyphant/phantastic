import type { Client } from "./client";
import {
  getConnectionApiV1ConnectionsConnectionIdGet,
  getWorkspaceSummaryApiV1ConnectionsSummaryGet,
  listConnectionsApiV1ConnectionsGet,
} from "./generated/sdk.gen";
import type {
  ConnectionResponse,
  PaginatedResponseConnectionResponse,
  SummaryAttentionItem,
  SummaryApprovalItem,
  SummaryFailedBackupItem,
  WorkspaceSummaryResponse,
} from "./generated/types.gen";

export type { PaginatedResponseConnectionResponse as ConnectionPage };
export type {
  SummaryApprovalItem,
  SummaryAttentionItem,
  SummaryFailedBackupItem,
  WorkspaceSummaryResponse,
};

/** `GET /connections/{connection_id}`, with a workspace-scoped client. */
export async function getConnection(
  client: Client,
  connectionId: string
): Promise<ConnectionResponse> {
  const { data } = await getConnectionApiV1ConnectionsConnectionIdGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
  });
  return data;
}

/** `GET /connections`: one page of the workspace's connections (limit 1 to 100, default 50). */
export async function listConnections(
  client: Client,
  page: { limit?: number; offset?: number } = {},
  signal?: AbortSignal
): Promise<PaginatedResponseConnectionResponse> {
  const { data } = await listConnectionsApiV1ConnectionsGet({
    client,
    throwOnError: true,
    query: page,
    signal,
  });
  return data;
}

/**
 * `GET /connections/summary`: what needs attention across the workspace (members only; a guest is
 * refused with `403 SHARE_GUEST_FORBIDDEN`). Each part carries its exact `count` and up to 20
 * items. A failure throws: it is never read as zero (D1).
 */
export async function getWorkspaceSummary(
  client: Client,
  signal?: AbortSignal
): Promise<WorkspaceSummaryResponse> {
  const { data } = await getWorkspaceSummaryApiV1ConnectionsSummaryGet({
    client,
    throwOnError: true,
    signal,
  });
  return data;
}
