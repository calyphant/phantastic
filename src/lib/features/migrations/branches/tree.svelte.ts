import { createQuery, type QueryClient } from "@tanstack/svelte-query";
import {
  browserClient,
  getSeriesTree,
  workspace,
  type MigrationSeriesTreeResponse,
  type Scope,
} from "#lib/api/index.ts";
import { migrationsKeys } from "../keys.ts";

// The one series tree read (Phase 6 task 56, D23): `limit: 500`, the server's order, shared by the
// switcher, the canvas and the list through one query key, so the three views read one request
// and never disagree. `getSeriesTree` already sends the limit; this module only owns the key.

export function branchTreeQueryOptions(scope: Scope, connectionId: string) {
  return {
    queryKey: migrationsKeys.tree(scope, connectionId),
    queryFn: ({ signal }: { signal: AbortSignal }): Promise<MigrationSeriesTreeResponse> =>
      getSeriesTree(browserClient(scope), connectionId, signal),
  };
}

export function createBranchTree(input: () => { workspaceId: string; connectionId: string }) {
  return createQuery(() => {
    const { workspaceId, connectionId } = input();
    return branchTreeQueryOptions(workspace(workspaceId), connectionId);
  });
}

export function invalidateBranchTree(
  queryClient: QueryClient,
  scope: Scope,
  connectionId: string
): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: migrationsKeys.tree(scope, connectionId) });
}
