import type { SignalEvent } from "../types";

export interface WorkspaceSocketOptions {
  baseWsUrl: string;
  workspaceId: string;
  token: string;
  onEvent?: (event: SignalEvent) => void;
  onClose?: (ev: CloseEvent) => void;
  onOpen?: () => void;
}

export class WorkspacePubSub {
  private socket: WebSocket | null = null;

  connect(options: WorkspaceSocketOptions) {
    const url = new URL(
      `${options.baseWsUrl.replace(/\/$/, "")}/teams/workspaces/${options.workspaceId}/ws`
    );
    url.searchParams.set("token", options.token);

    this.socket = new WebSocket(url.toString());
    this.socket.onopen = () => options.onOpen?.();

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
      if (ev.code === 4003) {
        this.disconnect();
      }
    };

    return this.socket;
  }

  send(payload: Record<string, unknown>) {
    this.socket?.send(JSON.stringify(payload));
  }

  disconnect() {
    this.socket?.close(1000, "client disconnect");
    this.socket = null;
  }
}
