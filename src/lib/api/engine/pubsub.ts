import type { SignalEvent } from "../types";

export interface WorkspaceSocketOptions {
  baseWsUrl: string;
  workspaceId: string;
  token: string;
  onEvent?: (event: SignalEvent) => void;
  onClose?: (ev: CloseEvent) => void;
  onOpen?: () => void;
  autoReconnect?: boolean;
  reconnectMinDelayMs?: number;
  reconnectMaxDelayMs?: number;
}

export class WorkspacePubSub {
  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private shouldReconnect = false;
  private latestOptions: WorkspaceSocketOptions | null = null;

  connect(options: WorkspaceSocketOptions) {
    this.latestOptions = options;
    this.shouldReconnect = options.autoReconnect ?? true;
    this.clearReconnectTimer();

    const url = new URL(
      `${options.baseWsUrl.replace(/\/$/, "")}/teams/workspaces/${options.workspaceId}/ws`
    );
    url.searchParams.set("token", options.token);

    this.socket = new WebSocket(url.toString());

    this.socket.onopen = () => {
      this.reconnectAttempts = 0;
      options.onOpen?.();
    };

    this.socket.onmessage = (event) => {
      const payload = JSON.parse(event.data) as SignalEvent | { type?: string };
      if ((payload as { type?: string }).type === "ping") {
        this.socket?.send(JSON.stringify({ type: "ping" }));
        return;
      }
      options.onEvent?.(payload as SignalEvent);
    };

    this.socket.onclose = (ev) => {
      options.onClose?.(ev);

      const neverReconnect = ev.code === 4001 || ev.code === 4003;
      if (neverReconnect) {
        this.disconnect(false);
        return;
      }

      if (this.shouldReconnect) {
        this.scheduleReconnect(ev.code === 1008);
      }
    };

    return this.socket;
  }

  send(payload: Record<string, unknown>) {
    this.socket?.send(JSON.stringify(payload));
  }

  disconnect(closeSocket = true) {
    this.shouldReconnect = false;
    this.clearReconnectTimer();

    if (closeSocket) {
      this.socket?.close(1000, "client disconnect");
    }

    this.socket = null;
  }

  private scheduleReconnect(rateLimited: boolean) {
    if (!this.latestOptions) return;

    const minDelay = this.latestOptions.reconnectMinDelayMs ?? (rateLimited ? 5000 : 1000);
    const maxDelay = this.latestOptions.reconnectMaxDelayMs ?? 30000;

    const backoff = Math.min(minDelay * 2 ** this.reconnectAttempts, maxDelay);
    this.reconnectAttempts += 1;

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
}
