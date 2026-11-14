# src/lib/stores/migrations/apply-all-state.test.ts

- makeMigration · function · L12-L26 — function makeMigration(overrides: Partial<MigrationResponse> = {}): MigrationResponse
- success · function · L28-L34 — function success(rows: MigrationResponse[]): ApiSuccess<MigrationResponse[]>
- failure · function · L36-L42 — function failure(status: number, detail: unknown, errorCode = "http_error"): ApiFailure
- classifyFactory · function · L44-L46 — function classifyFactory(map: Record<number, MigrationRecoveryKey | "not_found">)
- flush · function · L48-L48 — flush = ()
- resolve · function · L317-L317 — resolve: (v: ApiResult<MigrationResponse[]>) => void = ()
