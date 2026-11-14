# src/lib/stores/migrations/delete-confirmation-state.test.ts

- makeMigration · function · L10-L24 — function makeMigration(overrides: Partial<MigrationResponse> = {}): MigrationResponse
- ok204 · function · L26-L32 — function ok204(): ApiSuccess<void>
- failure · function · L34-L40 — function failure(status: number, detail: unknown, errorCode = "http_error"): ApiFailure
- counterGenerator · function · L42-L45 — function counterGenerator(): () => string
- flush · function · L47-L47 — flush = ()
- classifyFactory · function · L49-L51 — function classifyFactory(map: Record<number, MigrationRecoveryKey | "not_found">)
