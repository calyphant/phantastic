# src/lib/stores/migrations/apply-confirmation-state.test.ts

- makeMigration · function · L18-L32 — function makeMigration(overrides: Partial<MigrationResponse> = {}): MigrationResponse
- success · function · L34-L40 — function success(row: MigrationResponse): ApiSuccess<MigrationResponse>
- failure · function · L42-L48 — function failure(status: number, detail: unknown, errorCode = "http_error"): ApiFailure
- counterGenerator · function · L50-L53 — function counterGenerator(): () => string
- flush · function · L55-L55 — flush = ()
- classifyFactory · function · L57-L61 — function classifyFactory(map: Record<number, MigrationRecoveryKey | "not_found">)
