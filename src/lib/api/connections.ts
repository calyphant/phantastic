import type { Client } from "./client";
import {
  getConnectionApiV1ConnectionsConnectionIdGet,
  listConnectionsApiV1ConnectionsGet,
} from "./generated/sdk.gen";
import type {
  ConnectionResponse,
  PaginatedResponseConnectionResponse,
} from "./generated/types.gen";

export type { PaginatedResponseConnectionResponse as ConnectionPage };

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
