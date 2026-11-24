import type { QueryClient } from "@tanstack/svelte-query";
import type { ConnectionResponse } from "#lib/api/index.ts";
import { workspaceKeys } from "#lib/features/workspace/keys.ts";
import { connectionDetailQuery } from "../detail.svelte.ts";
import { connectionsKeys } from "../keys.ts";

/**
 * A mutation's answer becomes the open connection (D17), and the list and the board read again,
 * since the name, status or TLS a card shows may have changed.
 */
export async function storeConnection(queryClient: QueryClient, next: ConnectionResponse) {
  queryClient.setQueryData(connectionsKeys.detail(next.workspace_id, next.id), next);
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: connectionsKeys.list(next.workspace_id) }),
    queryClient.invalidateQueries({
      queryKey: workspaceKeys.board(next.workspace_id, "connections"),
    }),
  ]);
}

/** Read the connection again, for an answer whose body is not to be trusted (D9). */
export const refetchConnection = (queryClient: QueryClient, connection: ConnectionResponse) =>
  queryClient.fetchQuery({
    ...connectionDetailQuery(connection.workspace_id, connection.id),
    staleTime: 0,
  });
