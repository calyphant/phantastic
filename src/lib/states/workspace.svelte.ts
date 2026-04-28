/**
 * src/lib/states/workspace.svelte.ts
 *
 * Workspace and connection state — the central hub most domain pages read from.
 *
 * Key principle: components read `currentConnection` (the full ConnectionResponse
 * object), not just an ID. This means they can check:
 *   - capabilities.privileges.is_read_only → hide write UI
 *   - status → show sleeping/unreachable pill
 *   - cloud_provider → show provider icon
 *   - capabilities.has_pgvector → show vector features
 *
 * Connection selection:
 *   Setting `currentConnectionId` automatically resolves `currentConnection`.
 *   The Topbar <select> binds to `currentConnectionId`.
 *
 * Invalidation:
 *   The WS `schema_changed` event calls invalidateConnections() so the
 *   connection's capabilities (e.g. newly installed extensions) are refreshed.
 */

import type { WorkspaceSummary, ConnectionResponse } from "$lib/api/types.js";

// ─── State ────────────────────────────────────────────────────────────────────

export const workspaceState = $state({
  current: null as WorkspaceSummary | null,
  all: [] as WorkspaceSummary[],
  connections: [] as ConnectionResponse[],
  currentConnectionId: null as string | null,
  /** True while connections are being fetched/refreshed. */
  loadingConnections: false,
});

// ─── Derived ──────────────────────────────────────────────────────────────────

export const currentConnection = $derived(
  workspaceState.connections.find(
    (c) => c.id === workspaceState.currentConnectionId
  ) ?? workspaceState.connections[0] ?? null
);

export const isReadOnly = $derived(
  currentConnection?.capabilities.privileges.is_read_only ?? false
);

export const hasVectorSupport = $derived(
  currentConnection?.capabilities.has_pgvector ?? false
);

export const connectionStatus = $derived(
  currentConnection?.status ?? null
);

export const isConnectionHealthy = $derived(
  currentConnection?.status === "active"
);

// ─── Actions ──────────────────────────────────────────────────────────────────

export function setWorkspace(workspace: WorkspaceSummary): void {
  workspaceState.current = workspace;
}

export function setConnections(connections: ConnectionResponse[]): void {
  workspaceState.connections = connections;
  // Auto-select first if nothing is selected or selection no longer valid
  if (
    !workspaceState.currentConnectionId ||
    !connections.find((c) => c.id === workspaceState.currentConnectionId)
  ) {
    workspaceState.currentConnectionId = connections[0]?.id ?? null;
  }
}

export function upsertConnection(connection: ConnectionResponse): void {
  const idx = workspaceState.connections.findIndex((c) => c.id === connection.id);
  if (idx >= 0) {
    workspaceState.connections[idx] = connection;
  } else {
    workspaceState.connections = [connection, ...workspaceState.connections];
    workspaceState.currentConnectionId ??= connection.id;
  }
}

export function removeConnection(connectionId: string): void {
  workspaceState.connections = workspaceState.connections.filter(
    (c) => c.id !== connectionId
  );
  if (workspaceState.currentConnectionId === connectionId) {
    workspaceState.currentConnectionId = workspaceState.connections[0]?.id ?? null;
  }
}

/**
 * Refresh connections from the API. Called by the WS event handler
 * when a connection's status may have changed.
 */
export async function invalidateConnections(token: string): Promise<void> {
  workspaceState.loadingConnections = true;
  try {
    const { connections } = await import("$lib/api/index.js");
    const result = await connections.listConnections({ token });
    if (result.ok) {
      setConnections(result.data.items);
    }
  } finally {
    workspaceState.loadingConnections = false;
  }
}