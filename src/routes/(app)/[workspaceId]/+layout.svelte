<style>
  .ws-layout {
    display: grid;
    grid-template-columns: 240px 1fr;
    min-height: calc(100vh - 52px);
    transition: grid-template-columns 0.2s ease;
  }
  .ws-layout.ws-sidebar-collapsed {
    grid-template-columns: 48px 1fr;
  }
  .ws-sidebar-collapsed .ws-sidebar-header a,
  .ws-sidebar-collapsed .ws-sidebar-nav {
    display: none;
  }

  /* Sidebar */
  .ws-sidebar {
    background: var(--surface, #1e1e2e);
    border-right: 1px solid var(--border, #333);
    overflow-y: auto;
    display: flex;
    flex-direction: column;
  }
  .ws-sidebar-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 14px;
    border-bottom: 1px solid var(--border, #333);
    min-height: 44px;
  }
  .ws-workspace-name {
    font-size: 0.8125rem;
    font-weight: 700;
    color: var(--text-primary, #e0e0e0);
    text-decoration: none;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ws-workspace-name:hover {
    color: var(--accent, #6366f1);
  }
  .ws-sidebar-toggle {
    background: none;
    border: none;
    color: var(--text-muted, #666);
    cursor: pointer;
    padding: 4px;
    border-radius: 4px;
    display: flex;
    align-items: center;
    flex-shrink: 0;
  }
  .ws-sidebar-toggle:hover {
    color: var(--text-primary, #e0e0e0);
    background: var(--surface-hover, rgba(255, 255, 255, 0.05));
  }

  /* Nav sections */
  .ws-sidebar-nav {
    flex: 1;
    padding: 8px 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .ws-nav-section {
    padding: 4px 8px;
  }
  .ws-nav-section + .ws-nav-section {
    border-top: 1px solid var(--border, #333);
    margin-top: 4px;
    padding-top: 8px;
  }
  .ws-nav-label {
    display: block;
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--text-muted, #666);
    padding: 4px 6px 6px;
  }
  .ws-nav-link {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 10px;
    font-size: 0.8125rem;
    color: var(--text-secondary, #999);
    text-decoration: none;
    border-radius: var(--radius-md, 6px);
    transition: all 0.12s ease;
  }
  .ws-nav-link-button {
    width: 100%;
    border: 0;
    background: transparent;
    text-align: left;
    cursor: pointer;
  }
  .ws-nav-link:hover {
    color: var(--text-primary, #e0e0e0);
    background: var(--surface-hover, rgba(255, 255, 255, 0.04));
  }
  .ws-nav-link.active {
    color: var(--accent, #6366f1);
    background: rgba(99, 102, 241, 0.08);
    font-weight: 600;
  }
  .ws-nav-badge {
    margin-left: auto;
    font-size: 0.6875rem;
    background: var(--surface-hover, rgba(255, 255, 255, 0.06));
    padding: 1px 6px;
    border-radius: 999px;
    color: var(--text-muted, #666);
  }
  .ws-nav-connection {
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
  }
  .ws-nav-conn-name {
    font-size: 0.75rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 100%;
  }
  .ws-nav-add {
    color: var(--text-muted, #666);
    font-size: 0.75rem;
    margin-top: 4px;
  }
  .ws-nav-add:hover {
    color: var(--accent, #6366f1);
  }
  .ws-nav-empty {
    font-size: 0.75rem;
    color: var(--text-muted, #666);
    padding: 4px 10px;
    margin: 0;
  }

  /* Main */
  .ws-main {
    overflow-y: auto;
    padding: 24px 32px;
    min-width: 0;
  }

  /* Mobile */
  @media (max-width: 768px) {
    .ws-layout {
      grid-template-columns: 1fr;
    }
    .ws-sidebar {
      position: fixed;
      left: 0;
      top: 52px;
      bottom: 0;
      width: 240px;
      z-index: 100;
      transform: translateX(-100%);
      transition: transform 0.2s ease;
    }
    .ws-layout:not(.ws-sidebar-collapsed) .ws-sidebar {
      transform: translateX(0);
      box-shadow: 4px 0 16px rgba(0, 0, 0, 0.3);
    }
    .ws-main {
      padding: 16px;
    }
  }
</style>

<script lang="ts">
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import type { Snippet } from "svelte";
  import { authState } from "$lib/states/auth.svelte";
  import { workspaceState } from "$lib/states/workspace.svelte";
  import { connectionsState } from "$lib/states/connections.svelte";
  import { pushToast } from "$lib/states/notifications.svelte";
  import StatusPill from "$lib/components/StatusPill.svelte";
  import Spinner from "$lib/components/Spinner.svelte";
  import { createWsClient } from "$lib/api/ws";
  import type {
    ConnectionResponse,
    SignalEvent,
    WorkspaceMember,
    WorkspaceSummary,
    WsClient,
  } from "$lib/api/types";

  let {
    data,
    children,
  }: {
    data: {
      workspace: WorkspaceSummary;
      connections: ConnectionResponse[];
      members: WorkspaceMember[];
    };
    children: Snippet;
  } = $props();
  let sidebarOpen = $state(true);
  let _wsClient = $state<WsClient | null>(null);
  let _pingInterval = $state<ReturnType<typeof setInterval> | null>(null);

  function debounce<T extends (...args: never[]) => void>(fn: T, ms: number): T {
    let timer: ReturnType<typeof setTimeout> | null = null;
    return ((...args: Parameters<T>) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => fn(...args), ms);
    }) as T;
  }

  const refreshSchemaBlueprint = debounce(async () => {
    const { schemaState } = await import("$lib/states/schema.svelte");
    schemaState.invalidate();
  }, 250);

  // ── Initialize workspace state ──────────────────────────────────────────
  $effect(() => {
    workspaceState.setWorkspace(data.workspace);
    workspaceState.setConnections(data.connections);

    // Start heartbeat for the first connection
    if (data.connections.length > 0 && authState.accessToken) {
      connectionsState.startHeartbeat(data.connections[0].id, authState.accessToken);
    }

    return () => {
      connectionsState.stopHeartbeat();
    };
  });

  // ── WebSocket lifecycle ─────────────────────────────────────────────────
  $effect(() => {
    if (!authState.accessToken) return;

    const client = createWsClient({
      workspaceId: data.workspace.id,
      token: authState.accessToken,
      onEvent: handleWsEvent,
      onConnectionChange: (state) => {
        if (state === "connected") {
          // Connection restored — refresh data
        }
      },
      onTerminated: (code) => {
        if (code === 4001) {
          pushToast({ level: "error", title: "Session expired", body: "Please sign in again." });
          void goto("/login");
        } else if (code === 4003) {
          pushToast({
            level: "error",
            title: "Access revoked",
            body: "You no longer have access to this workspace.",
          });
          void goto("/workspaces");
        }
      },
    });

    client.connect();
    _wsClient = client;

    // Periodic ping to detect stale connections server-side
    const interval = setInterval(() => client.sendPing(), 30_000);
    _pingInterval = interval;

    return () => {
      clearInterval(interval);
      _pingInterval = null;
      client.disconnect();
      _wsClient = null;
    };
  });

  function handleWsEvent(event: SignalEvent) {
    switch (event.event) {
      case "schema_changed":
        refreshSchemaBlueprint();
        break;
      case "index_created":
        refreshSchemaBlueprint();
        pushToast({ level: "success", title: `Index created: ${event.entity_id ?? "unknown"}` });
        break;
      case "member_joined":
      case "member_left":
        pushToast({ level: "info", title: `Team updated: ${event.event.replace(/_/g, " ")}` });
        break;
      case "migration_applied":
        pushToast({ level: "success", title: "Migration applied successfully" });
        break;
      case "migration_failed":
        pushToast({
          level: "error",
          title: "Migration failed",
          body: "Check the migration queue for details.",
        });
        break;
      case "workspace_deleted":
        pushToast({ level: "warning", title: "This workspace has been deleted." });
        break;
      case "billing_plan_upgraded":
        pushToast({
          level: "success",
          title: "Plan upgraded!",
          body: "New limits are now active.",
        });
        break;
      case "ui_toast": {
        // Server-pushed toast (backup completed, backup failed, etc.)
        const meta = event.meta as { title?: string; body?: string; level?: string } | undefined;
        pushToast({
          level: (meta?.level as "info" | "success" | "error" | "warning") ?? "info",
          title: meta?.title ?? "Notification",
          body: meta?.body,
        });
        break;
      }
    }
  }

  // ── Navigation helpers ──────────────────────────────────────────────────
  const workspaceBase = $derived(`/${data.workspace.id}`);

  function isActive(path: string): boolean {
    return $page.url.pathname.startsWith(`${workspaceBase}${path}`);
  }
</script>

<div class="ws-layout" class:ws-sidebar-collapsed={!sidebarOpen}>
  <!-- Sidebar -->
  <aside class="ws-sidebar">
    <div class="ws-sidebar-header">
      <a href={workspaceBase + "/overview"} class="ws-workspace-name">
        {data.workspace.name}
      </a>
      <button
        class="ws-sidebar-toggle"
        onclick={() => (sidebarOpen = !sidebarOpen)}
        aria-label={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          {#if sidebarOpen}
            <polyline points="15 18 9 12 15 6" />
          {:else}
            <polyline points="9 18 15 12 9 6" />
          {/if}
        </svg>
      </button>
    </div>

    <nav class="ws-sidebar-nav" aria-label="Workspace navigation">
      <div class="ws-nav-section">
        <span class="ws-nav-label">Workspace</span>
        <a href="{workspaceBase}/overview" class="ws-nav-link" class:active={isActive("/overview")}>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            ><rect x="3" y="3" width="7" height="7" /><rect
              x="14"
              y="3"
              width="7"
              height="7"
            /><rect x="14" y="14" width="7" height="7" /><rect
              x="3"
              y="14"
              width="7"
              height="7"
            /></svg
          >
          Overview
        </a>
      </div>

      <div class="ws-nav-section">
        <span class="ws-nav-label">Database</span>
        <a href="{workspaceBase}/schema" class="ws-nav-link" class:active={isActive("/schema")}>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            ><ellipse cx="12" cy="5" rx="9" ry="3" /><path
              d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"
            /><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" /></svg
          >
          Schema
        </a>
        <a href="{workspaceBase}/data" class="ws-nav-link" class:active={isActive("/data")}>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            ><rect x="3" y="3" width="18" height="18" rx="2" ry="2" /><line
              x1="3"
              y1="9"
              x2="21"
              y2="9"
            /><line x1="9" y1="21" x2="9" y2="9" /></svg
          >
          Data
        </a>
        <a href="{workspaceBase}/queries" class="ws-nav-link" class:active={isActive("/queries")}>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            ><polyline points="16 18 22 12 16 6" /><polyline points="8 6 2 12 8 18" /></svg
          >
          Queries
        </a>
        <a
          href="{workspaceBase}/migrations"
          class="ws-nav-link"
          class:active={isActive("/migrations")}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            ><polyline points="1 4 1 10 7 10" /><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" /></svg
          >
          Migrations
        </a>
        <a
          href="{workspaceBase}/monitoring"
          class="ws-nav-link"
          class:active={isActive("/monitoring")}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12" /></svg
          >
          Monitoring
        </a>
        <a href="{workspaceBase}/ai" class="ws-nav-link" class:active={isActive("/ai")}>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            ><path
              d="M12 2a2 2 0 0 1 2 2c0 .74-.4 1.39-1 1.73V7h1a7 7 0 0 1 7 7h1a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-1.27A7 7 0 0 1 14 23h-4a7 7 0 0 1-6.73-4H2a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1h1a7 7 0 0 1 7-7h1V5.73c-.6-.34-1-.99-1-1.73a2 2 0 0 1 2-2z"
            /></svg
          >
          AI
        </a>
        <a href="{workspaceBase}/backups" class="ws-nav-link" class:active={isActive("/backups")}>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            ><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" /><polyline
              points="17 21 17 13 7 13 7 21"
            /><polyline points="7 3 7 8 15 8" /></svg
          >
          Backups
        </a>
        <a
          href="{workspaceBase}/extensions"
          class="ws-nav-link"
          class:active={isActive("/extensions")}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            ><path
              d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"
            /></svg
          >
          Extensions
        </a>
      </div>

      <div class="ws-nav-section">
        <span class="ws-nav-label">Connections</span>
        {#if workspaceState.loadingConnections}
          <div style="padding: 8px 12px;"><Spinner size="xs" /></div>
        {:else if workspaceState.connections.length === 0}
          <p class="ws-nav-empty">No connections yet</p>
        {:else}
          {#each workspaceState.connections as conn (conn.id)}
            <button
              type="button"
              class="ws-nav-link ws-nav-link-button ws-nav-connection"
              class:active={workspaceState.currentConnectionId === conn.id}
              onclick={() => {
                workspaceState.currentConnectionId = conn.id;
                if (authState.accessToken) {
                  connectionsState.startHeartbeat(conn.id, authState.accessToken);
                }
              }}
            >
              <StatusPill status={conn.status} />
              <span class="ws-nav-conn-name">{conn.name}</span>
            </button>
          {/each}
        {/if}
        <a href="{workspaceBase}/connections/new" class="ws-nav-link ws-nav-add">
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            ><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg
          >
          Add connection
        </a>
      </div>

      <div class="ws-nav-section">
        <span class="ws-nav-label">Settings</span>
        <a
          href="{workspaceBase}/settings/general"
          class="ws-nav-link"
          class:active={isActive("/settings/general")}>General</a
        >
        <a
          href="{workspaceBase}/settings/team"
          class="ws-nav-link"
          class:active={isActive("/settings/team")}
        >
          Team
          <span class="ws-nav-badge">{data.members.length}</span>
        </a>
        <a
          href="{workspaceBase}/settings/billing"
          class="ws-nav-link"
          class:active={isActive("/settings/billing")}>Billing</a
        >
      </div>
    </nav>
  </aside>

  <!-- Main content area -->
  <div class="ws-main">
    {@render children()}
  </div>
</div>
