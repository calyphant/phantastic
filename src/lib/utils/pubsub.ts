// src/lib/utils/pubsub.ts
// ── WebSocket / PubSub ────────────────────────────────────────────────────────
// URL: ws[s]://host/api/v1/teams/workspaces/{workspace_id}/ws?token=<jwt_or_share_link_token>

import { presenceState } from "$lib/states/presence.svelte";

/**
 * All WS events pushed from server.
 *
 * UI rules per event:
 * - schema_changed       → debounce 250ms then re-fetch schema
 * - migration_applied    → refresh migration list
 * - migration_failed     → show error badge + notification
 * - member_joined        → refresh member list
 * - member_left          → refresh member list; if entity_id === your user_id, close socket (4003)
 * - row_lock_claimed     → update cell UI to "locked" state
 * - row_lock_released    → update cell UI to "unlocked" state
 * - index_created        → refresh schema indexes
 * - workspace_deleted    → close socket immediately; redirect to workspace selector
 * - share_link_revoked   → close socket (4003) if entity_id === your token
 * - ui_toast             → show toast notification
 */
export type WorkspaceEventType =
  | "schema_changed"
  | "migration_applied"
  | "migration_failed"
  | "member_joined"
  | "member_left"
  | "row_lock_claimed"
  | "row_lock_released"
  | "index_created"
  | "workspace_deleted"
  | "share_link_revoked"
  | "ui_toast";

export interface WorkspaceEvent {
  event: WorkspaceEventType;
  workspace_id: string;
  entity_id: string | null; // user_id for member events; token for share_link_revoked
  role: string | null;
}

/**
 * WebSocket close codes used by the server.
 * 4001 → Missing token → prompt login
 * 4003 → Access revoked / workspace deleted → DO NOT reconnect, redirect to workspace selector
 * 1008 → Rate limit exceeded → exponential backoff (≥5s before reconnect)
 */
export type WsCloseCode = 4001 | 4003 | 1008;

const RECONNECT_INITIAL_DELAY_MS = 1000;
const RECONNECT_RATE_LIMIT_DELAY_MS = 5000; // must be ≥5s after 1008
const RECONNECT_MAX_DELAY_MS = 30_000;
const MAX_RECONNECT_ATTEMPTS = 8;

/** Rate: 50 burst frames, replenishing at 5/s. Exceeding closes with 1008. */
const WS_PING_PAYLOAD = JSON.stringify({ type: "ping" });

interface ConnectOptions {
  onEvent?: (event: WorkspaceEvent) => void;
  currentUserId?: string; // used to detect member_left targeting self
  currentToken?: string; // used to detect share_link_revoked targeting self
}

let _ws: WebSocket | null = null;
let _reconnectAttempts = 0;
let _reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let _pingInterval: ReturnType<typeof setInterval> | null = null;
let _destroyed = false;
let _lastCloseCode: number | null = null;

function clearTimers() {
  if (_reconnectTimer !== null) clearTimeout(_reconnectTimer);
  if (_pingInterval !== null) clearInterval(_pingInterval);
  _reconnectTimer = null;
  _pingInterval = null;
}

/**
 * Connect to the workspace WebSocket.
 * Automatically handles:
 * - auth close codes (4001, 4003) — no reconnect
 * - rate limit (1008) — exponential backoff starting at 5s
 * - normal disconnects — exponential backoff with jitter
 * - debounce helper for HTTP refetch on schema/migration events
 */
export function connectWorkspaceSocket(
  workspaceId: string,
  token: string,
  options: ConnectOptions = {},
): { disconnect: () => void } {
  _destroyed = false;
  _reconnectAttempts = 0;

  function connect() {
    if (_destroyed) return;

    presenceState.connecting = true;
    presenceState.connected = false;

    const protocol = location.protocol === "https:" ? "wss" : "ws";
    const url = `${protocol}://${location.host}/api/v1/teams/workspaces/${workspaceId}/ws?token=${token}`;
    const ws = new WebSocket(url);
    _ws = ws;

    ws.onopen = () => {
      _reconnectAttempts = 0;
      presenceState.connecting = false;
      presenceState.connected = true;

      // Keepalive ping every 25s (well within server's inactivity threshold)
      _pingInterval = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send(WS_PING_PAYLOAD);
      }, 25_000);
    };

    ws.onmessage = (ev) => {
      try {
        const raw = JSON.parse(ev.data as string) as
          | WorkspaceEvent
          | { type: "pong" };

        if ("type" in raw && raw.type === "pong") return; // ignore pong

        const payload = raw as WorkspaceEvent;
        presenceState.lastEvent = payload;
        presenceState.events = [payload, ...presenceState.events].slice(0, 100);

        // Close socket if targeted by these events
        if (
          payload.event === "workspace_deleted" ||
          (payload.event === "member_left" &&
            options.currentUserId &&
            payload.entity_id === options.currentUserId) ||
          (payload.event === "share_link_revoked" &&
            options.currentToken &&
            payload.entity_id === options.currentToken)
        ) {
          _destroyed = true;
          ws.close(4003);
          return;
        }

        options.onEvent?.(payload);
      } catch {
        // malformed frame — ignore
      }
    };

    ws.onclose = (ev) => {
      clearTimers();
      presenceState.connected = false;
      presenceState.connecting = false;
      _lastCloseCode = ev.code;

      // Fatal close codes — do not reconnect
      if (ev.code === 4001 || ev.code === 4003 || _destroyed) return;

      if (_reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) return;

      let delay: number;
      if (ev.code === 1008) {
        // Rate limit: must wait ≥5s
        delay = RECONNECT_RATE_LIMIT_DELAY_MS * Math.pow(2, _reconnectAttempts);
      } else {
        delay =
          RECONNECT_INITIAL_DELAY_MS * Math.pow(2, _reconnectAttempts) +
          Math.random() * 500;
      }

      delay = Math.min(delay, RECONNECT_MAX_DELAY_MS);
      _reconnectAttempts++;
      presenceState.connecting = true;
      _reconnectTimer = setTimeout(connect, delay);
    };

    ws.onerror = () => {
      // onclose fires immediately after onerror — let it handle reconnect
    };
  }

  connect();

  return {
    disconnect() {
      _destroyed = true;
      clearTimers();
      if (_ws && _ws.readyState !== WebSocket.CLOSED) {
        _ws.close(1000);
      }
      presenceState.connected = false;
      presenceState.connecting = false;
    },
  };
}

/**
 * Debounce helper for HTTP refetch calls triggered by WS events.
 * CRITICAL: Wrap ALL refetch calls in 250ms debounce to prevent
 * Postgres pool exhaustion from rapid schema mutations.
 */
export function debounce<T extends (...args: unknown[]) => void>(
  fn: T,
  ms = 250,
): (...args: Parameters<T>) => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return (...args) => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}
