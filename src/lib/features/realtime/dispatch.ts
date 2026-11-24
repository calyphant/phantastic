import { browser } from "$app/env";
import type { WorkspaceEvent, WorkspaceEventName } from "#lib/api/index.ts";
import type { Invalidator } from "./invalidation.ts";

type EventOf<N extends WorkspaceEventName> = Extract<WorkspaceEvent, { event: N }>;

/** What a subscriber serves. A frame for another workspace or connection never reaches it. */
export interface Scope {
  workspaceId: string;
  /** Set on a connection page: frames for another connection are dropped. */
  connectionId?: string;
}

interface Entry {
  scope: Scope;
  /** The same handler subscribed twice is delivered once and released on the last unsubscribe. */
  count: number;
}

type AnyHandler = (event: WorkspaceEvent) => void;

// Browser only: on the server this module is shared by every request, so nothing is held here.
const handlers = new Map<WorkspaceEventName, Map<AnyHandler, Entry>>();

function matches(event: WorkspaceEvent, scope: Scope): boolean {
  if (event.workspace_id !== scope.workspaceId) return false;
  if (scope.connectionId === undefined || !("connection_id" in event)) return true;
  return event.connection_id === scope.connectionId;
}

/**
 * Hear one event type for the page's own scope (F5, C18). Returns the teardown; call it from the
 * `$effect` that subscribed. Does nothing on the server.
 */
export function subscribe<N extends WorkspaceEventName>(
  type: N,
  scope: Scope,
  handler: (event: EventOf<N>) => void
): () => void {
  if (!browser) return () => {};
  const key = handler as AnyHandler;
  let byHandler = handlers.get(type);
  if (!byHandler) handlers.set(type, (byHandler = new Map()));
  const existing = byHandler.get(key);
  if (existing) existing.count += 1;
  else byHandler.set(key, { scope, count: 1 });

  let released = false;
  return () => {
    if (released) return;
    released = true;
    const entry = byHandler.get(key);
    if (!entry) return;
    entry.count -= 1;
    if (entry.count === 0) byHandler.delete(key);
    if (byHandler.size === 0) handlers.delete(type);
  };
}

/** Where one workspace socket's frames go: the subscribers, then the cache. */
export interface Dispatcher {
  event(event: WorkspaceEvent): void;
  unknown(name: string): void;
  /** Events this build did not know, since the socket was acquired. Shown in diagnostics. */
  readonly unknownCount: number;
}

export function createDispatcher(invalidator: Invalidator): Dispatcher {
  let unknownCount = 0;
  return {
    event(event) {
      for (const [handler, entry] of handlers.get(event.event) ?? []) {
        if (matches(event, entry.scope)) handler(event);
      }
      invalidator.event(event.event, event);
    },
    unknown() {
      // A newer server sent something this build cannot read: refetch rather than miss it.
      unknownCount += 1;
      invalidator.everything();
    },
    get unknownCount() {
      return unknownCount;
    },
  };
}
