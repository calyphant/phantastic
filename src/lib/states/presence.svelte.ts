/**
 * src/lib/states/presence.svelte.ts
 *
 * WebSocket lifecycle and real-time event routing.
 *
 * This is the nervous system. It:
 *   1. Manages the WS connection (connect / disconnect / reconnect)
 *   2. Tracks connection state for the Topbar indicator
 *   3. Routes each SignalEvent to the correct domain state action
 *   4. Implements the 250ms debounce on schema refetches to protect the DB pool
 *
 * Usage (in the workspace layout):
 *   import { initPresence, destroyPresence } from '$lib/states/presence.svelte';
 *
 *   $effect(() => {
 *     initPresence({ workspaceId, token });
 *     return () => destroyPresence();
 *   });
 *
 * WS close codes:
 *   4001  → Missing token → redirect to login
 *   4003  → Access revoked → DO NOT reconnect, redirect to workspace selector
 *   1008  → Rate limited → exponential backoff ≥5s (handled inside ws.ts)
 */

import { createWsClient } from "$lib/api/ws.ts";
import type { WsClient } from "$lib/api/ws.ts";
import type { SignalEvent } from "$lib/api/types.ts";

// ─── State ────────────────────────────────────────────────────────────────────

export const presenceState = $state({
  connected: false,
  connecting: false,
  /** Permanently terminated — do not attempt to reconnect. */
  terminated: false,
  lastEvent: null as SignalEvent | null,
  /** Queue of recent events for debug / audit purposes. */
  recentEvents: [] as SignalEvent[],
});

// ─── Debounce util ────────────────────────────────────────────────────────────

function debounce<T extends (...args: never[]) => void>(fn: T, ms: number): T {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return ((...args: Parameters<T>) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  }) as T;
}

// ─── Event router ─────────────────────────────────────────────────────────────
// All HTTP refetch calls triggered by WS events are wrapped in 250ms debounce
// to prevent Postgres pool exhaustion from rapid schema mutations.

let token = "";

const handleSchemaChanged = debounce(async () => {
  const { schemaState } = await import("./schema.svelte.js");
  schemaState.invalidate();
}, 250);

const handleMigrationEvent = debounce(async () => {
  const { migrationsState } = await import("./migrations.svelte.js");
  migrationsState.invalidate();
}, 250);

async function routeEvent(event: SignalEvent): Promise<void> {
  presenceState.lastEvent = event;
  presenceState.recentEvents = [event, ...presenceState.recentEvents].slice(0, 20);

  switch (event.event) {
    case "schema_changed":
      handleSchemaChanged();
      break;

    case "migration_applied":
    case "migration_failed":
      handleMigrationEvent();
      break;

    case "member_joined":
    case "member_left": {
      // If the evicted entity is the current user, WS will close with 4003 anyway.
      // We still refresh the member list via the team state.
      const { teamsState } = await import("./teams.svelte.js");
      teamsState.invalidateMembers();
      break;
    }

    case "index_created":
      handleSchemaChanged();
      break;

    case "workspace_deleted":
      // WS closes with 4003 after this event — handled by onTerminated below.
      break;

    case "row_lock_claimed":
    case "row_lock_released": {
      const { tablesState } = await import("./tables.svelte.js");
      tablesState.invalidateLocks(event.entity_id);
      break;
    }

    case "ui_toast": {
      const { pushToast } = await import("./notifications.svelte.js");
      pushToast({ level: "info", title: "Update", body: undefined });
      break;
    }

    case "share_link_revoked":
    case "pong":
      break;
  }
}

// ─── Client lifecycle ─────────────────────────────────────────────────────────

let wsClient: WsClient | null = null;

export function initPresence(opts: {
  workspaceId: string;
  token: string;
  onTerminated?: () => void;
}): void {
  token = opts.token;

  wsClient = createWsClient({
    workspaceId: opts.workspaceId,
    token: opts.token,
    onEvent: routeEvent,
    onConnectionChange: (state) => {
      presenceState.connected = state === "connected";
      presenceState.connecting = state === "connecting";
      presenceState.terminated = state === "terminated";
    },
    onTerminated: (code) => {
      presenceState.terminated = true;
      // 4003 = access revoked or workspace deleted → caller redirects to workspace selector
      // 4001 = missing token → caller redirects to login
      opts.onTerminated?.();
      void code;
    },
  });

  wsClient.connect();
}

export function destroyPresence(): void {
  wsClient?.disconnect();
  wsClient = null;
  presenceState.connected = false;
  presenceState.connecting = false;
}

export function sendPing(): void {
  wsClient?.sendPing();
}