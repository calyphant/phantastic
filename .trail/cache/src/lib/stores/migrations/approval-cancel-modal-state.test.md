# src/lib/stores/migrations/approval-cancel-modal-state.test.ts

- flush · function · L11-L11 — flush = ()
- ok · function · L13-L19 — function ok<T>(data: T): ApiSuccess<T>
- failure · function · L21-L27 — function failure(status: number, code: string, message = `mock ${code}`): ApiFailure
- makeRequest · function · L29-L50 — function makeRequest( overrides: Partial<MigrationApprovalRequestResponse> = {} ): MigrationApprovalRequestResponse
- makeStatus · function · L52-L64 — function makeStatus(): MigrationApprovalStatusResponse
- classify · function · L66-L72 — classify = (f: ApiFailure): MigrationRecoveryKey | "not_found"
