import { createQuery } from "@tanstack/svelte-query";
import type { ConnectionResponse } from "#lib/api/index.ts";
import { connectionDetailQuery } from "../detail.svelte.ts";

/**
 * The open connection for a page under `/c/[connectionId]` (D17): the same query the workspace
 * layout holds, seeded from the guard's read. The layout owns the `404` redirect, so a page only
 * reads. `current` falls back to the seed while the query has nothing for this id yet.
 */
export function useConnection(
  input: () => { workspaceId: string; connection: ConnectionResponse; loadedAt: number }
) {
  const query = createQuery(() => {
    const { workspaceId, connection, loadedAt } = input();
    return connectionDetailQuery(workspaceId, connection.id, { data: connection, loadedAt });
  });
  return {
    get current(): ConnectionResponse {
      const { connection } = input();
      const data = query.data;
      return data && data.id === connection.id ? data : connection;
    },
  };
}
