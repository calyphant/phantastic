# src/lib/stores/migrations/approval-request-modal-state.test.ts

- flush · function · L11-L11 — flush = ()
- ok · function · L13-L19 — function ok<T>(data: T): ApiSuccess<T>
- failure · function · L21-L27 — function failure(status: number, code: string, message = `mock ${code}`): ApiFailure
- makeMember · function · L29-L37 — function makeMember(overrides: Partial<TeamsWorkspaceMember> = {}): TeamsWorkspaceMember
- makeRequestResp · function · L39-L58 — function makeRequestResp(overrides: Partial<MigrationApprovalRequestResponse> = {})
- classify · function · L60-L66 — classify = (f: ApiFailure): MigrationRecoveryKey | "not_found"
