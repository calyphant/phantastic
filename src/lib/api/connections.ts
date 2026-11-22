import type { Client } from "./client";
import { getConnectionApiV1ConnectionsConnectionIdGet } from "./generated/sdk.gen";
import type { ConnectionResponse } from "./generated/types.gen";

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
