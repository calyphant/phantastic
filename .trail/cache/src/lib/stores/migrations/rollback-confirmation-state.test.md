# src/lib/stores/migrations/rollback-confirmation-state.test.ts

- makeMigration · function · L16-L31 — function makeMigration(overrides: Partial<MigrationResponse> = {}): MigrationResponse
- success · function · L33-L39 — function success(row: MigrationResponse): ApiSuccess<MigrationResponse>
- failure · function · L41-L47 — function failure(status: number, detail: unknown, errorCode = "http_error"): ApiFailure
- counterGenerator · function · L49-L52 — function counterGenerator(): () => string
- flush · function · L54-L54 — flush = ()
- classifyFactory · function · L56-L58 — function classifyFactory(map: Record<number, MigrationRecoveryKey | "not_found">)
