# src/lib/stores/migrations/approval-review-modal-state.svelte.ts

- ApprovalReviewPhase · type · L34-L41 — type ApprovalReviewPhase = | { kind: "idle" } | { kind: "self_review_forbidden" } | { kind: "duplicate_review" } | { kind: "already_resolved"; status: string } | { kind: "submitting" } | { kind: "success"; status: MigrationApprovalStatusResponse } | { kind: "error"; failureType: MigrationRecoveryKey; failure: ApiFailure };
- ApprovalReviewModalSnapshot · interface · L43-L47 — interface ApprovalReviewModalSnapshot
- ApprovalReviewFetcher · type · L49-L54 — type ApprovalReviewFetcher = ( connectionId: string, migrationId: string, body: MigrationApprovalReviewRequest, signal: AbortSignal ) => Promise<ApiResult<MigrationApprovalStatusResponse>>;
- ClassifyApprovalFailure · type · L56-L56 — type ClassifyApprovalFailure = (failure: ApiFailure) => MigrationRecoveryKey | "not_found";
- ApprovalReviewModalOptions · interface · L58-L69 — interface ApprovalReviewModalOptions
- ApprovalReviewModalState · interface · L71-L79 — interface ApprovalReviewModalState
- initialPhase · function · L81-L97 — function initialPhase( request: MigrationApprovalRequestResponse, currentUserId: string, selfApprovalAllowed: boolean ): ApprovalReviewPhase
- createApprovalReviewModalState · function · L99-L236 — function createApprovalReviewModalState( options: ApprovalReviewModalOptions ): ApprovalReviewModalState
- setDecision · function · L115-L118 — function setDecision(decision: MigrationApprovalDecision): void
- setComment · function · L120-L123 — function setComment(comment: string): void
- submit · function · L125-L168 — async function submit(): Promise<void>
- handleFailure · function · L170-L196 — function handleFailure(failure: ApiFailure): void
- cancel · function · L198-L211 — function cancel(): void
- dispose · function · L213-L218 — function dispose(): void
- snapshot · method · L221-L223 — get snapshot()
- canSubmit · method · L224-L229 — get canSubmit()
- transportFailure · function · L238-L248 — function transportFailure(err: unknown): ApiFailure
