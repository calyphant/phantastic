# src/lib/stores/migrations/rollback-confirmation-state.svelte.ts

- RollbackPhase · type · L31-L37 — type RollbackPhase = | { kind: "idle" } | { kind: "baseline_forbidden"; reason: string } | { kind: "lock_held"; lease: MigrationApplyLeaseState } | { kind: "submitting" } | { kind: "success"; migration: MigrationResponse } | { kind: "error"; failureType: MigrationRecoveryKey; failure: ApiFailure };
- RollbackConfirmationSnapshot · interface · L39-L42 — interface RollbackConfirmationSnapshot
- RollbackFetcher · type · L44-L48 — type RollbackFetcher = ( connectionId: string, migrationId: string, signal: AbortSignal ) => Promise<ApiResult<MigrationResponse>>;
- ClassifyFailure · type · L50-L50 — type ClassifyFailure = (failure: ApiFailure) => MigrationRecoveryKey | "not_found";
- RollbackConfirmationOptions · interface · L52-L62 — interface RollbackConfirmationOptions
- RollbackConfirmationState · interface · L64-L71 — interface RollbackConfirmationState
- isLeaseHeld · function · L73-L76 — function isLeaseHeld(lease: MigrationApplyLeaseState | null): lease is MigrationApplyLeaseState
- initialPhase · function · L78-L93 — function initialPhase( migration: MigrationResponse, lease: MigrationApplyLeaseState | null ): RollbackPhase
- createRollbackConfirmationState · function · L95-L240 — function createRollbackConfirmationState( options: RollbackConfirmationOptions ): RollbackConfirmationState
- setApplyLeaseState · function · L110-L121 — function setApplyLeaseState(lease: MigrationApplyLeaseState | null): void
- submit · function · L123-L168 — async function submit(): Promise<void>
- handleFailure · function · L170-L204 — function handleFailure(failure: ApiFailure): void
- cancel · function · L206-L218 — function cancel(): void
- dispose · function · L220-L225 — function dispose(): void
- snapshot · method · L228-L230 — get snapshot()
- canSubmit · method · L231-L234 — get canSubmit()
- transportFailure · function · L242-L252 — function transportFailure(err: unknown): ApiFailure
