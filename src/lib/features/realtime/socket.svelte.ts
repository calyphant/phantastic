import { browser } from "$app/env";
import {
  parseServerMessage,
  PONG,
  refreshSession,
  SESSION_ENDED,
  workspace,
  type Scope,
  type UiToastMeta,
  type WorkspaceEvent,
} from "#lib/api/index.ts";
import { reportSwallowed } from "#lib/features/errors/report.ts";
import type { NoticeCode } from "#lib/notices.ts";
import { BUG_CODES, STOP_CODES, backoffDelay, socketUrl } from "./protocol.ts";

export type SocketStatus = "connecting" | "connected" | "reconnecting" | "stopped";

/** How long a reconnect may run before the shell shows the "Reconnecting" banner (F5). */
const RECONNECTING_BANNER_MS = 5_000;
/** A connection that stayed up this long was healthy: the next drop starts the ladder again. */
const STABLE_MS = 30_000;

export interface SocketOptions {
  workspaceId: string;
  /** The signed-in person, to tell their own `member_left` and `ui_toast` from others'. */
  userId: string | null;
  /** A share-link guest session: `share_link_revoked` ends it. */
  guest: boolean;
  /** Every parsed domain event, for the dispatcher. */
  onEvent: (event: WorkspaceEvent) => void;
  /** An event newer than this build; the dispatcher refetches the workspace's live keys. */
  onUnknown: (name: string) => void;
  /** The access is gone: clear the workspace session and leave, with this notice. */
  onKill: (notice: NoticeCode) => void;
  onToast: (meta: UiToastMeta) => void;
  /**
   * The socket opened again after a close. Frames sent in the gap were missed, so a page that
   * patches its cache from frames reloads what it holds (Phase 6 D7, D8).
   */
  onReconnect?: () => void;
  /**
   * Whether the site can be reached. While it cannot, a reconnect waits for `wake()` instead of
   * spending the ladder on a connection that cannot open. The default is always reachable.
   */
  isOnline?: () => boolean;
  /** Seams for specs; the defaults are the browser's. */
  connect?: (url: string) => WebSocket;
  refresh?: (scope: Scope) => Promise<Response>;
  random?: () => number;
  now?: () => number;
  report?: typeof reportSwallowed;
  isBrowser?: boolean;
}

/**
 * The workspace event socket, one per open workspace (F5, C18). It connects through our bridge
 * after refreshing the workspace token, reconnects on the doc's ladders with a fresh token each
 * time, answers the server's heartbeat, and stops for good on a kill. It never sends anything
 * but `pong`. On the server it does nothing (C19).
 */
export class WorkspaceSocket {
  status = $state<SocketStatus>("connecting");
  /** When the current reconnect began, or `null` while connected or stopped. */
  reconnectingSince = $state<number | null>(null);
  /** True once a reconnect has run for `RECONNECTING_BANNER_MS`. */
  reconnectingLong = $state(false);

  readonly #options: SocketOptions;
  readonly #scope: Scope;
  #socket: WebSocket | null = null;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #bannerTimer: ReturnType<typeof setTimeout> | null = null;
  #attempt = 0;
  #openedAt = 0;
  /** Whether any socket of this instance has opened yet, to tell a reconnect from the first open. */
  #everOpened = false;
  #stopped = false;
  /** Between asking for a token and having a socket, so a second `start()` does not open twice. */
  #opening = false;

  constructor(options: SocketOptions) {
    this.#options = options;
    this.#scope = workspace(options.workspaceId);
  }

  get #now(): number {
    return (this.#options.now ?? Date.now)();
  }

  /** Open the socket. Calling it again while running does nothing. */
  start(): void {
    if (!(this.#options.isBrowser ?? browser) || this.#stopped) return;
    if (this.#socket || this.#timer || this.#opening) return;
    void this.#open();
  }

  /** Leave the workspace: close for good, without reconnecting. */
  close(): void {
    this.#stop();
  }

  /**
   * The site is reachable again: a reconnect that is waiting goes now, from the start of the
   * ladder, because the wait was the connection's fault and not the server's.
   */
  wake(): void {
    if (this.#stopped || this.status !== "reconnecting") return;
    if (this.#socket || this.#opening) return;
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    this.#attempt = 0;
    void this.#open();
  }

  async #open(): Promise<void> {
    this.#timer = null;
    this.#opening = true;
    let response: Response | null;
    try {
      // The bridge never refreshes, and the old token may have expired during the wait (F5).
      response = await (this.#options.refresh ?? refreshSession)(this.#scope);
    } catch {
      response = null;
    } finally {
      this.#opening = false;
    }
    if (this.#stopped) return;

    if (response?.status === 401) {
      const body = (await response.json().catch(() => null)) as { code?: unknown } | null;
      // The session is over; the next API call takes the person to sign in. A 401 that is not
      // the end of the session is retried like any other failed refresh.
      if (body?.code === SESSION_ENDED) return this.#stop();
    }
    if (response?.status === 403) return this.#kill("workspace_access_ended");
    if (!response?.ok) return this.#retry(1006);

    const connect = this.#options.connect ?? ((url: string) => new WebSocket(url));
    const socket = connect(socketUrl(this.#options.workspaceId, location.href));
    this.#socket = socket;
    socket.addEventListener("open", () => this.#onOpen(socket));
    socket.addEventListener("message", (event) => this.#onMessage(socket, event));
    socket.addEventListener("close", (event) => this.#onClose(socket, event as CloseEvent));
  }

  #onOpen(socket: WebSocket): void {
    if (socket !== this.#socket) return;
    this.#openedAt = this.#now;
    this.status = "connected";
    this.reconnectingSince = null;
    this.reconnectingLong = false;
    this.#clearBanner();
    if (this.#everOpened) this.#options.onReconnect?.();
    this.#everOpened = true;
  }

  #onMessage(socket: WebSocket, message: MessageEvent): void {
    if (socket !== this.#socket) return;
    const parsed = parseServerMessage(message.data);
    switch (parsed.kind) {
      case "control":
        if (parsed.frame.type === "ping") socket.send(JSON.stringify(PONG));
        if (parsed.frame.type === "error") {
          // The console sent a bad frame: a bug here, not a server problem.
          this.#report(new Error(`Workspace socket refused a frame: ${parsed.frame.code}`));
        }
        return;
      case "unknown":
        this.#options.onUnknown(parsed.event);
        return;
      case "invalid":
        this.#report(new Error("Workspace socket sent a frame that does not match the schema"));
        return;
      case "event":
        this.#onEvent(parsed.event);
    }
  }

  #onEvent(event: WorkspaceEvent): void {
    // A frame for another workspace is never this page's business (C18).
    if (event.workspace_id !== this.#options.workspaceId) return;
    const self = this.#options.userId;
    // Kill events arrive just before the server's 4003; acting on them first avoids a reconnect
    // attempt against access that is already gone.
    if (event.event === "workspace_deleted") return this.#kill("workspace_deleted");
    if (event.event === "member_left" && self !== null && event.entity_id === self) {
      return this.#kill("removed_from_workspace");
    }
    if (event.event === "share_link_revoked" && this.#options.guest) {
      return this.#kill("share_link_revoked");
    }
    if (event.event === "ui_toast") {
      if (self !== null && event.entity_id === self) this.#options.onToast(event.meta);
      return;
    }
    this.#options.onEvent(event);
  }

  #onClose(socket: WebSocket, event: CloseEvent): void {
    if (socket !== this.#socket) return;
    this.#socket = null;
    if (this.#stopped) return;
    if (event.code === 4003) return this.#kill("workspace_access_ended");
    if (STOP_CODES.has(event.code)) {
      if (BUG_CODES.has(event.code)) {
        this.#report(new Error(`Workspace socket closed with ${event.code}`));
      }
      return this.#stop();
    }
    // A connection that stayed up was healthy, so the next wait starts the ladder again.
    if (this.#openedAt && this.#now - this.#openedAt >= STABLE_MS) this.#attempt = 0;
    this.#openedAt = 0;
    this.#retry(event.code);
  }

  #retry(code: number): void {
    if (this.#stopped) return;
    if (this.status !== "reconnecting") {
      this.status = "reconnecting";
      this.reconnectingSince = this.#now;
      this.#bannerTimer = setTimeout(() => {
        this.#bannerTimer = null;
        if (this.status === "reconnecting") this.reconnectingLong = true;
      }, RECONNECTING_BANNER_MS);
    }
    // Offline, the next try waits for `wake()`: no timer, so nothing runs until the site is back.
    if (!(this.#options.isOnline?.() ?? true)) return;
    const wait = backoffDelay(code, this.#attempt, this.#options.random ?? Math.random);
    this.#attempt += 1;
    this.#timer = setTimeout(() => void this.#open(), wait);
  }

  #kill(notice: NoticeCode): void {
    if (this.#stopped) return;
    this.#stop();
    this.#options.onKill(notice);
  }

  #stop(): void {
    this.#stopped = true;
    this.status = "stopped";
    this.reconnectingSince = null;
    this.reconnectingLong = false;
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    this.#clearBanner();
    const socket = this.#socket;
    this.#socket = null;
    if (socket && socket.readyState < 2) socket.close(1000);
  }

  #clearBanner(): void {
    if (this.#bannerTimer) clearTimeout(this.#bannerTimer);
    this.#bannerTimer = null;
  }

  #report(error: Error): void {
    (this.#options.report ?? reportSwallowed)(error, {
      area: "realtime",
      action: "workspace-socket",
    });
  }
}
