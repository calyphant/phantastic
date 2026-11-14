# src/lib/stores/migrations/event-refresh-dispatcher.svelte.ts

- MigrationRefreshTarget · type · L11-L25 — type MigrationRefreshTarget = | "timeline" | "timeline_row" | "apply_status" | "schema_epoch" | "detail" | "detail_conflict_tab" | "conflicts" | "series" | "series_active_filter" | "approval" | "approval_queue" | "apply_window" | "governance_policy" | "notification_outbox";
- MigrationRefreshCause · type · L28-L28 — type MigrationRefreshCause = "event" | "reconnect" | "unknown_fallthrough";
- MigrationRefreshEvent · interface · L30-L37 — interface MigrationRefreshEvent
- MigrationRefreshHandler · type · L39-L39 — type MigrationRefreshHandler = (event: MigrationRefreshEvent) => void;
- MigrationRefreshRegistration · interface · L41-L51 — interface MigrationRefreshRegistration
- DispatcherOptions · interface · L53-L64 — interface DispatcherOptions
- MigrationEventRefreshDispatcher · interface · L66-L71 — interface MigrationEventRefreshDispatcher
- readString · function · L97-L100 — function readString(envelope: PubSubWorkspaceEventEnvelope, key: string): string | null
- createMigrationEventRefreshDispatcher · function · L121-L267 — function createMigrationEventRefreshDispatcher( options: DispatcherOptions = {} ): MigrationEventRefreshDispatcher
- Entry · interface · L128-L133 — interface Entry
- flush · function · L142-L148 — function flush(entry: Entry): void
- enqueue · function · L150-L155 — function enqueue(entry: Entry, event: MigrationRefreshEvent): void
- matches · function · L157-L171 — function matches(entry: Entry, connectionId: string | null, migrationId: string | null): boolean
- dispatchToTargets · function · L173-L196 — function dispatchToTargets( targets: Iterable<MigrationRefreshTarget>, envelope: PubSubWorkspaceEventEnvelope | null, connectionId: string | null, migrationId: string | null, cause: MigrationRefreshCause, eventKind: string ): void
- handleEnvelope · function · L198-L225 — function handleEnvelope(message: PubSubWebSocketServerMessage): void
- register · function · L229-L240 — function register(registration: MigrationRefreshRegistration): () => void
- hydrateAll · function · L242-L254 — function hydrateAll(): void
- dispose · function · L256-L264 — function dispose(): void
