# src/lib/stores/workspace-events.svelte.ts

- WorkspaceEventHandler · type · L9-L9 — type WorkspaceEventHandler = (message: PubSubWebSocketServerMessage) => void;
- createWorkspaceEventsRegistry · function · L11-L44 — function createWorkspaceEventsRegistry()
- subscribe · function · L15-L25 — function subscribe(event: string, handler: WorkspaceEventHandler): () => void
- subscribeAll · function · L30-L35 — function subscribeAll(handler: WorkspaceEventHandler): () => void
- dispatch · function · L37-L41 — function dispatch(message: PubSubWebSocketServerMessage)
- subscribeWorkspaceEvent · function · L49-L51 — function subscribeWorkspaceEvent(event: string, handler: WorkspaceEventHandler): () => void
