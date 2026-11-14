# src/lib/utils/schema-lifecycle.ts

- ApplyLeaseState · type · L3-L3 — type ApplyLeaseState = MigrationApplyLeaseState;
- SignalEvent · type · L4-L4 — type SignalEvent = TeamsWorkspaceSignalEvent;
- isApplyLeaseActive · function · L17-L27 — function isApplyLeaseActive(state: ApplyLeaseState | null | undefined): boolean
- lifecycleEventDetail · function · L29-L33 — function lifecycleEventDetail(event: Event): SignalEvent | null
- lifecycleMatchesConnection · function · L35-L39 — function lifecycleMatchesConnection(event: Event, connectionId: string): boolean
- shouldRefreshSchemaFromLifecycle · function · L41-L48 — function shouldRefreshSchemaFromLifecycle(event: Event): boolean
- shouldPollApplyStatusFromLifecycle · function · L50-L62 — function shouldPollApplyStatusFromLifecycle(event: Event): boolean
- isApplyLeaseLifecycle · function · L64-L75 — function isApplyLeaseLifecycle(event: Event): boolean
- applyLeaseFromLifecycle · function · L77-L82 — function applyLeaseFromLifecycle(event: Event): ApplyLeaseState | null | undefined
- addSchemaLifecycleListeners · function · L90-L92 — function addSchemaLifecycleListeners(listener: EventListener)
- removeSchemaLifecycleListeners · function · L94-L97 — function removeSchemaLifecycleListeners(listener: EventListener)
- markSelfInitiatedSchemaChange · function · L108-L111 — function markSelfInitiatedSchemaChange(entityId: string | null | undefined): void
- wasSelfInitiatedSchemaChange · function · L113-L119 — function wasSelfInitiatedSchemaChange(entityId: string | null | undefined): boolean
