import { env } from "$env/dynamic/public";
import type {
  SignalEvent,
  WorkspaceSocketInboundMessage,
  WorkspaceSocketOptions,
  WorkspaceSocketSendPayload,
} from "../types";

export type { WorkspaceSocketOptions, WorkspaceSocketSendPayload } from "../types";

type SignalRecord = Record<string, unknown>;

function isRecord(value: unknown): value is SignalRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isControlMessage(
  value: SignalRecord
): value is Extract<WorkspaceSocketInboundMessage, { type: string }> {
  return value.type === "ping" || value.type === "pong";
}

function isSignalEvent(value: unknown): value is SignalEvent {
  if (!isRecord(value) || !isString(value.event) || !isString(value.workspace_id)) return false;

  switch (value.event) {
    case "schema_changed":
      return (
        isString(value.connection_id) && isString(value.change_kind) && isString(value.object_name)
      );
    case "table_schema_epoch_changed":
      return isString(value.connection_id) && isString(value.table_name);
    case "policy_metadata_refresh_required":
    case "connection_capabilities_changed":
    case "migration_registered":
    case "migration_apply_started":
    case "migration_applied":
    case "migration_failed":
    case "migration_rolled_back":
      return isString(value.connection_id);
    case "member_joined":
      return isString(value.entity_id) && isString(value.role);
    case "member_left":
    case "workspace_deleted":
      return value.entity_id == null || isString(value.entity_id);
    case "row_lock_claimed":
      return (
        isString(value.connection_id) &&
        isString(value.schema) &&
        isString(value.table) &&
        isString(value.pk_value) &&
        isRecord(value.holder)
      );
    case "row_lock_released":
      return (
        isString(value.connection_id) &&
        isString(value.schema) &&
        isString(value.table) &&
        isString(value.pk_value)
      );
    default:
      return false;
  }
}

export class WorkspacePubSub {
  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private shouldReconnect = false;
  private latestOptions: WorkspaceSocketOptions | null = null;
  private schemaChangedDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingSchemaEvent: Extract<SignalEvent, { event: "schema_changed" }> | null = null;

  connect(options: WorkspaceSocketOptions): WebSocket {
    this.latestOptions = options;
    this.shouldReconnect = options.autoReconnect ?? true;
    this.clearReconnectTimer();
    this.clearSchemaChangedDebounce();

    const base = this.buildBaseWsUrl(options.baseWsUrl);
    const url = new URL(`${base}/teams/workspaces/${encodeURIComponent(options.workspaceId)}/ws`);
    url.searchParams.set("token", options.token);

    this.socket = new WebSocket(url.toString());

    this.socket.onopen = () => {
      this.reconnectAttempts = 0;
      options.onOpen?.();
    };

    this.socket.onmessage = (event) => {
      const payload = this.parseMessage(event.data, options);
      if (!payload) return;

      if (isControlMessage(payload)) {
        if (payload.type === "ping") this.sendRaw({ type: "pong" }, options.onError);
        return;
      }

      if (this.isSchemaChangedEvent(payload)) {
        this.handleSchemaChangedEvent(payload, options);
        return;
      }
      options.onEvent?.(payload);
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

    this.socket.onerror = (event) => {
      options.onError?.(event);
    };

    return this.socket;
  }

  send(payload: WorkspaceSocketSendPayload): boolean {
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

  private parseMessage(
    data: unknown,
    options: WorkspaceSocketOptions
  ): WorkspaceSocketInboundMessage | null {
    if (typeof data !== "string") {
      options.onError?.(new Error("Workspace websocket message was not a string."));
      return null;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch (error) {
      options.onError?.(error);
      return null;
    }

    if (!isRecord(parsed)) {
      options.onError?.(new Error("Workspace websocket message was not an object."));
      return null;
    }

    if (isControlMessage(parsed)) return parsed;
    if (isSignalEvent(parsed)) return parsed;

    options.onError?.(new Error("Workspace websocket message had an unknown event shape."));
    return null;
  }

  private scheduleReconnect(closeCode: number) {
    if (!this.latestOptions) return;

    const rateLimited = closeCode === 1008;
    const minDelay = this.latestOptions.reconnectMinDelayMs ?? (rateLimited ? 5000 : 1000);
    const maxDelay = this.latestOptions.reconnectMaxDelayMs ?? 30000;

    const safeMinDelay = Math.max(minDelay, 0);
    const safeMaxDelay = Math.max(maxDelay, safeMinDelay);
    const baseBackoff = Math.min(safeMinDelay * 2 ** this.reconnectAttempts, safeMaxDelay);
    const jitter = Math.floor(Math.random() * Math.max(100, baseBackoff * 0.2));
    const backoff = Math.min(baseBackoff + jitter, safeMaxDelay);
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
    return event.event === "schema_changed";
  }

  private sendRaw(
    payload: WorkspaceSocketSendPayload,
    onError?: (error: unknown) => void
  ): boolean {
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

    trimmed = trimmed.replace(/^http:\/\//i, "ws://").replace(/^https:\/\//i, "wss://");

    if (/\/api\/v1$/i.test(trimmed)) return trimmed;
    return `${trimmed}/api/v1`;
  }
}
