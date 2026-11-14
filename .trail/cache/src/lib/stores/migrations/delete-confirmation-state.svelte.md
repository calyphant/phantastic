# src/lib/stores/migrations/delete-confirmation-state.svelte.ts

- DeletePhase · type · L23-L27 — type DeletePhase = | { kind: "idle" } | { kind: "submitting" } | { kind: "success" } | { kind: "error"; failureType: MigrationRecoveryKey; failure: ApiFailure };
- DeleteConfirmationSnapshot · interface · L29-L31 — interface DeleteConfirmationSnapshot
- DeleteFetcher · type · L33-L37 — type DeleteFetcher = ( connectionId: string, migrationId: string, signal: AbortSignal ) => Promise<ApiResult<void>>;
- ClassifyFailure · type · L39-L39 — type ClassifyFailure = (failure: ApiFailure) => MigrationRecoveryKey | "not_found";
- DeleteConfirmationOptions · interface · L41-L50 — interface DeleteConfirmationOptions
- DeleteConfirmationState · interface · L52-L58 — interface DeleteConfirmationState
- createDeleteConfirmationState · function · L60-L155 — function createDeleteConfirmationState( options: DeleteConfirmationOptions ): DeleteConfirmationState
- submit · function · L71-L122 — async function submit(): Promise<void>
- cancel · function · L124-L134 — function cancel(): void
- dispose · function · L136-L141 — function dispose(): void
- snapshot · method · L144-L146 — get snapshot()
- canSubmit · method · L147-L150 — get canSubmit()
- transportFailure · function · L157-L167 — function transportFailure(err: unknown): ApiFailure
