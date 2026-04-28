/**
 * src/lib/api/ws.ts
 *
 * Calyphant WebSocket client.
 * All types live in types.ts — this file is pure behaviour.
 *
 * URL: ws[s]://host/api/v1/teams/workspaces/{workspace_id}/ws?token=<jwt_or_share_link_token>
 *
 * Close codes (from types.ts WsCloseCode):
 * 4001  Missing token        → redirect to login
 * 4003  Access revoked       → DO NOT reconnect; redirect to workspace selector
 * 1008  Rate limited         → exponential backoff starting at ≥5s
 */

import { PUBLIC_API_BASE_URL } from "$env/static/public";
import type { WsClient, WsClientOptions, WsConnectionState, SignalEvent, WsCloseCode } from "./types.js";

export type { WsClient, WsClientOptions, WsConnectionState };

// FIX: was using import.meta.env — aligned to $env/static/public like transport.ts
// for build-time validation and SvelteKit tree-shaking.
const WS_BASE = (PUBLIC_API_BASE_URL ?? "")
  .replace(/^https?/, (m: string) => (m === "https" ? "wss" : "ws"))
  .replace(/\/$/, "");

const CLOSE_CODE_NO_RECONNECT = new Set([4001, 4003]);
const CLOSE_CODE_RATE_LIMITED = 1008;
const MIN_BACKOFF_RATE_LIMITED_MS = 5000;
const BASE_BACKOFF_MS = 1000;

export function createWsClient(options: WsClientOptions): WsClient {
  const {
    workspaceId,
    token,
    shareToken,
    onEvent,
    onConnectionChange,
    onTerminated,
    maxBackoffMs = 30_000,
  } = options;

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

  function connect(): void {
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
        const parsed = JSON.parse(event.data as string) as SignalEvent & { type?: string };

        // Server ping/pong
        if (parsed.type === "pong") return;

        // share_link_revoked: only self-close if this connection's share token is the revoked one
        if (parsed.event === "share_link_revoked") {
          if (shareToken && parsed.entity_id === shareToken) {
            intentionallyClosed = true;
            socket?.close(4003, "Share link revoked");
            onConnectionChange("terminated");
            onTerminated?.(4003);
            return;
          }
          // Not ours — still forward to event handler (may affect UI listing share links)
        }

        onEvent(parsed);
      } catch {
        // Non-JSON frame — ignore
      }
    };

    ws.onclose = (event) => {
      socket = null;
      if (intentionallyClosed) {
        onConnectionChange("disconnected");
        return;
      }

      if (CLOSE_CODE_NO_RECONNECT.has(event.code)) {
        onConnectionChange("terminated");
        onTerminated?.(event.code as WsCloseCode);
        return;
      }

      onConnectionChange("connecting");
      const rateLimited = event.code === CLOSE_CODE_RATE_LIMITED;
      const delay = backoffMs(reconnectAttempts++, rateLimited);
      reconnectTimeout = setTimeout(connect, delay);
    };

    ws.onerror = () => {
      // Always precedes onclose — let onclose handle reconnect
    };
  }

  function disconnect(): void {
    intentionallyClosed = true;
    if (reconnectTimeout !== null) {
      clearTimeout(reconnectTimeout);
      reconnectTimeout = null;
    }
    socket?.close(1000, "Client disconnected");
    socket = null;
  }

  function sendPing(): void {
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: "ping" }));
    }
  }

  return { connect, disconnect, sendPing };
}

export function useWorkspaceWs(opts: WsClientOptions): WsClient {
  return createWsClient(opts);
}