import type { QueryClient } from "@tanstack/svelte-query";
import { workspace } from "#lib/api/index.ts";
import { areaKey } from "#lib/features/query/keys.ts";

// Keeping the viewer's role current (foundations.md, F2). The role the shell gates on comes from
// the workspace layout's server `load`, so it is as old as the page. Two signals say it changed:
// a workspace call refused with `INSUFFICIENT_ROLE`, and the socket's `member_role_changed` for
// the viewer. Either reloads the role and what depends on it; the backend reads the current role
// on every request, so nothing is retried here (C7).

/** What the workspace layout `load` declares with `depends`, so the role can be reloaded alone. */
export const WORKSPACE_ROLE = "app:workspace-role";

export interface RoleRefresh {
  /** Reload the layout data that holds the role: SvelteKit's `invalidate`. */
  invalidate: (dependency: string) => Promise<void>;
  queryClient: QueryClient;
}

/**
 * Reload the viewer's role in one workspace and mark its connection data stale. Calls that land
 * while a reload runs share it, so a burst of refusals from one screen reloads once.
 */
export function createRoleRefresh({ invalidate, queryClient }: RoleRefresh) {
  const running = new Map<string, Promise<void>>();
  return function refreshRole(workspaceId: string): Promise<void> {
    const current = running.get(workspaceId);
    if (current) return current;
    const scope = workspace(workspaceId);
    const reload = Promise.all([
      invalidate(WORKSPACE_ROLE),
      queryClient.invalidateQueries({ queryKey: areaKey(scope, "connections") }),
    ])
      .then(() => undefined)
      .finally(() => running.delete(workspaceId));
    running.set(workspaceId, reload);
    return reload;
  };
}
