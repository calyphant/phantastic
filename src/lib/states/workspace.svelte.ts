/**
 * src/lib/states/workspace.svelte.ts
 *
 * Workspace and connection state — the central hub all domain pages read from.
 *
 * Components read `workspaceState.currentConnection` (the full ConnectionResponse)
 * to check: is_read_only, status, cloud_provider, has_pgvector, etc.
 * They do NOT deal with raw IDs for capability checks.
 */

import type { WorkspaceSummary, ConnectionResponse } from "$lib/api/types.js";

type WorkspaceState = {
  current: WorkspaceSummary | null;
  all: WorkspaceSummary[];
  connections: ConnectionResponse[];
  currentConnectionId: string | null;
  loadingConnections: boolean;
  /** FIX: was missing — invalidate() silently no-oped on API error. */
  connectionsError: string | null;

  readonly currentConnection: ConnectionResponse | null;
  readonly isReadOnly: boolean;
  readonly hasVectorSupport: boolean;
  readonly connectionStatus: ConnectionResponse["status"] | null;
  readonly isConnectionHealthy: boolean;

  setWorkspace(workspace: WorkspaceSummary): void;
  setConnections(connections: ConnectionResponse[]): void;
  upsertConnection(connection: ConnectionResponse): void;
  removeConnection(connectionId: string): void;
  invalidate(token: string): Promise<void>;
};

export const workspaceState = $state<WorkspaceState>({
  current: null as WorkspaceSummary | null,
  all: [] as WorkspaceSummary[],
  connections: [] as ConnectionResponse[],
  currentConnectionId: null as string | null,
  loadingConnections: false,
  connectionsError: null as string | null,

  // ── Derived-style getters ───────────────────────────────────────────────

  get currentConnection(): ConnectionResponse | null {
    return (
      this.connections.find((c) => c.id === this.currentConnectionId) ??
      this.connections[0] ??
      null
    );
  },

  get isReadOnly(): boolean {
    return this.currentConnection?.capabilities.privileges.is_read_only ?? false;
  },

  get hasVectorSupport(): boolean {
    return this.currentConnection?.capabilities.has_pgvector ?? false;
  },

  get connectionStatus(): ConnectionResponse["status"] | null {
    return this.currentConnection?.status ?? null;
  },

  get isConnectionHealthy(): boolean {
    return this.currentConnection?.status === "active";
  },

  // ── Actions ────────────────────────────────────────────────────────────

  setWorkspace(workspace: WorkspaceSummary): void {
    workspaceState.current = workspace;
  },

  setConnections(connections: ConnectionResponse[]): void {
    this.connections = connections;
    if (!this.currentConnectionId || !connections.find((c) => c.id === this.currentConnectionId)) {
      this.currentConnectionId = connections[0]?.id ?? null;
    }
  },

  upsertConnection(connection: ConnectionResponse): void {
    const idx = this.connections.findIndex((c) => c.id === connection.id);
    if (idx >= 0) {
      this.connections[idx] = connection;
    } else {
      this.connections = [connection, ...this.connections];
      this.currentConnectionId ??= connection.id;
    }
  },

  removeConnection(connectionId: string): void {
    this.connections = this.connections.filter((c) => c.id !== connectionId);
    if (this.currentConnectionId === connectionId) {
      this.currentConnectionId = this.connections[0]?.id ?? null;
    }
  },

  /**
   * Refresh connections list from API.
   * Called by WS event handlers when connection status changes.
   *
   * FIX: previously silently swallowed API errors — now sets connectionsError
   * so callers (e.g. a toast handler in the layout) can surface the failure.
   */
  async invalidate(token: string): Promise<void> {
    workspaceState.loadingConnections = true;
    workspaceState.connectionsError = null;
    try {
      const { connections } = await import("$lib/api/index.js");
      const result = await connections.listConnections({ token });
      if (result.ok) {
        workspaceState.setConnections(result.data.items);
      } else {
        workspaceState.connectionsError = result.error.error;
      }
    } finally {
      workspaceState.loadingConnections = false;
    }
  },
});