# src/lib/stores/migrations/approval-cancel-modal-state.svelte.ts

- ApprovalCancelPhase · type · L20-L25 — type ApprovalCancelPhase = | { kind: "idle" } | { kind: "already_resolved"; status: string } | { kind: "submitting" } | { kind: "success"; status: MigrationApprovalStatusResponse } | { kind: "error"; failureType: MigrationRecoveryKey; failure: ApiFailure };
- ApprovalCancelModalSnapshot · interface · L27-L30 — interface ApprovalCancelModalSnapshot
- ApprovalCancelFetcher · type · L32-L37 — type ApprovalCancelFetcher = ( connectionId: string, migrationId: string, body: MigrationApprovalCancelRequest, signal: AbortSignal ) => Promise<ApiResult<MigrationApprovalStatusResponse>>;
- ClassifyApprovalFailure · type · L39-L39 — type ClassifyApprovalFailure = (failure: ApiFailure) => MigrationRecoveryKey | "not_found";
- ApprovalCancelModalOptions · interface · L41-L50 — interface ApprovalCancelModalOptions
- ApprovalCancelModalState · interface · L52-L59 — interface ApprovalCancelModalState
- initialPhase · function · L61-L66 — function initialPhase(request: MigrationApprovalRequestResponse): ApprovalCancelPhase
- createApprovalCancelModalState · function · L68-L177 — function createApprovalCancelModalState( options: ApprovalCancelModalOptions ): ApprovalCancelModalState
- setReason · function · L82-L85 — function setReason(reason: string): void
- submit · function · L87-L129 — async function submit(): Promise<void>
- handleFailure · function · L131-L143 — function handleFailure(failure: ApiFailure): void
- cancel · function · L145-L153 — function cancel(): void
- dispose · function · L155-L160 — function dispose(): void
- snapshot · method · L163-L165 — get snapshot()
- canSubmit · method · L166-L171 — get canSubmit()
- transportFailure · function · L179-L189 — function transportFailure(err: unknown): ApiFailure
