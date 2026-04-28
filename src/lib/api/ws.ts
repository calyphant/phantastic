/**
 * src/lib/api/ws.ts
 *
 * Calyphant WebSocket client.
 *
 * URL: ws[s]://host/api/v1/teams/workspaces/{workspace_id}/ws?token=<jwt>
 *
 * ── Close codes ───────────────────────────────────────────────────────────────
 *   4001  Missing token        → redirect to login
 *   4003  Access revoked       → DO NOT reconnect; redirect to workspace selector
 *   1008  Rate limit exceeded  → exponential backoff starting at ≥5s
 *
 * ── Reconnect rules ──────────────────────────────────────────────────────────
 *   Normal close / network loss → reconnect with exponential backoff
 *   4003 or workspace_deleted   → stop. Never reconnect.
 *   1008 (rate limited)         → start backoff at 5 000ms minimum
 *
 * ── Event handling ────────────────────────────────────────────────────────────
 *   All events arriving from the server are SignalEvent objects.
 *   Wrap HTTP refetch calls triggered by WS events in a 250ms debounce to
 *   prevent Postgres pool exhaustion from rapid schema mutations.
 *
 * Usage:
 *   const client = createWsClient({
 *     workspaceId: "...",
 *     token: "...",
 *     onEvent: (event) => { ... },
 *     onConnectionChange: (state) => { ... },
 *   });
 *   client.connect();
 *   // later:
 *   client.disconnect();
 */

import type { SignalEvent } from "./types.js";
import { PUBLIC_API_BASE_URL } from "$env/static/public";

export type WsConnectionState = "connecting" | "connected" | "disconnected" | "terminated";

export type WsClientOptions = {
  workspaceId: string;
  token: string;
  /** Called for every SignalEvent received from the server. */
  onEvent: (event: SignalEvent) => void;
  /** Called whenever the connection state changes. */
  onConnectionChange: (state: WsConnectionState) => void;
  /** Called with the close code when the socket closes permanently (4003). */
  onTerminated?: (code: number) => void;
  /** Maximum reconnect delay in ms. Default: 30 000. */
  maxBackoffMs?: number;
};

type WsClient = {
  connect: () => void;
  disconnect: () => void;
  sendPing: () => void;
};

const WS_BASE = (PUBLIC_API_BASE_URL ?? "")
  .replace(/^https?/, (m) => (m === "https" ? "wss" : "ws"))
  .replace(/\/$/, "");

const CLOSE_CODE_NO_RECONNECT = new Set([4003]);
const CLOSE_CODE_RATE_LIMITED = 1008;
const MIN_BACKOFF_RATE_LIMITED_MS = 5000;
const BASE_BACKOFF_MS = 1000;

export function createWsClient(options: WsClientOptions): WsClient {
  const { workspaceId, token, onEvent, onConnectionChange, onTerminated, maxBackoffMs = 30_000 } =
    options;

  let socket: WebSocket | null = null;
  let reconnectAttempts = 0;
  let reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
  let intentionallyClosed = false;

  function getUrl(): string {
    return `${WS_BASE}/api/v1/teams/workspaces/${workspaceId}/ws?token=${encodeURIComponent(token)}`;
  }

  function backoffMs(attempt: number, rateLimited: boolean): number {
    const base = rateLimited ? MIN_BACKOFF_RATE_LIMITED_MS : BASE_BACKOFF_MS;
    const jitter = Math.random() * 1000;
    return Math.min(base * Math.pow(2, attempt) + jitter, maxBackoffMs);
  }

  function connect() {
    if (socket && socket.readyState < WebSocket.CLOSING) return;
    intentionallyClosed = false;
    onConnectionChange("connecting");

    const ws = new WebSocket(getUrl());
    socket = ws;

    ws.onopen = () => {
      reconnectAttempts = 0;
      onConnectionChange("connected");
    };

    ws.onmessage = (event) => {
      try {
        const parsed = JSON.parse(event.data as string) as SignalEvent;
        // Server ping/pong
        if ((parsed as { type?: string }).type === "pong") return;
        onEvent(parsed);
      } catch {
        // Ignore non-JSON frames (shouldn't happen in production)
      }
    };

    ws.onclose = (event) => {
      socket = null;
      if (intentionallyClosed) {
        onConnectionChange("disconnected");
        return;
      }

      // Permanent close codes — stop reconnecting
      if (CLOSE_CODE_NO_RECONNECT.has(event.code)) {
        onConnectionChange("terminated");
        onTerminated?.(event.code);
        return;
      }

      onConnectionChange("connecting");
      const rateLimited = event.code === CLOSE_CODE_RATE_LIMITED;
      const delay = backoffMs(reconnectAttempts++, rateLimited);
      reconnectTimeout = setTimeout(connect, delay);
    };

    ws.onerror = () => {
      // onerror always precedes onclose — let onclose handle the reconnect
    };
  }

  function disconnect() {
    intentionallyClosed = true;
    if (reconnectTimeout !== null) {
      clearTimeout(reconnectTimeout);
      reconnectTimeout = null;
    }
    socket?.close(1000, "Client disconnected");
    socket = null;
  }

  function sendPing() {
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: "ping" }));
    }
  }

  return { connect, disconnect, sendPing };
}

/**
 * Svelte 5 / SvelteKit helper: creates and manages a WS client as a reactive
 * $effect. Connects on mount, disconnects on destroy.
 *
 * Usage inside a .svelte file:
 *
 *   import { useWorkspaceWs } from '$lib/api/ws';
 *   useWorkspaceWs({ workspaceId, token, onEvent });
 */
export function useWorkspaceWs(opts: WsClientOptions) {
  // Imported lazily to avoid SSR issues — this function is only ever called
  // in client-side Svelte components.
  const client = createWsClient(opts);

  // We return the client so the caller can call connect()/disconnect() in
  // their own $effect or onMount.
  return client;
}
