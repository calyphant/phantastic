// src/lib/stores/workspace-events.svelte.ts
//
// Dispatch registry for the single, workspace-wide WebSocket connection opened by
// src/routes/(app)/w/[workspaceSlug]/+layout.svelte. Any domain that wants to react to a
// server-pushed event subscribes here instead of opening its own socket — there is exactly
// one WebSocket per workspace, ever.
import type { PubSubWebSocketServerMessage } from "#lib/api/index.ts";

type WorkspaceEventHandler = (message: PubSubWebSocketServerMessage) => void;

function createWorkspaceEventsRegistry() {
  const handlers = new Map<string, Set<WorkspaceEventHandler>>();
  const wildcardHandlers = new Set<WorkspaceEventHandler>();

  function subscribe(event: string, handler: WorkspaceEventHandler): () => void {
    let set = handlers.get(event);
    if (!set) {
      set = new Set();
      handlers.set(event, set);
    }
    set.add(handler);
    return () => {
      set?.delete(handler);
    };
  }

  // Wildcard subscription — receives every dispatched event. Used by domain
  // dispatchers (e.g. migrations event-refresh) that need fall-through handling
  // for event kinds the backend adds later without a frontend change.
  function subscribeAll(handler: WorkspaceEventHandler): () => void {
    wildcardHandlers.add(handler);
    return () => {
      wildcardHandlers.delete(handler);
    };
  }

  function dispatch(message: PubSubWebSocketServerMessage) {
    if (!("event" in message)) return;
    handlers.get(message.event)?.forEach((handler) => handler(message));
    wildcardHandlers.forEach((handler) => handler(message));
  }

  return { subscribe, subscribeAll, dispatch };
}

export const workspaceEvents = createWorkspaceEventsRegistry();

/** Convenience wrapper for `$effect`/`onMount` teardown: subscribes on call, unsubscribes on cleanup. */
export function subscribeWorkspaceEvent(event: string, handler: WorkspaceEventHandler): () => void {
  return workspaceEvents.subscribe(event, handler);
}
