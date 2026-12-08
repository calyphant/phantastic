import type { QueryClient } from "@tanstack/svelte-query";
import { toast } from "svelte-sonner";
import { browser } from "$app/env";
import { leaveWorkspace, type UiToastMeta } from "#lib/api/index.ts";
import { connectivity } from "#lib/features/connectivity/connectivity.svelte.ts";
import type { NoticeCode } from "#lib/notices.ts";
import { createDispatcher, type Dispatcher } from "./dispatch.ts";
import { createInvalidator, type Invalidator } from "./invalidation.ts";
import { WorkspaceSocket, type SocketOptions } from "./socket.svelte.ts";

export interface AcquireOptions {
  workspaceId: string;
  userId: string | null;
  guest: boolean;
  queryClient: QueryClient;
  /** Seams for specs; the defaults leave the workspace and use the toaster. */
  onKill?: (workspaceId: string, notice: NoticeCode) => void;
  onToast?: (meta: UiToastMeta) => void;
  socket?: Pick<
    SocketOptions,
    "connect" | "refresh" | "random" | "now" | "report" | "isBrowser" | "isOnline"
  >;
}

export interface SocketHandle {
  socket: WorkspaceSocket;
  dispatcher: Dispatcher;
  /** Give the socket back. The last release closes it; a second call does nothing. */
  release(): void;
}

interface Held {
  socket: WorkspaceSocket;
  dispatcher: Dispatcher;
  invalidator: Invalidator;
  count: number;
  /** Stops waking the socket when the connection returns. */
  unwatch: () => void;
}

// One socket per workspace for the whole tab (C18). Browser only: never filled on the server.
const held = new Map<string, Held>();

/**
 * After a kill: clear the workspace's cookies (setting the notice), then load `/workspaces` as a
 * new document. A full load, not a client navigation, so nothing the tab cached from the
 * workspace (queries, stores, drafts) outlives the access that let it in.
 */
async function leave(workspaceId: string, notice: NoticeCode): Promise<void> {
  await leaveWorkspace(workspaceId, notice);
  location.replace("/workspaces");
}

const TOAST_FAILED = /_failed$/;
const TOAST_OK = /_(success|succeeded|purchased|upgraded)$/;

function showToast(meta: UiToastMeta): void {
  const options = { description: meta.body ?? undefined };
  if (TOAST_FAILED.test(meta.kind)) toast.error(meta.title, options);
  else if (TOAST_OK.test(meta.kind)) toast.success(meta.title, options);
  else toast.info(meta.title, options);
}

/**
 * The workspace's socket, opened on the first acquire and shared by every later one. Acquire on
 * workspace entry, release on leave (F5). On the server it hands back a socket that never opens.
 */
export function acquireSocket(options: AcquireOptions): SocketHandle {
  const isBrowser = options.socket?.isBrowser ?? browser;
  let entry = isBrowser ? held.get(options.workspaceId) : undefined;
  if (!entry) {
    const invalidator = createInvalidator(options.queryClient, options.workspaceId);
    const dispatcher = createDispatcher(invalidator);
    const onKill = options.onKill ?? ((id, notice) => void leave(id, notice));
    const monitor = connectivity();
    const socket = new WorkspaceSocket({
      isOnline: () => monitor.online,
      ...options.socket,
      isBrowser,
      workspaceId: options.workspaceId,
      userId: options.userId,
      guest: options.guest,
      onEvent: (event) => dispatcher.event(event),
      onUnknown: (name) => dispatcher.unknown(name),
      onKill: (notice) => {
        drop(options.workspaceId);
        onKill(options.workspaceId, notice);
      },
      onToast: options.onToast ?? showToast,
      onReconnect: () => dispatcher.reconnected(options.workspaceId),
    });
    // Back online, a waiting reconnect goes at once (the socket parks while offline).
    const unwatch = isBrowser
      ? monitor.subscribe((online) => {
          if (online) socket.wake();
        })
      : () => {};
    entry = { socket, dispatcher, invalidator, count: 0, unwatch };
    if (isBrowser) held.set(options.workspaceId, entry);
    socket.start();
  }
  entry.count += 1;

  const mine = entry;
  let released = false;
  return {
    socket: mine.socket,
    dispatcher: mine.dispatcher,
    release() {
      if (released) return;
      released = true;
      mine.count -= 1;
      if (mine.count === 0 && held.get(options.workspaceId) === mine) drop(options.workspaceId);
    },
  };
}

function drop(workspaceId: string): void {
  const entry = held.get(workspaceId);
  if (!entry) return;
  held.delete(workspaceId);
  entry.unwatch();
  entry.socket.close();
  entry.invalidator.dispose();
}
