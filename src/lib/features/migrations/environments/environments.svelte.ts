import { createQuery, type QueryClient } from "@tanstack/svelte-query";
import {
  browserClient,
  listEnvironments,
  workspace,
  type MigrationEnvironmentListResponse,
  type Scope,
} from "#lib/api/index.ts";
import { migrationsKeys } from "../keys.ts";

// The environments read (Phase 6 task 64, D28): the workspace's list in the order returned
// (promotion order, then name), shared by the settings page and the promotion dialog through
// one query key, so the two views read one request and never disagree.

export function environmentsQueryOptions(scope: Scope) {
  return {
    queryKey: migrationsKeys.environments(scope),
    queryFn: ({ signal }: { signal: AbortSignal }): Promise<MigrationEnvironmentListResponse> =>
      listEnvironments(browserClient(scope), signal),
  };
}

export function createEnvironments(input: () => { workspaceId: string }) {
  return createQuery(() => environmentsQueryOptions(workspace(input().workspaceId)));
}

export function invalidateEnvironments(queryClient: QueryClient, scope: Scope): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: migrationsKeys.environments(scope) });
}
