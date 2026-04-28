import { env } from "$env/dynamic/public";
import type { SignalEvent } from "../types";

export interface WorkspaceSocketOptions {
  baseWsUrl: string;
  workspaceId: string;
  token: string;
  onEvent?: (event: SignalEvent) => void;
  onClose?: (ev: CloseEvent) => void;
  onOpen?: () => void;
  onError?: (error: unknown) => void;
  onReconnectScheduled?: (delayMs: number, attempt: number, code: number) => void;
  autoReconnect?: boolean;
  reconnectMinDelayMs?: number;
  reconnectMaxDelayMs?: number;
  schemaChangedDebounceMs?: number;
}

export class WorkspacePubSub {
  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private shouldReconnect = false;
  private latestOptions: WorkspaceSocketOptions | null = null;
  private schemaChangedDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingSchemaEvent: Extract<SignalEvent, { event: "schema_changed" }> | null = null;

  connect(options: WorkspaceSocketOptions) {
    this.latestOptions = options;
    this.shouldReconnect = options.autoReconnect ?? true;
    this.clearReconnectTimer();
    this.clearSchemaChangedDebounce();

    const base = this.buildBaseWsUrl(options.baseWsUrl);
    const url = new URL(`${base}/teams/workspaces/${options.workspaceId}/ws`);
    url.searchParams.set("token", options.token);

    this.socket = new WebSocket(url.toString());

    this.socket.onopen = () => {
      this.reconnectAttempts = 0;
      options.onOpen?.();
    };

    this.socket.onmessage = (event) => {
      let payload: SignalEvent | { type?: string };
      try {
        payload = JSON.parse(event.data) as SignalEvent | { type?: string };
      } catch (error) {
        options.onError?.(error);
        return;
      }

      if ((payload as { type?: string }).type === "ping") {
        this.sendRaw({ type: "pong" }, options.onError);
        return;
      }

      if ((payload as { type?: string }).type === "pong") {
        return;
      }

      const signal = payload as SignalEvent;
      if (this.isSchemaChangedEvent(signal)) {
        this.handleSchemaChangedEvent(signal, options);
        return;
      }
      options.onEvent?.(signal);
    };

    this.socket.onclose = (ev) => {
      options.onClose?.(ev);

      const neverReconnect = ev.code === 4001 || ev.code === 4003;
      if (neverReconnect) {
        this.disconnect(false);
        return;
      }

      if (this.shouldReconnect) {
        this.scheduleReconnect(ev.code);
      }
    };

    return this.socket;
  }

  send(payload: Record<string, unknown>) {
    return this.sendRaw(payload, this.latestOptions?.onError);
  }

  disconnect(closeSocket = true) {
    this.shouldReconnect = false;
    this.clearReconnectTimer();
    this.clearSchemaChangedDebounce();

    if (closeSocket) {
      this.socket?.close(1000, "client disconnect");
    }

    if (this.socket) {
      this.socket.onopen = null;
      this.socket.onmessage = null;
      this.socket.onclose = null;
      this.socket.onerror = null;
    }

    this.socket = null;
  }

  private scheduleReconnect(closeCode: number) {
    if (!this.latestOptions) return;

    const rateLimited = closeCode === 1008;
    const minDelay = this.latestOptions.reconnectMinDelayMs ?? (rateLimited ? 5000 : 1000);
    const maxDelay = this.latestOptions.reconnectMaxDelayMs ?? 30000;

    const baseBackoff = Math.min(minDelay * 2 ** this.reconnectAttempts, maxDelay);
    const jitter = Math.floor(Math.random() * Math.max(100, baseBackoff * 0.2));
    const backoff = Math.min(baseBackoff + jitter, maxDelay);
    this.reconnectAttempts += 1;

    this.latestOptions.onReconnectScheduled?.(backoff, this.reconnectAttempts, closeCode);

    this.clearReconnectTimer();
    this.reconnectTimer = setTimeout(() => {
      if (!this.latestOptions || !this.shouldReconnect) return;
      this.connect(this.latestOptions);
    }, backoff);
  }

  private clearReconnectTimer() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private handleSchemaChangedEvent(
    event: Extract<SignalEvent, { event: "schema_changed" }>,
    options: WorkspaceSocketOptions
  ) {
    const debounceMs = Math.max(options.schemaChangedDebounceMs ?? 250, 0);
    if (debounceMs === 0) {
      options.onEvent?.(event);
      return;
    }

    this.pendingSchemaEvent = event;
    this.clearSchemaChangedDebounce();
    this.schemaChangedDebounceTimer = setTimeout(() => {
      if (!this.pendingSchemaEvent) return;
      options.onEvent?.(this.pendingSchemaEvent);
      this.pendingSchemaEvent = null;
      this.schemaChangedDebounceTimer = null;
    }, debounceMs);
  }

  private clearSchemaChangedDebounce() {
    if (this.schemaChangedDebounceTimer) {
      clearTimeout(this.schemaChangedDebounceTimer);
      this.schemaChangedDebounceTimer = null;
    }
    this.pendingSchemaEvent = null;
  }

  private isSchemaChangedEvent(
    event: SignalEvent
  ): event is Extract<SignalEvent, { event: "schema_changed" }> {
    return (
      event.event === "schema_changed" &&
      "connection_id" in event &&
      "change_kind" in event &&
      "object_name" in event
    );
  }

  private sendRaw(payload: Record<string, unknown>, onError?: (error: unknown) => void): boolean {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      onError?.(new Error("WebSocket is not open."));
      return false;
    }

    try {
      this.socket.send(JSON.stringify(payload));
      return true;
    } catch (error) {
      onError?.(error);
      return false;
    }
  }

  private buildBaseWsUrl(baseWsUrl: string): string {
    let trimmed = baseWsUrl.replace(/\/$/, "");
    const publicApiBaseUrl = (env.PUBLIC_API_BASE_URL ?? "").replace(/\/$/, "");
    if (trimmed.startsWith("/")) {
      trimmed = publicApiBaseUrl ? `${publicApiBaseUrl}${trimmed}` : trimmed;
    } else if (!trimmed.startsWith("ws") && !trimmed.startsWith("http")) {
      trimmed = publicApiBaseUrl ? `${publicApiBaseUrl}/${trimmed}` : `/${trimmed}`;
    }

    // Replace http:// or https:// with ws:// or wss://
    trimmed = trimmed.replace(/^http:\/\//i, "ws://").replace(/^https:\/\//i, "wss://");

    if (/\/api\/v1$/i.test(trimmed)) return trimmed;
    return `${trimmed}/api/v1`;
  }
}
