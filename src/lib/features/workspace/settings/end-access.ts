import type { QueryClient } from "@tanstack/svelte-query";
import { goto } from "$app/navigation";
import { leaveWorkspace, type WorkspaceSummary } from "#lib/api/index.ts";
import { workspacesKeys } from "#lib/features/workspaces/keys.ts";
import { localizeHref } from "#paraglide/runtime.js";

/**
 * After a leave or a delete (D14): drop this browser's token and cookies for the workspace
 * (which also clears the last-used cookie when it names it), take it out of the cached list so
 * the switcher stops offering it, and go to `/workspaces`. Other tabs are ended by the socket.
 */
export async function endWorkspaceAccess(queryClient: QueryClient, workspaceId: string) {
  await leaveWorkspace(workspaceId);
  queryClient.setQueryData<WorkspaceSummary[]>(workspacesKeys.list(), (list) =>
    list?.filter((ws) => ws.id !== workspaceId)
  );
  void queryClient.invalidateQueries({ queryKey: workspacesKeys.list() });
  // eslint-disable-next-line svelte/no-navigation-without-resolve -- localised
  await goto(localizeHref("/workspaces"), { replace: true, refreshAll: true });
}
