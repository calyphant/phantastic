import type { WorkspaceSummary } from "$lib/types/auth";
import type { ConnectionResponse } from "$lib/types/connections";

export const workspaceState = $state({
  current: null as WorkspaceSummary | null,
  all: [] as WorkspaceSummary[],
  connections: [] as ConnectionResponse[],
  currentConnectionId: null as string | null,
});

export const hasWorkspace = $derived(Boolean(workspaceState.current));

export const currentConnection = $derived(
  workspaceState.connections.find(
    (c) => c.id === workspaceState.currentConnectionId,
  ) ??
    workspaceState.connections[0] ??
    null,
);
