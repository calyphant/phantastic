/**
 * src/lib/states/presence.svelte.ts
 *
 * WebSocket lifecycle and real-time event routing.
 *
 * Manages the WS connection, tracks connection state for the Topbar indicator,
 * routes each SignalEvent to the correct domain state, and debounces
 * HTTP refetches to protect the Postgres connection pool.
 *
 * Usage in workspace layout:
 * $effect(() => {
 * presenceState.init({ workspaceId, token, currentUserId, onTerminated });
 * return () => presenceState.destroy();
 * });
 *
 * WS close codes:
 * 4001 → Missing token → redirect to login
 * 4003 → Access revoked → DO NOT reconnect, redirect to workspace selector
 * 1008 → Rate limited → exponential backoff ≥5s (handled inside ws.ts)
 */

import { createWsClient } from "$lib/api/ws.js";
import type { WsClient, SignalEvent, WsCloseCode } from "$lib/api/types.js";

// ─── State ────────────────────────────────────────────────────────────────────

export const presenceState = $state({
  connected: false,
  connecting: false,
  /** Permanently terminated — do not reconnect. */
  terminated: false,
  lastEvent: null as SignalEvent | null,

  _client: null as WsClient | null,
  _currentUserId: null as string | null,
  _token: null as string | null,

  // ── Lifecycle ──────────────────────────────────────────────────────────

  init(opts: {
    workspaceId: string;
    token: string;
    currentUserId: string;
    shareToken?: string;
    onTerminated?: (code: WsCloseCode) => void;
  }): void {
    presenceState._token = opts.token;
    presenceState._currentUserId = opts.currentUserId;

    presenceState._client = createWsClient({
      workspaceId: opts.workspaceId,
      token: opts.token,
      shareToken: opts.shareToken,
      onEvent: routeEvent,
      onConnectionChange: (state) => {
        presenceState.connected = state === "connected";
        presenceState.connecting = state === "connecting";
        presenceState.terminated = state === "terminated";
      },
      onTerminated: (code: WsCloseCode) => {
        presenceState.terminated = true;
        opts.onTerminated?.(code);
      },
    });

    presenceState._client.connect();
  },

  destroy(): void {
    presenceState._client?.disconnect();
    presenceState._client = null;
    presenceState.connected = false;
    presenceState.connecting = false;
  },

  sendPing(): void {
    presenceState._client?.sendPing();
  },
});

// ─── Debounce ─────────────────────────────────────────────────────────────────

function debounce<T extends (...args: never[]) => void>(fn: T, ms: number): T {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return ((...args: Parameters<T>) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  }) as T;
}

// ─── Event router ─────────────────────────────────────────────────────────────
// All HTTP refetch calls triggered by WS events are debounced 250ms to prevent
// Postgres pool exhaustion from rapid schema mutations.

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

  switch (event.event) {
    case "schema_changed":
    case "index_created":
      handleSchemaChanged();
      break;

    case "migration_applied":
    case "migration_failed":
      handleMigrationEvent();
      break;

    case "member_joined":
      {
        const { teamsState } = await import("./teams.svelte.js");
        teamsState.invalidateMembers();
      }
      break;

    case "member_left":
      {
        const { teamsState } = await import("./teams.svelte.js");
        teamsState.invalidateMembers();

        // If the evicted entity is the current user, close the WS.
        // The server will also close with 4003 momentarily, but we act first.
        if (
          event.entity_id &&
          presenceState._currentUserId &&
          event.entity_id === presenceState._currentUserId
        ) {
          presenceState.destroy();
          presenceState.terminated = true;
        }
      }
      break;

    case "row_lock_claimed":
      {
        // The WS event carries entity_id as "tableName:pkValue" but does NOT
        // carry the full RowLock holder object or a connectionId. We therefore
        // update local lock state optimistically using claimLock(), which only
        // needs the entity_id and a minimal holder shape.
        //
        // NOTE: The minimal lock entry has user_email: "" because the WS event
        // only carries role (user_id), not the full user profile. Any UI that
        // shows "locked by user@example.com" MUST call tables.getTableLocks()
        // and update tablesState via setLocks() after the API responds.
        // The optimistic entry is only used for the cell "locked" indicator.
        //
        // We intentionally do NOT call invalidateLocks() here because
        // connectionId is unavailable in the event payload.
        const { tablesState } = await import("./tables.svelte.js");
        if (event.entity_id) {
          tablesState.claimLock(event.entity_id, {
            user_id: event.role ?? "unknown",
            user_email: "",   // blank until component calls getTableLocks()
            claimed_at: new Date().toISOString(),
            ttl: 30,
          });
        }
      }
      break;

    case "row_lock_released":
      {
        const { tablesState } = await import("./tables.svelte.js");
        if (event.entity_id) {
          tablesState.releaseLock(event.entity_id);
        }
      }
      break;

    case "workspace_deleted":
      // Server closes the socket with 4003 after this event.
      // onTerminated handler in init() will fire and caller redirects.
      presenceState.destroy();
      presenceState.terminated = true;
      break;

    case "share_link_revoked":
      {
        // Entity check for the connected user's share link is handled in ws.ts.
        // Here we just update the share link list in teams state.
        const { teamsState } = await import("./teams.svelte.js");
        if (event.entity_id) {
          teamsState.removeShareLink(event.entity_id);
        }
      }
      break;

    case "ui_toast":
      {
        const { notificationsState } = await import("./notifications.svelte.js");
        // Server sends title in the `meta` field — fall back to generic message.
        const title =
          typeof event.meta?.title === "string" ? event.meta.title : "Update";
        const body =
          typeof event.meta?.body === "string" ? event.meta.body : undefined;
        notificationsState.pushToast({ level: "info", title, body });
      }
      break;

    // FIX: `billing_plan_upgraded` is now in WsEventType so this case no longer
    // needs an unsafe cast. Previously: `case "billing_plan_upgraded" as SignalEvent["event"]`
    //
    // Fired by the Flutterwave webhook after a successful payment. Forces a
    // billing state reload so tier limits, plan badge, and feature gates all
    // reflect the new tier without requiring a page reload.
    case "billing_plan_upgraded":
      {
        if (presenceState._token) {
          const { billingState } = await import("./billing.svelte.js");
          billingState.invalidate(presenceState._token);
        }
      }
      break;

    case "pong":
      break;
  }
}