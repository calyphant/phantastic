import { createQuery, useQueryClient } from "@tanstack/svelte-query";
import { toast } from "svelte-sonner";
import { browser } from "$app/env";
import { goto } from "$app/navigation";
import {
  browserClient,
  getConnection,
  isApiError,
  workspace,
  type ConnectionResponse,
} from "#lib/api/index.ts";
import { seedFromLoad } from "#lib/features/query/seed.ts";
import { pathOf } from "#lib/features/shell/routes.ts";
import { NOTICES } from "#lib/notices.ts";
import { connectionsKeys } from "./keys.ts";

// The one source for the open connection (D17). The guard's `load` seeds it; the workspace layout,
// the banners, the overview and settings all read this query, so a socket refetch
// (`connection_lifecycle_changed`) or a mutation's answer reaches every one of them at once.

export interface DetailInput {
  workspaceId: string;
  /** `null` outside a connection page: the query is then off. */
  connectionId: string | null;
  /** The guard's read, with when it was made. */
  seed?: { data: ConnectionResponse; loadedAt: number } | null;
}

export const connectionDetailQuery = (
  workspaceId: string,
  connectionId: string,
  seed?: DetailInput["seed"]
) => ({
  queryKey: connectionsKeys.detail(workspaceId, connectionId),
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    getConnection(browserClient(workspace(workspaceId)), connectionId, signal),
  // Only a seed for this very connection: a page change must never show the last one's data.
  ...(seed && seed.data.id === connectionId ? seedFromLoad(seed.data, seed.loadedAt) : {}),
});

/**
 * The open connection as a query. A `404` means it was deleted (here or in another tab, D15): the
 * entry is dropped so nothing stale is shown again, and the person goes to the list with the same
 * notice the guard gives.
 */
export function createConnectionDetail(input: () => DetailInput) {
  const queryClient = useQueryClient();
  const query = createQuery(() => {
    const { workspaceId, connectionId, seed } = input();
    return {
      ...connectionDetailQuery(workspaceId, connectionId ?? "", seed),
      enabled: browser && connectionId !== null,
    };
  });

  $effect(() => {
    const { workspaceId, connectionId } = input();
    const error = query.error;
    if (!connectionId || !isApiError(error) || error.status !== 404) return;
    queryClient.removeQueries({ queryKey: connectionsKeys.detail(workspaceId, connectionId) });
    void queryClient.invalidateQueries({ queryKey: connectionsKeys.list(workspaceId) });
    toast.warning(NOTICES.connection_not_found());
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it
    void goto(pathOf("/w/[workspaceId]/connections", { workspaceId }), { replace: true });
  });

  return {
    /** The connection, from the query, else the guard's seed while the query has nothing yet. */
    get current(): ConnectionResponse | undefined {
      const { connectionId, seed } = input();
      if (!connectionId) return undefined;
      const data = query.data;
      if (data && data.id === connectionId) return data;
      return seed && seed.data.id === connectionId ? seed.data : undefined;
    },
    get query() {
      return query;
    },
  };
}
