# src/lib/stores/migrations/approval-review-modal-state.test.ts

- flush · function · L12-L12 — flush = ()
- ok · function · L14-L20 — function ok<T>(data: T): ApiSuccess<T>
- failure · function · L22-L28 — function failure(status: number, code: string, message = `mock ${code}`): ApiFailure
- makeReviewer · function · L30-L41 — function makeReviewer( overrides: Partial<MigrationReviewerDecision> = {} ): MigrationReviewerDecision
- makeRequest · function · L43-L64 — function makeRequest( overrides: Partial<MigrationApprovalRequestResponse> = {} ): MigrationApprovalRequestResponse
- makeStatus · function · L66-L81 — function makeStatus( overrides: Partial<MigrationApprovalStatusResponse> = {} ): MigrationApprovalStatusResponse
- classify · function · L83-L89 — classify = (f: ApiFailure): MigrationRecoveryKey | "not_found"
